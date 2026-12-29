import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import type { FilaJson } from '../db/pool.js';

export const filtrosBitacora = z.object({
  desde: z.coerce.date('Usa una fecha y hora ISO 8601').optional(),
  hasta: z.coerce.date('Usa una fecha y hora ISO 8601').optional(),
  accion: z.string().trim().max(60).optional(),
  limite: z.coerce.number().int().min(1).max(1000).default(200),
});

export const rutasBitacora: FastifyPluginAsync = async (app) => {
  app.get('/', { preHandler: app.requerirAdmin }, async (req) => {
    const f = filtrosBitacora.parse(req.query);
    const { rows } = await app.pool.query<FilaJson>(
      `SELECT b.id, b.creado_en, b.caja, b.accion, b.entidad, b.entidad_id, b.detalle, u.nombre AS usuario
         FROM bitacora b LEFT JOIN usuarios u ON u.id = b.usuario_id
        WHERE ($1::timestamptz IS NULL OR b.creado_en >= $1)
          AND ($2::timestamptz IS NULL OR b.creado_en < $2)
          AND ($3::text IS NULL OR b.accion = $3)
        ORDER BY b.creado_en DESC, b.id DESC
        LIMIT $4`,
      [f.desde ?? null, f.hasta ?? null, f.accion ?? null, f.limite],
    );
    return rows;
  });
};
