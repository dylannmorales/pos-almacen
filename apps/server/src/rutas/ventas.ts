import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { calcularTotales, calcularVuelto, subtotalLinea, type LineaVenta } from '@pos/core';
import { registrar } from '../bitacora.js';
import { enTransaccion, type Cliente, type FilaJson, type Pool } from '../db/pool.js';
import { enviarPendientes, tomarFolio } from '../servicios/boletas.js';
import type { ResultadoPago } from '../servicios/pagos.js';
import { ErrorApi, noEncontrado } from '../errores.js';
import { turnoAbierto } from './caja.js';

const nuevaVenta = z.object({
  lineas: z
    .array(z.object({ producto_id: z.number().int().positive(), cantidad: z.number().positive().max(100_000) }))
    .min(1, 'La venta no tiene productos')
    .max(300),
  medio_pago: z.enum(['efectivo', 'debito', 'credito', 'transferencia']),
  recibido: z.number().int().min(0).optional(),
  alcohol_confirmado: z.boolean().default(false),
});

const paramId = z.object({ id: z.coerce.number().int().positive() });
const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato AAAA-MM-DD');

interface ProductoVenta {
  id: number;
  codigo: string;
  nombre: string;
  precio: number;
  pesable: boolean;
  es_alcohol: boolean;
  activo: boolean;
}

/** Una venta como la ve la pantalla. 'anulada' sale de su nota de crédito: la venta en sí no se modifica. */
export async function leerVenta(db: Pool | Cliente, id: number) {
  const { rows } = await db.query<FilaJson>(
    `SELECT v.id, v.folio, v.turno_id, v.usuario_id, v.caja, v.creado_en, v.medio_pago, v.total, v.neto, v.iva,
            v.ajuste_redondeo, v.a_cobrar, v.recibido, v.vuelto, v.codigo_autorizacion, v.alcohol_confirmado,
            v.boleta_proveedor, v.nota, u.nombre AS cajero,
            CASE WHEN nc.id IS NULL THEN v.estado ELSE 'anulada' END AS estado,
            coalesce(e.estado, 'sin_emitir') AS boleta_estado, e.track_id AS boleta_track_id,
            nc.folio AS nota_credito_folio, nc.motivo AS motivo_anulacion, nc.creado_en AS anulada_en,
            nc.monto_devuelto, nc.reembolso_estado
       FROM ventas v
       JOIN usuarios u ON u.id = v.usuario_id
       LEFT JOIN envios_sii e ON e.venta_id = v.id
       LEFT JOIN notas_credito nc ON nc.venta_id = v.id
      WHERE v.id = $1`,
    [id],
  );
  if (!rows[0]) return null;
  const lineas = await db.query<FilaJson>(
    'SELECT producto_id, codigo, nombre, precio_unitario, cantidad, subtotal FROM venta_lineas WHERE venta_id = $1 ORDER BY id',
    [id],
  );
  return { ...rows[0], lineas: lineas.rows };
}

const cajaCerrada = () => new ErrorApi(409, 'Abre la caja antes de vender', 'caja_cerrada');

