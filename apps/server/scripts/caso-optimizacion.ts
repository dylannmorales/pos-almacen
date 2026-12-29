/**
 * Mide el caso de docs/OPTIMIZACION.md: carga años de ventas de mentira y compara tres formas
 * de filtrar un día en los reportes, con EXPLAIN ANALYZE.
 *
 *   npm run caso:optimizacion                 PostgreSQL integrado, en memoria: 90.000 ventas
 *   npm run caso:optimizacion -- --dias=100   con menos días (300 ventas cada uno)
 *   BENCH_DATABASE_URL=postgres://…/pos_bench npm run caso:optimizacion    300.000 ventas
 *
 * Borra la base que usa, así que solo acepta una cuyo nombre termine en _bench.
 */
import { enElDia, type CondicionDia } from '../src/db/dia.js';
import { migrar } from '../src/db/migrar.js';
import { crearPool, type Pool } from '../src/db/pool.js';
import { consultasReporte } from '../src/rutas/reportes.js';
import { consultaBoletasDelDia } from '../src/rutas/ventas.js';

const VENTAS_POR_DIA = 300;
const REPETICIONES = 21;
const url = process.env.BENCH_DATABASE_URL ?? 'pglite://';
// La base integrada vive en memoria y es más lenta: por defecto se carga menos.
const dias = Number(process.argv.find((a) => a.startsWith('--dias='))?.slice(7) ?? (url === 'pglite://' ? 300 : 1000));
if (!Number.isInteger(dias) || dias < 10) throw new Error('--dias debe ser un entero desde 10');
if (url !== 'pglite://' && !new URL(url).pathname.endsWith('_bench')) {
  throw new Error('Este script borra la base: usa una cuyo nombre termine en _bench');
}

/** Como estaba antes: convierte la fecha de cada venta y la compara con el día pedido. */
const convirtiendo: CondicionDia = (columna) =>
  `(${columna} AT TIME ZONE 'America/Santiago')::date = coalesce($1::date, (now() AT TIME ZONE 'America/Santiago')::date)`;

async function cargar(pool: Pool): Promise<void> {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await migrar(pool);
  const c = await pool.connect();
  try {
    // La misma semilla da siempre los mismos datos.
    await c.query('SELECT setseed(0.42)');
    await c.query("INSERT INTO usuarios (usuario, nombre, rol, password_hash) VALUES ('ana', 'Ana', 'admin', 'sin-clave')");
    await c.query(`INSERT INTO productos (codigo, nombre, precio)
                   SELECT 'P' || g, 'Producto ' || g, (300 + random() * 8000)::int FROM generate_series(1, 500) g`);
    await c.query(
      `INSERT INTO turnos_caja (caja, abierto_por, abierto_en, fondo_inicial, cerrado_en, cerrado_por)
       SELECT 'caja-1', 1, t, 50000, t + interval '12 hours', 1
         FROM (SELECT (timestamp '2024-01-01 09:00' + n * interval '1 day') AT TIME ZONE 'America/Santiago' AS t
                 FROM generate_series(0, $1::int - 1) n) x`,
      [dias],
    );
    // Tres productos por venta.
    await c.query(
      `CREATE TEMP TABLE carrito AS
       SELECT v AS venta_id, 1 + floor(random() * 500)::int AS producto_id FROM generate_series(1, $1::int) v, generate_series(1, 3)`,
      [dias * VENTAS_POR_DIA],
    );
    await c.query(
      `INSERT INTO ventas (folio, turno_id, usuario_id, caja, creado_en, medio_pago, total, neto, iva, a_cobrar, boleta_proveedor, estado)
       SELECT s.venta_id, t.id, 1, 'caja-1',
              t.abierto_en + ((s.venta_id - 1) % $1::int) * (interval '12 hours' / $1::int),
              (ARRAY['efectivo', 'debito', 'credito'])[1 + s.venta_id % 3],
              s.total, round(s.total / 1.19), s.total - round(s.total / 1.19), s.total, 'simulado', 'emitida'
         FROM (SELECT k.venta_id, sum(p.precio)::int AS total FROM carrito k JOIN productos p ON p.id = k.producto_id GROUP BY 1) s
         JOIN turnos_caja t ON t.id = 1 + (s.venta_id - 1) / $1::int
        ORDER BY s.venta_id`,
      [VENTAS_POR_DIA],
    );
    await c.query(`INSERT INTO venta_lineas (venta_id, producto_id, codigo, nombre, precio_unitario, cantidad, subtotal)
                   SELECT k.venta_id, p.id, p.codigo, p.nombre, p.precio, 1, p.precio
                     FROM carrito k JOIN productos p ON p.id = k.producto_id ORDER BY k.venta_id`);
    // Una de cada cien boletas se anula.
    await c.query(`INSERT INTO notas_credito (folio, venta_id, turno_id, usuario_id, caja, creado_en, medio_pago, total, neto, iva,
                                              monto_devuelto, motivo, reembolso_estado)
                   SELECT id / 100, id, turno_id, 1, caja, creado_en + interval '10 minutes', medio_pago, total, neto, iva,
                          a_cobrar, 'Prueba', 'hecho' FROM ventas WHERE id % 100 = 0`);
    await c.query('DROP TABLE carrito');
    for (const tabla of ['ventas', 'venta_lineas', 'notas_credito', 'productos', 'usuarios']) await c.query(`VACUUM ANALYZE ${tabla}`);
  } finally {
    c.release();
  }
}

