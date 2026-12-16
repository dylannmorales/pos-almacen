import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { registrar } from '../bitacora.js';
import { enTransaccion, type Cliente, type Pool } from '../db/pool.js';
import { ErrorApi } from '../errores.js';

const monto = z.number().int().min(0).max(100_000_000);

export interface ResumenTurno {
  id: number;
  caja: string;
  abierto_en: string;
  abierto_por: string;
  fondo_inicial: number;
  ventas: number;
  total_vendido: number;
  efectivo_ventas: number;
  por_medio: Record<string, number>;
  efectivo_esperado: number;
}

/** Turno abierto de una caja con lo vendido hasta ahora, o null si está cerrada. */
export async function turnoAbierto(db: Pool | Cliente, caja: string, bloquear = false): Promise<ResumenTurno | null> {
  const { rows } = await db.query<{ id: number; caja: string; abierto_en: string; abierto_por: string; fondo_inicial: number }>(
    `SELECT t.id, t.caja, t.abierto_en, u.nombre AS abierto_por, t.fondo_inicial
       FROM turnos_caja t JOIN usuarios u ON u.id = t.abierto_por
      WHERE t.caja = $1 AND t.cerrado_en IS NULL ${bloquear ? 'FOR UPDATE OF t' : ''}`,
    [caja],
  );
  const t = rows[0];
  if (!t) return null;
  const medios = await db.query<{ medio_pago: string; n: number; suma: number }>(
    `SELECT medio_pago, count(*)::int AS n, sum(a_cobrar)::int AS suma
       FROM ventas WHERE turno_id = $1 AND estado = 'emitida' GROUP BY medio_pago`,
    [t.id],
  );
  const por_medio: Record<string, number> = {};
  let ventas = 0;
  let total = 0;
  for (const m of medios.rows) {
    por_medio[m.medio_pago] = m.suma;
    ventas += m.n;
    total += m.suma;
  }
  const efectivo = por_medio.efectivo ?? 0;
  return { ...t, ventas, total_vendido: total, efectivo_ventas: efectivo, por_medio, efectivo_esperado: t.fondo_inicial + efectivo };
}

export const rutasCaja: FastifyPluginAsync = async (app) => {
  const { pool } = app;

  app.get('/actual', { preHandler: app.requerirSesion }, async (req) => {
    return { turno: await turnoAbierto(pool, req.usuario!.caja) };
  });

  app.post('/abrir', { preHandler: app.requerirSesion }, async (req, reply) => {
    const { fondo_inicial } = z.object({ fondo_inicial: monto }).parse(req.body);
    const yo = req.usuario!;
    const turno = await enTransaccion(pool, async (c) => {
      if (await turnoAbierto(c, yo.caja)) throw new ErrorApi(409, 'La caja ya está abierta', 'caja_abierta');
      const { rows } = await c.query<{ id: number }>(
        'INSERT INTO turnos_caja (caja, abierto_por, fondo_inicial) VALUES ($1, $2, $3) RETURNING id',
        [yo.caja, yo.id, fondo_inicial],
      );
      await registrar(c, { usuarioId: yo.id, caja: yo.caja, accion: 'caja_abierta', entidad: 'turno', entidadId: rows[0]!.id, detalle: { fondo_inicial } });
      return turnoAbierto(c, yo.caja);
    });
    return reply.status(201).send({ turno });
  });

  app.post('/cerrar', { preHandler: app.requerirSesion }, async (req) => {
    const { efectivo_contado, notas } = z
      .object({ efectivo_contado: monto, notas: z.string().trim().max(300).optional() })
      .parse(req.body);
    const yo = req.usuario!;
    return enTransaccion(pool, async (c) => {
      const t = await turnoAbierto(c, yo.caja, true);
      if (!t) throw new ErrorApi(409, 'La caja no está abierta', 'caja_cerrada');
      const diferencia = efectivo_contado - t.efectivo_esperado;
      await c.query(
        `UPDATE turnos_caja SET cerrado_por = $2, cerrado_en = now(), efectivo_esperado = $3,
                efectivo_contado = $4, diferencia = $5, notas = $6 WHERE id = $1`,
        [t.id, yo.id, t.efectivo_esperado, efectivo_contado, diferencia, notas ?? null],
      );
      await registrar(c, {
        usuarioId: yo.id,
        caja: yo.caja,
        accion: 'caja_cerrada',
        entidad: 'turno',
        entidadId: t.id,
        detalle: { esperado: t.efectivo_esperado, contado: efectivo_contado, diferencia },
      });
      return { ...t, efectivo_contado, diferencia };
    });
  });

  app.get('/cierres', { preHandler: app.requerirSesion }, async () => {
    const { rows } = await pool.query(
      `SELECT t.id, t.caja, t.abierto_en, t.cerrado_en, ua.nombre AS abierto_por, uc.nombre AS cerrado_por,
              t.fondo_inicial, t.efectivo_esperado, t.efectivo_contado, t.diferencia, t.notas,
              (SELECT coalesce(sum(a_cobrar), 0)::int FROM ventas v WHERE v.turno_id = t.id AND v.estado = 'emitida') AS total_vendido
         FROM turnos_caja t
         JOIN usuarios ua ON ua.id = t.abierto_por
         LEFT JOIN usuarios uc ON uc.id = t.cerrado_por
        WHERE t.cerrado_en IS NOT NULL
        ORDER BY t.cerrado_en DESC LIMIT 30`,
    );
    return rows;
  });
};
