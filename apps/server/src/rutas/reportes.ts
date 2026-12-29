import type { FastifyPluginAsync } from 'fastify';
import { enElDia, type CondicionDia } from '../db/dia.js';
import { filtroDia } from '../validacion.js';

/** Las cuatro consultas del reporte. Reciben cómo filtrar el día para poder medir alternativas. */
export function consultasReporte(dia: CondicionDia = enElDia) {
  /**
   * Movimientos del día: boletas (+) y notas de crédito (−), cada una en la fecha en que se emitió.
   * Así anular hoy una boleta de ayer descuenta hoy, y el reporte de ayer no cambia.
   */
  const movimientos = `
    SELECT v.creado_en AS fecha, v.medio_pago, v.a_cobrar AS monto, v.iva, 1 AS boletas, 0 AS notas
      FROM ventas v WHERE v.estado = 'emitida' AND ${dia('v.creado_en')}
    UNION ALL
    SELECT n.creado_en, n.medio_pago, -n.monto_devuelto, -n.iva, 0, 1
      FROM notas_credito n WHERE ${dia('n.creado_en')}`;
  return {
    resumen: `
      SELECT (coalesce(sum(boletas), 0) - coalesce(sum(notas), 0))::int AS ventas,
             coalesce(sum(monto), 0)::int AS total,
             coalesce(sum(iva), 0)::int AS iva,
             coalesce(sum(notas), 0)::int AS anuladas
        FROM (${movimientos}) m`,
    medios: `
      SELECT medio_pago, (sum(boletas) - sum(notas))::int AS ventas, sum(monto)::int AS total
        FROM (${movimientos}) m GROUP BY medio_pago HAVING sum(boletas) > 0 ORDER BY total DESC`,
    masVendidos: `
      SELECT l.nombre, sum(l.cantidad)::float AS cantidad, sum(l.subtotal)::int AS total
        FROM venta_lineas l JOIN ventas v ON v.id = l.venta_id
       WHERE ${dia('v.creado_en')} AND v.estado = 'emitida'
         AND NOT EXISTS (SELECT 1 FROM notas_credito n WHERE n.venta_id = v.id)
       GROUP BY l.nombre ORDER BY total DESC LIMIT 8`,
    horas: `
      SELECT extract(hour FROM fecha AT TIME ZONE 'America/Santiago')::int AS hora, sum(monto)::int AS total
        FROM (${movimientos}) m GROUP BY 1 ORDER BY 1`,
  };
}

const CONSULTAS = consultasReporte();

interface Resumen {
  ventas: number;
  total: number;
  iva: number;
  anuladas: number;
}

export const rutasReportes: FastifyPluginAsync = async (app) => {
  const { pool } = app;

  app.get('/dia', { preHandler: app.requerirAdmin }, async (req) => {
    const { fecha } = filtroDia.parse(req.query);
    const p = [fecha ?? null];
    const [resumen, medios, top, horas] = await Promise.all([
      pool.query<Resumen>(CONSULTAS.resumen, p),
      pool.query(CONSULTAS.medios, p),
      pool.query(CONSULTAS.masVendidos, p),
      pool.query(CONSULTAS.horas, p),
    ]);
    const r = resumen.rows[0]!;
    return {
      ...r,
      ticket_promedio: r.ventas ? Math.round(r.total / r.ventas) : 0,
      por_medio: medios.rows,
      mas_vendidos: top.rows,
      por_hora: horas.rows,
    };
  });
};
