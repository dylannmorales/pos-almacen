import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';

const dia = (col: string) =>
  `(${col} AT TIME ZONE 'America/Santiago')::date = coalesce($1::date, (now() AT TIME ZONE 'America/Santiago')::date)`;

/**
 * Movimientos del día: boletas (+) y notas de crédito (−), cada una en la fecha en que se emitió.
 * Así anular hoy una boleta de ayer descuenta hoy, y el reporte de ayer no cambia.
 */
const MOVIMIENTOS = `
  SELECT v.creado_en AS fecha, v.medio_pago, v.a_cobrar AS monto, v.iva, 1 AS boletas, 0 AS notas
    FROM ventas v WHERE v.estado = 'emitida' AND ${dia('v.creado_en')}
  UNION ALL
  SELECT n.creado_en, n.medio_pago, -n.monto_devuelto, -n.iva, 0, 1
    FROM notas_credito n WHERE ${dia('n.creado_en')}`;

interface Resumen {
  ventas: number;
  total: number;
  iva: number;
  anuladas: number;
}

export const rutasReportes: FastifyPluginAsync = async (app) => {
  const { pool } = app;

  app.get('/dia', { preHandler: app.requerirAdmin }, async (req) => {
    const { fecha } = z
      .object({
        fecha: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional(),
      })
      .parse(req.query);
    const p = [fecha ?? null];
    const [resumen, medios, top, horas] = await Promise.all([
      pool.query<Resumen>(
        `SELECT (coalesce(sum(boletas), 0) - coalesce(sum(notas), 0))::int AS ventas,
                coalesce(sum(monto), 0)::int AS total,
                coalesce(sum(iva), 0)::int AS iva,
                coalesce(sum(notas), 0)::int AS anuladas
           FROM (${MOVIMIENTOS}) m`,
        p,
      ),
      pool.query(
        `SELECT medio_pago, (sum(boletas) - sum(notas))::int AS ventas, sum(monto)::int AS total
           FROM (${MOVIMIENTOS}) m GROUP BY medio_pago HAVING sum(boletas) > 0 ORDER BY total DESC`,
        p,
      ),
      pool.query(
        `SELECT l.nombre, sum(l.cantidad)::float AS cantidad, sum(l.subtotal)::int AS total
           FROM venta_lineas l JOIN ventas v ON v.id = l.venta_id
          WHERE ${dia('v.creado_en')} AND v.estado = 'emitida'
            AND NOT EXISTS (SELECT 1 FROM notas_credito n WHERE n.venta_id = v.id)
          GROUP BY l.nombre ORDER BY total DESC LIMIT 8`,
        p,
      ),
      pool.query(
        `SELECT extract(hour FROM fecha AT TIME ZONE 'America/Santiago')::int AS hora, sum(monto)::int AS total
           FROM (${MOVIMIENTOS}) m GROUP BY 1 ORDER BY 1`,
        p,
      ),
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
