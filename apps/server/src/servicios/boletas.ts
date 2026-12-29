/**
 * Documentos tributarios electrónicos: boleta (39) y nota de crédito (61).
 *
 * El folio se asigna en la base de datos dentro de la transacción de la venta, desde el
 * rango autorizado (CAF), así que un error nunca deja folios saltados. El envío al SII
 * ocurre después, fuera de la transacción, desde la bandeja envios_sii: si no hay
 * internet la venta igual se completa y el documento se reintenta (modo contingencia).
 *
 * Hoy solo existe el emisor simulado. El real (un proveedor autorizado por el SII) es
 * otra implementación de EmisorBoletas, y exige el contrato y las credenciales de un almacén.
 */
import type { Cliente, Pool } from '../db/pool.js';
import { ErrorApi } from '../errores.js';

export type TipoDte = 39 | 61;

export interface DocumentoTributario {
  tipo: TipoDte;
  folio: number;
  fecha: string;
  total: number;
  neto: number;
  iva: number;
  lineas: { nombre: string; cantidad: number; precioUnitario: number; subtotal: number }[];
  /** Solo en notas de crédito: la boleta que anula y por qué. */
  referencia?: { tipo: 39; folio: number; motivo: string };
}

export interface ResultadoEnvio {
  estado: 'simulada' | 'aceptada' | 'rechazada';
  trackId: string | null;
}

export interface EmisorBoletas {
  readonly nombre: string;
  /** Si es false, la boleta impresa debe decir que no es válida ante el SII. */
  readonly validaAnteSii: boolean;
  /** Envía un documento ya foliado. Debe ser idempotente: el mismo folio puede llegar dos veces. */
  enviar(doc: DocumentoTributario): Promise<ResultadoEnvio>;
}

export const emisorSimulado: EmisorBoletas = {
  nombre: 'simulado',
  validaAnteSii: false,
  async enviar() {
    return { estado: 'simulada', trackId: null };
  },
};

export function crearEmisor(proveedor: 'simulado'): EmisorBoletas {
  switch (proveedor) {
    case 'simulado':
      return emisorSimulado;
  }
}

/** Toma el siguiente folio del tipo dado. Debe llamarse dentro de la transacción que lo usa. */
export async function tomarFolio(c: Cliente, tipo: TipoDte): Promise<number> {
  const { rows } = await c.query<{ folio: number }>(
    'UPDATE folios SET siguiente = siguiente + 1 WHERE tipo_dte = $1 AND siguiente <= hasta RETURNING siguiente - 1 AS folio',
    [tipo],
  );
  if (!rows[0]) throw new ErrorApi(503, 'No quedan folios autorizados. Pide un CAF nuevo al SII', 'sin_folios');
  return rows[0].folio;
}

interface FilaEnvio {
  id: number;
  tipo_dte: TipoDte;
  folio: number;
  venta_id: number | null;
  nota_credito_id: number | null;
}

/** Reintenta un envío tomado hace más de este tiempo (el proceso que lo tomó pudo caerse). */
const SEGUNDOS_TOMADO = 120;

async function armarDocumento(pool: Pool, e: FilaEnvio): Promise<DocumentoTributario> {
  const ventaId =
    e.venta_id ??
    (await pool.query<{ venta_id: number }>('SELECT venta_id FROM notas_credito WHERE id = $1', [e.nota_credito_id])).rows[0]!.venta_id;
  const { rows } = await pool.query<{ folio: number; creado_en: Date; total: number; neto: number; iva: number }>(
    'SELECT folio, creado_en, total, neto, iva FROM ventas WHERE id = $1',
    [ventaId],
  );
  const v = rows[0]!;
  const lineas = await pool.query<{ nombre: string; cantidad: number; precio_unitario: number; subtotal: number }>(
    'SELECT nombre, cantidad, precio_unitario, subtotal FROM venta_lineas WHERE venta_id = $1 ORDER BY id',
    [ventaId],
  );
  const doc: DocumentoTributario = {
    tipo: e.tipo_dte,
    folio: e.folio,
    fecha: new Date(v.creado_en).toISOString(),
    total: v.total,
    neto: v.neto,
    iva: v.iva,
    lineas: lineas.rows.map((l) => ({ nombre: l.nombre, cantidad: l.cantidad, precioUnitario: l.precio_unitario, subtotal: l.subtotal })),
  };
  if (e.tipo_dte === 61) {
    const nc = (
      await pool.query<{ motivo: string; creado_en: Date }>('SELECT motivo, creado_en FROM notas_credito WHERE id = $1', [
        e.nota_credito_id,
      ])
    ).rows[0]!;
    doc.fecha = new Date(nc.creado_en).toISOString();
    doc.referencia = { tipo: 39, folio: v.folio, motivo: nc.motivo };
  }
  return doc;
}

/**
 * Envía al SII los documentos pendientes, uno por uno. Cada envío se "toma" con
 * SKIP LOCKED para que dos procesos no manden el mismo, y la llamada al proveedor
 * ocurre sin ninguna transacción abierta. Devuelve cuántos quedaron enviados.
 */
export async function enviarPendientes(pool: Pool, emisor: EmisorBoletas, limite = 50): Promise<number> {
  let enviados = 0;
  for (let i = 0; i < limite; i++) {
    const { rows } = await pool.query<FilaEnvio>(
      `UPDATE envios_sii SET tomado_en = now(), intentos = intentos + 1
        WHERE id = (SELECT id FROM envios_sii
                     WHERE estado = 'pendiente' AND (tomado_en IS NULL OR tomado_en < now() - $1 * interval '1 second')
                     ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED)
        RETURNING id, tipo_dte, folio, venta_id, nota_credito_id`,
      [SEGUNDOS_TOMADO],
    );
    const envio = rows[0];
    if (!envio) break;
    try {
      const r = await emisor.enviar(await armarDocumento(pool, envio));
      await pool.query(
        'UPDATE envios_sii SET estado = $2, track_id = $3, enviado_en = now(), tomado_en = NULL, ultimo_error = NULL WHERE id = $1',
        [envio.id, r.estado, r.trackId],
      );
      enviados++;
    } catch (e) {
      // Sin internet o proveedor caído: queda pendiente y se reintenta en la próxima vuelta.
      await pool.query('UPDATE envios_sii SET tomado_en = NULL, ultimo_error = $2 WHERE id = $1', [
        envio.id,
        String((e as Error).message ?? e).slice(0, 500),
      ]);
      break;
    }
  }
  return enviados;
}
