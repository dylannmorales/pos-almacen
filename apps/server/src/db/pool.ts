import pg from 'pg';

// numeric llega como texto desde PostgreSQL; el stock cabe sin problema en un number.
pg.types.setTypeParser(pg.types.builtins.NUMERIC, (v) => Number(v));
// bigint (ids de bitácora y movimientos) también.
pg.types.setTypeParser(pg.types.builtins.INT8, (v) => Number(v));

export type Pool = pg.Pool;
export type Cliente = pg.PoolClient;
/** Una fila que se devuelve tal cual en la respuesta. */
export type FilaJson = Record<string, unknown>;

/**
 * Con una URL postgres:// conecta a un servidor PostgreSQL.
 * Con pglite://carpeta usa PostgreSQL integrado (PGlite), guardado en esa carpeta:
 * no hay que instalar nada, sirve para la demostración en cualquier PC.
 */
export function crearPool(connectionString: string): pg.Pool {
  if (connectionString.startsWith('pglite:')) {
    return new PoolIntegrado(connectionString.slice('pglite:'.length).replace(/^\/\//, '')) as unknown as pg.Pool;
  }
  return new pg.Pool({ connectionString, max: 10 });
}

// Igual que arriba para pg: numeric (1700) e int8 (20) como number.
const NUMEROS = { 1700: Number, 20: Number };

type Fila = Record<string, unknown>;
type Resultado = { rows: Fila[]; rowCount: number };
interface Pglite {
  waitReady: Promise<void>;
  query(sql: string, params?: unknown[], opciones?: object): Promise<{ rows: Fila[]; affectedRows?: number }>;
  exec(sql: string): Promise<{ rows: Fila[]; affectedRows?: number }[]>;
  close(): Promise<void>;
}

/**
 * Imita lo que el sistema usa de pg.Pool (query, connect, release, end) sobre PGlite.
 * PGlite atiende una consulta a la vez, así que las transacciones van en fila.
 */
class PoolIntegrado {
  private db: Promise<Pglite>;
  private turno: Promise<void> = Promise.resolve();

  constructor(carpeta: string) {
    this.db = (async () => {
      const { PGlite } = await import('@electric-sql/pglite');
      const db = new PGlite(carpeta || undefined) as unknown as Pglite;
      await db.waitReady;
      return db;
    })();
  }

  /** Espera su turno y devuelve la función que lo libera. */
  private async tomarTurno(): Promise<() => void> {
    let liberar!: () => void;
    const anterior = this.turno;
    this.turno = new Promise<void>((r) => (liberar = r));
    await anterior;
    return liberar;
  }

  private async ejecutar(sql: string, params?: unknown[]): Promise<Resultado> {
    const db = await this.db;
    // Varias sentencias juntas (migraciones) no caben en una consulta preparada: van con exec.
    const varias = !params?.length && /;\s*\S/.test(sql);
    const r = varias ? ((await db.exec(sql)).at(-1) ?? { rows: [] }) : await db.query(sql, params, { parsers: NUMEROS });
    return { rows: r.rows, rowCount: r.affectedRows || r.rows.length };
  }

  async query(sql: string, params?: unknown[]): Promise<Resultado> {
    const liberar = await this.tomarTurno();
    try {
      return await this.ejecutar(sql, params);
    } finally {
      liberar();
    }
  }

  async connect() {
    const liberar = await this.tomarTurno();
    let libre = false;
    return {
      query: (sql: string, params?: unknown[]) => this.ejecutar(sql, params),
      release: () => {
        if (libre) return;
        libre = true;
        liberar();
      },
    };
  }

  async end(): Promise<void> {
    await (await this.db).close();
  }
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