interface Nodo {
  'Shared Hit Blocks': number;
  'Shared Read Blocks': number;
}
interface Medicion {
  ms: number;
  paginas: number;
}

const mediana = (xs: number[]) => xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;

async function medir(pool: Pool, sql: string, dia: string): Promise<Medicion> {
  const tiempos: number[] = [];
  let paginas = 0;
  // Las dos primeras calientan la memoria y no cuentan.
  for (let i = 0; i < REPETICIONES + 2; i++) {
    const { rows } = await pool.query<{ 'QUERY PLAN': { Plan: Nodo; 'Planning Time': number; 'Execution Time': number }[] }>(
      `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${sql}`,
      [dia],
    );
    const r = rows[0]!['QUERY PLAN'][0]!;
    if (i >= 2) tiempos.push(r['Planning Time'] + r['Execution Time']);
    paginas = r.Plan['Shared Hit Blocks'] + r.Plan['Shared Read Blocks'];
  }
  return { ms: mediana(tiempos), paginas };
}

async function plan(pool: Pool, sql: string, dia: string): Promise<string> {
  const { rows } = await pool.query<{ 'QUERY PLAN': string }>(`EXPLAIN (ANALYZE, BUFFERS) ${sql}`, [dia]);
  return rows.map((r) => r['QUERY PLAN']).join('\n');
}

const n = (x: number, decimales = 0) =>
  x.toLocaleString('es-CL', { minimumFractionDigits: decimales, maximumFractionDigits: decimales, useGrouping: 'always' });

const pool = crearPool(url);
try {
  console.log(`Cargando ${n(dias * VENTAS_POR_DIA)} ventas (${n(dias)} días)…`);
  await cargar(pool);
  const { rows } = await pool.query<{ dia: string; version: string }>(
    "SELECT ((min(creado_en) AT TIME ZONE 'America/Santiago')::date + $1::int)::text AS dia, version() AS version FROM ventas",
    [Math.floor(dias * 0.9)],
  );
  const { dia, version } = rows[0]!;
  console.log(`${version}\nDía medido: ${dia}. Mediana de ${REPETICIONES} repeticiones.\n`);

  const consultas = (c: CondicionDia) => ({ ...consultasReporte(c), boletas: consultaBoletasDelDia(c) });
  const medirTodas = async (c: CondicionDia) => {
    const r: Record<string, Medicion> = {};
    for (const [nombre, sql] of Object.entries(consultas(c))) r[nombre] = await medir(pool, sql, dia);
    return r;
  };

  const antes = await medirTodas(convirtiendo);
  const planAntes = await plan(pool, consultas(convirtiendo).resumen, dia);
  const rango = await medirTodas(enElDia);
  const planRango = await plan(pool, consultas(enElDia).resumen, dia);

  // Alternativa: dejar la consulta como estaba e indexar la fecha ya convertida.
  await pool.query("CREATE INDEX ventas_dia ON ventas (((creado_en AT TIME ZONE 'America/Santiago')::date))");
  await pool.query("CREATE INDEX notas_dia ON notas_credito (((creado_en AT TIME ZONE 'America/Santiago')::date))");
  await pool.query('ANALYZE ventas');
  await pool.query('ANALYZE notas_credito');
  const indice = await medirTodas(convirtiendo);
  const { rows: t } = await pool.query<{ kb: number }>(
    "SELECT ((pg_relation_size('ventas_dia') + pg_relation_size('notas_dia')) / 1024)::int AS kb",
  );

  const suma = (m: Record<string, Medicion>): Medicion => ({
    ms: Object.values(m).reduce((s, x) => s + x.ms, 0),
    paginas: Object.values(m).reduce((s, x) => s + x.paginas, 0),
  });
  console.log('| Consulta | Antes | Rango (elegida) | Índice nuevo | Páginas antes | Páginas después |');
  console.log('| --- | --- | --- | --- | --- | --- |');
  const fila = (nombre: string, a: Medicion, b: Medicion, c: Medicion) =>
    console.log(`| ${nombre} | ${n(a.ms, 1)} ms | ${n(b.ms, 1)} ms | ${n(c.ms, 1)} ms | ${n(a.paginas)} | ${n(b.paginas)} |`);
  for (const nombre of Object.keys(antes)) fila(nombre, antes[nombre]!, rango[nombre]!, indice[nombre]!);
  fila('**Total**', suma(antes), suma(rango), suma(indice));
  console.log(`\nEl rango es ${n(suma(antes).ms / suma(rango).ms)} veces más rápido. Los índices nuevos ocupan ${n(t[0]!.kb)} KB.`);
  console.log(`\nPlan de "resumen" antes:\n\n${planAntes}\n\nPlan de "resumen" después:\n\n${planRango}`);
} finally {
  await pool.end();
}
