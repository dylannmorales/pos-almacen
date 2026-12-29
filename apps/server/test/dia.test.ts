import { afterAll, beforeAll, expect, it } from 'vitest';
import { enElDia } from '../src/db/dia.js';
import { consultasReporte } from '../src/rutas/reportes.js';
import { consultaBoletasDelDia } from '../src/rutas/ventas.js';
import { prepararEntorno, type Entorno } from './ayuda.js';

let e: Entorno;
beforeAll(async () => {
  e = await prepararEntorno();
});
afterAll(async () => e.cerrar());

it('el rango de un día contiene lo mismo que convertir cada fecha, también al cambiar la hora', async () => {
  // Cada media hora de un año, contra el día que le toca y los dos vecinos. Incluye los cambios
  // de hora de abril y septiembre, cuando un día en Chile dura 25 o 23 horas, y un 29 de febrero.
  const { rows } = await e.pool.query<{ errores: number; duraciones: number[] }>(`
    WITH instantes AS (
      SELECT t, (t AT TIME ZONE 'America/Santiago')::date AS propio
        FROM generate_series('2028-01-01T03:00:00Z'::timestamptz, '2029-01-01T02:30:00Z', interval '30 minutes') t
    ), pares AS (
      SELECT propio + k AS dia, k = 0 AS esperado, ${enElDia('t').replaceAll('$1', '(propio + k)')} AS obtenido
        FROM instantes, generate_series(-1, 1) k
    ), horas AS (SELECT dia, count(*) FILTER (WHERE obtenido)::float / 2 AS n FROM pares GROUP BY dia)
    SELECT (SELECT count(*)::int FROM pares WHERE esperado <> obtenido) AS errores,
           (SELECT array_agg(DISTINCT n ORDER BY n) FROM horas WHERE n > 0) AS duraciones`);
  expect(rows[0]).toEqual({ errores: 0, duraciones: [23, 24, 25] });
});

it('los reportes buscan las ventas por el índice de fecha, no recorriendo la tabla', async () => {
  const c = await e.pool.connect();
  try {
    // Con pocas filas PostgreSQL prefiere leer todo; así se ve si PUEDE usar el índice.
    await c.query('SET enable_seqscan = off');
    for (const [nombre, sql] of Object.entries({ ...consultasReporte(), boletas: consultaBoletasDelDia() })) {
      const { rows } = await c.query<Record<string, string>>(`EXPLAIN ${sql}`, ['2026-06-15']);
      const plan = rows.map((r) => r['QUERY PLAN']).join('\n');
      expect(plan, nombre).toMatch(/ventas_fecha[\s\S]*?Index Cond: \(+creado_en >=/);
    }
  } finally {
    await c.query('RESET enable_seqscan');
    c.release();
  }
});
