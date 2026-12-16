import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { calcularTotales, calcularVuelto, subtotalLinea, type LineaVenta } from '@pos/core';
import { registrar } from '../bitacora.js';
import { enTransaccion, type Cliente, type Pool } from '../db/pool.js';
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

export async function leerVenta(db: Pool | Cliente, id: number) {
  const { rows } = await db.query(
    `SELECT v.*, u.nombre AS cajero FROM ventas v JOIN usuarios u ON u.id = v.usuario_id WHERE v.id = $1`,
    [id],
  );
  if (!rows[0]) return null;
  const lineas = await db.query(
    'SELECT producto_id, codigo, nombre, precio_unitario, cantidad, subtotal FROM venta_lineas WHERE venta_id = $1 ORDER BY id',
    [id],
  );
  return { ...rows[0], lineas: lineas.rows };
}

export const rutasVentas: FastifyPluginAsync = async (app) => {
  const { pool, emisor, procesadorPagos } = app;

  app.post('/', { preHandler: app.requerirSesion }, async (req, reply) => {
    const d = nuevaVenta.parse(req.body);
    const yo = req.usuario!;

    const ventaId = await enTransaccion(pool, async (c) => {
      const turno = await turnoAbierto(c, yo.caja);
      if (!turno) throw new ErrorApi(409, 'Abre la caja antes de vender', 'caja_cerrada');

      // Los precios salen siempre de la base de datos, nunca de la pantalla.
      const ids = [...new Set(d.lineas.map((l) => l.producto_id))];
      const { rows: productos } = await c.query<ProductoVenta>(
        'SELECT id, codigo, nombre, precio, pesable, es_alcohol, activo FROM productos WHERE id = ANY($1) ORDER BY id FOR UPDATE',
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
      let codigoAutorizacion: string | null = null;
      if (d.medio_pago === 'efectivo') {
        recibido = d.recibido ?? t.aCobrar;
        try {
          vuelto = calcularVuelto(t.aCobrar, recibido);
        } catch (e) {
          throw new ErrorApi(400, (e as Error).message, 'pago_insuficiente');
        }
      } else if (d.medio_pago === 'debito' || d.medio_pago === 'credito') {
        const pago = await procesadorPagos.cobrar(t.aCobrar, d.medio_pago);
        if (!pago.aprobado) throw new ErrorApi(402, pago.mensaje ?? 'Pago rechazado', 'pago_rechazado');
        codigoAutorizacion = pago.codigoAutorizacion;
      }

      const { rows: idRows } = await c.query<{ id: number }>("SELECT nextval('ventas_id_seq')::int AS id");
      const id = idRows[0]!.id;
      const boleta = await emisor.emitir(c, {
        ventaId: id,
        total: t.total,
        neto: t.neto,
        iva: t.iva,
        lineas: lineas.map((l) => ({ nombre: l.nombre, cantidad: l.cantidad, precioUnitario: l.precioUnitario, subtotal: subtotalLinea(l) })),
      });

      await c.query(
        `INSERT INTO ventas (id, folio, turno_id, usuario_id, caja, medio_pago, total, neto, iva, ajuste_redondeo, a_cobrar,
                             recibido, vuelto, codigo_autorizacion, alcohol_confirmado, boleta_proveedor, boleta_estado, boleta_track_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)`,
        [id, boleta.folio, turno.id, yo.id, yo.caja, d.medio_pago, t.total, t.neto, t.iva, t.ajusteRedondeo, t.aCobrar,
         recibido, vuelto, codigoAutorizacion, d.alcohol_confirmado, emisor.nombre, boleta.estado, boleta.trackId],
      );

      for (const l of lineas) {
        await c.query(
          `INSERT INTO venta_lineas (venta_id, producto_id, codigo, nombre, precio_unitario, cantidad, subtotal)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [id, l.productoId, l.codigo, l.nombre, l.precioUnitario, l.cantidad, subtotalLinea(l)],
        );
        // Se permite stock negativo: un error de inventario no debe impedir vender.
        const { rows } = await c.query<{ stock: number }>(
          'UPDATE productos SET stock = stock - $2, actualizado_en = now() WHERE id = $1 RETURNING stock',
          [l.productoId, l.cantidad],
        );
        await c.query(
          `INSERT INTO movimientos_stock (producto_id, tipo, cantidad, stock_resultante, motivo, usuario_id)
           VALUES ($1, 'venta', $2, $3, $4, $5)`,
          [l.productoId, -l.cantidad, rows[0]!.stock, `Boleta ${boleta.folio}`, yo.id],
        );
      }

      await registrar(c, {
        usuarioId: yo.id,
        caja: yo.caja,
        accion: 'venta',
        entidad: 'venta',
        entidadId: id,
        detalle: { folio: boleta.folio, total: t.aCobrar, medio: d.medio_pago, ...(d.alcohol_confirmado ? { alcohol_18: true } : {}) },
      });
      return id;
    });

    return reply.status(201).send(await leerVenta(pool, ventaId));
  });

  app.get('/', { preHandler: app.requerirAdmin }, async (req) => {
    const { fecha: f } = z.object({ fecha: fecha.optional() }).parse(req.query);
    const { rows } = await pool.query(
      `SELECT v.id, v.folio, v.creado_en, v.caja, v.medio_pago, v.a_cobrar, v.estado, v.motivo_anulacion, u.nombre AS cajero,
              (SELECT count(*)::int FROM venta_lineas l WHERE l.venta_id = v.id) AS items
         FROM ventas v JOIN usuarios u ON u.id = v.usuario_id
        WHERE (v.creado_en AT TIME ZONE 'America/Santiago')::date = coalesce($1::date, (now() AT TIME ZONE 'America/Santiago')::date)
        ORDER BY v.creado_en DESC`,
      [f ?? null],
    );
    return rows;
  });

  app.get('/ultima', { preHandler: app.requerirSesion }, async (req) => {
    const { rows } = await pool.query<{ id: number }>(
      'SELECT id FROM ventas WHERE caja = $1 ORDER BY creado_en DESC, id DESC LIMIT 1',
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

  app.post('/:id/anular', { preHandler: app.requerirAdmin }, async (req) => {
    const { id } = paramId.parse(req.params);
    const { motivo } = z.object({ motivo: z.string().trim().min(3, 'Indica el motivo').max(200) }).parse(req.body);
    const yo = req.usuario!;
    await enTransaccion(pool, async (c) => {
      const { rows } = await c.query<{ folio: number; estado: string }>('SELECT folio, estado FROM ventas WHERE id = $1 FOR UPDATE', [id]);
      const v = rows[0];
      if (!v) throw noEncontrado('La venta');
      if (v.estado === 'anulada') throw new ErrorApi(409, 'La boleta ya está anulada', 'ya_anulada');
      await emisor.anular(c, v.folio, motivo);
      await c.query("UPDATE ventas SET estado = 'anulada', anulada_en = now(), anulada_por = $2, motivo_anulacion = $3 WHERE id = $1", [id, yo.id, motivo]);
      const { rows: lineas } = await c.query<{ producto_id: number; cantidad: number }>('SELECT producto_id, cantidad FROM venta_lineas WHERE venta_id = $1', [id]);
      for (const l of lineas) {
        const r = await c.query<{ stock: number }>('UPDATE productos SET stock = stock + $2 WHERE id = $1 RETURNING stock', [l.producto_id, l.cantidad]);
        await c.query(
          `INSERT INTO movimientos_stock (producto_id, tipo, cantidad, stock_resultante, motivo, usuario_id)
           VALUES ($1, 'anulacion', $2, $3, $4, $5)`,
          [l.producto_id, l.cantidad, r.rows[0]!.stock, `Anulación boleta ${v.folio}`, yo.id],
        );
      }
      await registrar(c, { usuarioId: yo.id, caja: yo.caja, accion: 'venta_anulada', entidad: 'venta', entidadId: id, detalle: { folio: v.folio, motivo } });
    });
    return leerVenta(pool, id);
  });
};
