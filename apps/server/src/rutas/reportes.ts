import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';

const DIA = `(v.creado_en AT TIME ZONE 'America/Santiago')::date = coalesce($1::date, (now() AT TIME ZONE 'America/Santiago')::date)`;

export const rutasReportes: FastifyPluginAsync = async (app) => {
  const { pool } = app;

  app.get('/dia', { preHandler: app.requerirAdmin }, async (req) => {
    const { fecha } = z.object({ fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }).parse(req.query);
    const p = [fecha ?? null];
    const [resumen, medios, top, horas] = await Promise.all([
      pool.query(
        `SELECT count(*) FILTER (WHERE estado = 'emitida')::int AS ventas,
                coalesce(sum(a_cobrar) FILTER (WHERE estado = 'emitida'), 0)::int AS total,
                coalesce(sum(iva) FILTER (WHERE estado = 'emitida'), 0)::int AS iva,
                count(*) FILTER (WHERE estado = 'anulada')::int AS anuladas
           FROM ventas v WHERE ${DIA}`,
        p,
      ),
      pool.query(
        `SELECT medio_pago, count(*)::int AS ventas, sum(a_cobrar)::int AS total
           FROM ventas v WHERE ${DIA} AND estado = 'emitida' GROUP BY medio_pago ORDER BY total DESC`,
        p,
      ),
      pool.query(
        `SELECT l.nombre, sum(l.cantidad)::float AS cantidad, sum(l.subtotal)::int AS total
           FROM venta_lineas l JOIN ventas v ON v.id = l.venta_id
          WHERE ${DIA} AND v.estado = 'emitida' GROUP BY l.nombre ORDER BY total DESC LIMIT 8`,
        p,
      ),
      pool.query(
        `SELECT extract(hour FROM v.creado_en AT TIME ZONE 'America/Santiago')::int AS hora, sum(a_cobrar)::int AS total
           FROM ventas v WHERE ${DIA} AND estado = 'emitida' GROUP BY 1 ORDER BY 1`,
        p,
      ),
    ]);
    const r = resumen.rows[0];
    return {
      ...r,
      ticket_promedio: r.ventas ? Math.round(r.total / r.ventas) : 0,
      por_medio: medios.rows,
      mas_vendidos: top.rows,
      por_hora: horas.rows,
    };
  });
};