export const rutasVentas: FastifyPluginAsync = async (app) => {
  const { pool } = app;

  /** Envía a SII lo pendiente. Si no hay internet no es un error: la bandeja se reintenta sola. */
  const enviarAlSii = async (log: { warn: (o: object, m: string) => void }) => {
    try {
      await enviarPendientes(pool, app.emisor);
    } catch (e) {
      log.warn({ err: e }, 'Envío al SII pendiente');
    }
  };

  const marcarFallida = (id: number, nota: string) =>
    pool.query("UPDATE ventas SET estado = 'fallida', nota = $2 WHERE id = $1 AND estado = 'pendiente'", [id, nota.slice(0, 500)]);

  /**
   * Una venta se hace en tres pasos para que el cobro con tarjeta nunca quede dentro de
   * una transacción de la base de datos:
   *   1. Se registra 'pendiente' con los precios de la base, sin folio y sin tocar el stock.
   *   2. Se cobra (el terminal puede tardar lo que el cliente tarde en pasar la tarjeta).
   *   3. Se confirma: folio, stock, bitácora y bandeja al SII. Si este paso falla, el cargo se reversa.
   */
  app.post('/', { preHandler: app.requerirSesion }, async (req, reply) => {
    const d = nuevaVenta.parse(req.body);
    const yo = req.usuario!;

    // Paso 1: registrar la venta pendiente.
    const pendiente = await enTransaccion(pool, async (c) => {
      const turno = await turnoAbierto(c, yo.caja, 'compartido');
      if (!turno) throw cajaCerrada();

      // Los precios salen siempre de la base de datos, nunca de la pantalla.
      const ids = [...new Set(d.lineas.map((l) => l.producto_id))];
      const { rows: productos } = await c.query<ProductoVenta>(
        'SELECT id, codigo, nombre, precio, pesable, es_alcohol, activo FROM productos WHERE id = ANY($1) ORDER BY id',
        [ids],
      );
      const porId = new Map(productos.map((p) => [p.id, p]));

      const lineas: (LineaVenta & { productoId: number })[] = d.lineas.map((l) => {
        const p = porId.get(l.producto_id);
        if (!p || !p.activo) throw noEncontrado(`El producto ${l.producto_id}`);
        if (!p.pesable && !Number.isInteger(l.cantidad)) {
          throw new ErrorApi(400, `${p.nombre} se vende por unidad`, 'cantidad_no_entera');
        }
        return { productoId: p.id, codigo: p.codigo, nombre: p.nombre, precioUnitario: p.precio, cantidad: l.cantidad };
      });

      if (productos.some((p) => p.es_alcohol) && !d.alcohol_confirmado) {
        throw new ErrorApi(400, 'Confirma que el cliente es mayor de 18 años (Ley 19.925)', 'alcohol_sin_confirmar');
      }

      const t = calcularTotales(lineas, d.medio_pago);

      let recibido: number | null = null;
      let vuelto: number | null = null;
      if (d.medio_pago === 'efectivo') {
        recibido = d.recibido ?? t.aCobrar;
        try {
          vuelto = calcularVuelto(t.aCobrar, recibido);
        } catch (e) {
          throw new ErrorApi(400, (e as Error).message, 'pago_insuficiente');
        }
      }

      const { rows } = await c.query<{ id: number }>(
        `INSERT INTO ventas (turno_id, usuario_id, caja, medio_pago, total, neto, iva, ajuste_redondeo, a_cobrar,
                             recibido, vuelto, alcohol_confirmado, boleta_proveedor)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING id`,
        [
          turno.id,
          yo.id,
          yo.caja,
          d.medio_pago,
          t.total,
          t.neto,
          t.iva,
          t.ajusteRedondeo,
          t.aCobrar,
          recibido,
          vuelto,
          d.alcohol_confirmado,
          app.emisor.nombre,
        ],
      );
      const id = rows[0]!.id;
      for (const l of lineas) {
        await c.query(
          `INSERT INTO venta_lineas (venta_id, producto_id, codigo, nombre, precio_unitario, cantidad, subtotal)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [id, l.productoId, l.codigo, l.nombre, l.precioUnitario, l.cantidad, subtotalLinea(l)],
        );
      }
      return { id, aCobrar: t.aCobrar, lineas };
    });
    const { id } = pendiente;

    // Paso 2: cobro con tarjeta, sin ninguna transacción abierta.
    let codigoAutorizacion: string | null = null;
    if (d.medio_pago === 'debito' || d.medio_pago === 'credito') {
      let pago: ResultadoPago;
      try {
        pago = await app.procesadorPagos.cobrar(pendiente.aCobrar, d.medio_pago);
      } catch (e) {
        await marcarFallida(id, `Sin respuesta del terminal: ${(e as Error).message}`);
        throw new ErrorApi(
          502,
          'No hubo respuesta del terminal de pago. Revisa en el terminal si el cobro pasó antes de reintentar',
          'terminal_sin_respuesta',
        );
      }
      if (!pago.aprobado) {
        await marcarFallida(id, `Pago rechazado: ${pago.mensaje ?? 'sin detalle'}`);
        throw new ErrorApi(402, pago.mensaje ?? 'Pago rechazado', 'pago_rechazado');
      }
      codigoAutorizacion = pago.codigoAutorizacion;
    }

    // Paso 3: confirmar. El folio se toma aquí: si algo falla, vuelve y no queda un salto.
    try {
      await enTransaccion(pool, async (c) => {
        // Bloqueo compartido: un cierre de caja espera a que esta venta termine, y no al revés.
        const turno = await turnoAbierto(c, yo.caja, 'compartido');
        if (!turno) throw new ErrorApi(409, 'La caja se cerró mientras se cobraba', 'caja_cerrada');
        const folio = await tomarFolio(c, 39);
        const r = await c.query(
          `UPDATE ventas SET estado = 'emitida', folio = $2, turno_id = $3, codigo_autorizacion = $4, creado_en = now()
            WHERE id = $1 AND estado = 'pendiente'`,
          [id, folio, turno.id, codigoAutorizacion],
        );
        if (!r.rowCount) throw new ErrorApi(409, 'La venta ya no está pendiente', 'venta_no_pendiente');
        await c.query('INSERT INTO envios_sii (tipo_dte, folio, venta_id) VALUES (39, $1, $2)', [folio, id]);

        for (const l of pendiente.lineas) {
          // Se permite stock negativo: un error de inventario no debe impedir vender.
          const { rows } = await c.query<{ stock: number }>(
            'UPDATE productos SET stock = stock - $2, actualizado_en = now() WHERE id = $1 RETURNING stock',
            [l.productoId, l.cantidad],
          );
          await c.query(
            `INSERT INTO movimientos_stock (producto_id, tipo, cantidad, stock_resultante, motivo, usuario_id)
             VALUES ($1, 'venta', $2, $3, $4, $5)`,
            [l.productoId, -l.cantidad, rows[0]!.stock, `Boleta ${folio}`, yo.id],
          );
        }

        await registrar(c, {
          usuarioId: yo.id,
          caja: yo.caja,
          accion: 'venta',
          entidad: 'venta',
          entidadId: id,
          detalle: { folio, total: pendiente.aCobrar, medio: d.medio_pago, ...(d.alcohol_confirmado ? { alcohol_18: true } : {}) },
        });
      });
    } catch (e) {
      const mensaje = (e as Error).message;
      const status = e instanceof ErrorApi ? e.status : 500;
      const codigo = e instanceof ErrorApi ? e.codigo : 'interno';
      if (!codigoAutorizacion) {
        await marcarFallida(id, mensaje);
        throw e;
      }
      // Se cobró pero la venta no se completó: se devuelve el cargo.
      const reversado = await app.procesadorPagos.reversar(codigoAutorizacion, pendiente.aCobrar).catch(() => false);
      await marcarFallida(id, reversado ? `Cargo reversado. ${mensaje}` : `REVERSA PENDIENTE del código ${codigoAutorizacion}. ${mensaje}`);
      await registrar(pool, {
        usuarioId: yo.id,
        caja: yo.caja,
        accion: reversado ? 'pago_reversado' : 'reversa_pendiente',
        entidad: 'venta',
        entidadId: id,
        detalle: { codigo_autorizacion: codigoAutorizacion, monto: pendiente.aCobrar, motivo: mensaje },
      });
      if (status === 500) req.log.error(e);
      throw new ErrorApi(
        status,
        reversado
          ? `${status === 500 ? 'No se pudo registrar la venta' : mensaje}. El cargo a la tarjeta se reversó`
          : `${status === 500 ? 'No se pudo registrar la venta' : mensaje}. No se pudo reversar el cargo: anúlalo en el terminal (código ${codigoAutorizacion})`,
        codigo,
      );
    }

    // Paso 4: enviar la boleta al SII. Sin internet, queda en la bandeja (modo contingencia).
    await enviarAlSii(req.log);
    return reply.status(201).send(await leerVenta(pool, id));
  });

  app.get('/', { preHandler: app.requerirAdmin }, async (req) => {
    const { fecha: f } = z.object({ fecha: fecha.optional() }).parse(req.query);
    const { rows } = await pool.query<FilaJson>(
      `SELECT v.id, v.folio, v.creado_en, v.caja, v.medio_pago, v.a_cobrar,
              CASE WHEN nc.id IS NULL THEN v.estado ELSE 'anulada' END AS estado,
              nc.motivo AS motivo_anulacion, nc.folio AS nota_credito_folio, u.nombre AS cajero,
              (SELECT count(*)::int FROM venta_lineas l WHERE l.venta_id = v.id) AS items
         FROM ventas v
         JOIN usuarios u ON u.id = v.usuario_id
         LEFT JOIN notas_credito nc ON nc.venta_id = v.id
        WHERE v.estado = 'emitida'
          AND (v.creado_en AT TIME ZONE 'America/Santiago')::date = coalesce($1::date, (now() AT TIME ZONE 'America/Santiago')::date)
        ORDER BY v.creado_en DESC`,
      [f ?? null],
    );
    return rows;
  });

  app.get('/ultima', { preHandler: app.requerirSesion }, async (req) => {
    const { rows } = await pool.query<{ id: number }>(
      "SELECT id FROM ventas WHERE caja = $1 AND estado = 'emitida' ORDER BY creado_en DESC, id DESC LIMIT 1",
      [req.usuario!.caja],
    );
    if (!rows[0]) throw noEncontrado('La última venta');
    return leerVenta(pool, rows[0].id);
  });

  app.get('/:id', { preHandler: app.requerirSesion }, async (req) => {
    const { id } = paramId.parse(req.params);
    const v = await leerVenta(pool, id);
    if (!v) throw noEncontrado('La venta');
    return v;
  });

  /**
   * Anular = emitir una nota de crédito (DTE 61) que referencia la boleta. La venta no se
   * modifica. La devolución se registra en el turno abierto de quien anula, así un cierre
   * de caja ya hecho nunca cambia, y el efectivo devuelto se descuenta del arqueo actual.
   */
  app.post('/:id/anular', { preHandler: app.requerirAdmin }, async (req) => {
    const { id } = paramId.parse(req.params);
    const { motivo } = z.object({ motivo: z.string().trim().min(3, 'Indica el motivo').max(200) }).parse(req.body);
    const yo = req.usuario!;

    const nc = await enTransaccion(pool, async (c) => {
      const { rows } = await c.query<{
        folio: number;
        estado: string;
        medio_pago: string;
        total: number;
        neto: number;
        iva: number;
        a_cobrar: number;
        codigo_autorizacion: string | null;
      }>('SELECT folio, estado, medio_pago, total, neto, iva, a_cobrar, codigo_autorizacion FROM ventas WHERE id = $1 FOR UPDATE', [id]);
      const v = rows[0];
      if (!v || v.estado !== 'emitida') throw noEncontrado('La venta');
      const ya = await c.query('SELECT 1 FROM notas_credito WHERE venta_id = $1', [id]);
      if (ya.rows.length) throw new ErrorApi(409, 'La boleta ya está anulada', 'ya_anulada');

      const turno = await turnoAbierto(c, yo.caja, 'compartido');
      if (!turno) throw new ErrorApi(409, 'Abre la caja para anular: la devolución se registra en el turno abierto', 'caja_cerrada');

      const folio = await tomarFolio(c, 61);
      const { rows: ncRows } = await c.query<{ id: number }>(
        `INSERT INTO notas_credito (folio, venta_id, turno_id, usuario_id, caja, medio_pago, total, neto, iva, monto_devuelto, motivo, reembolso_estado)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id`,
        [
          folio,
          id,
          turno.id,
          yo.id,
          yo.caja,
          v.medio_pago,
          v.total,
          v.neto,
          v.iva,
          v.a_cobrar,
          motivo,
          v.medio_pago === 'efectivo' ? 'hecho' : 'pendiente',
        ],
      );
      const ncId = ncRows[0]!.id;
      await c.query('INSERT INTO envios_sii (tipo_dte, folio, nota_credito_id) VALUES (61, $1, $2)', [folio, ncId]);

      const { rows: lineas } = await c.query<{ producto_id: number; cantidad: number }>(
        'SELECT producto_id, cantidad FROM venta_lineas WHERE venta_id = $1',
        [id],
      );
      for (const l of lineas) {
        const r = await c.query<{ stock: number }>('UPDATE productos SET stock = stock + $2 WHERE id = $1 RETURNING stock', [
          l.producto_id,
          l.cantidad,
        ]);
        await c.query(
          `INSERT INTO movimientos_stock (producto_id, tipo, cantidad, stock_resultante, motivo, usuario_id)
           VALUES ($1, 'anulacion', $2, $3, $4, $5)`,
          [l.producto_id, l.cantidad, r.rows[0]!.stock, `Nota de crédito ${folio} (boleta ${v.folio})`, yo.id],
        );
      }
      await registrar(c, {
        usuarioId: yo.id,
        caja: yo.caja,
        accion: 'venta_anulada',
        entidad: 'venta',
        entidadId: id,
        detalle: { folio: v.folio, nota_credito: folio, monto: v.a_cobrar, medio: v.medio_pago, motivo },
      });
      return { id: ncId, folio, medio: v.medio_pago, monto: v.a_cobrar, codigo: v.codigo_autorizacion };
    });

    // La devolución a la tarjeta va fuera de la transacción, igual que el cobro.
    if ((nc.medio === 'debito' || nc.medio === 'credito') && nc.codigo) {
      const ok = await app.procesadorPagos.reversar(nc.codigo, nc.monto).catch(() => false);
      if (ok) await pool.query("UPDATE notas_credito SET reembolso_estado = 'hecho' WHERE id = $1", [nc.id]);
      await registrar(pool, {
        usuarioId: yo.id,
        caja: yo.caja,
        accion: ok ? 'reembolso_tarjeta' : 'reembolso_pendiente',
        entidad: 'nota_credito',
        entidadId: nc.id,
        detalle: { nota_credito: nc.folio, codigo_autorizacion: nc.codigo, monto: nc.monto },
      });
    }

    await enviarAlSii(req.log);
    return leerVenta(pool, id);
  });
};
