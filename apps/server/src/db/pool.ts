import pg from 'pg';

// numeric llega como texto desde PostgreSQL; el stock cabe sin problema en un number.
pg.types.setTypeParser(pg.types.builtins.NUMERIC, (v) => Number(v));
// bigint (ids de bitácora y movimientos) también.
pg.types.setTypeParser(pg.types.builtins.INT8, (v) => Number(v));

export type Pool = pg.Pool;
export type Cliente = pg.PoolClient;

export function crearPool(connectionString: string): pg.Pool {
  return new pg.Pool({ connectionString, max: 10 });
}

/** Ejecuta fn dentro de una transacción; si falla, deshace todo. */
export async function enTransaccion<T>(pool: pg.Pool, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const cliente = await pool.connect();
  try {
    await cliente.query('BEGIN');
    const resultado = await fn(cliente);
    await cliente.query('COMMIT');
    return resultado;
  } catch (e) {
    await cliente.query('ROLLBACK');
    throw e;
  } finally {
    cliente.release();
  }
}
