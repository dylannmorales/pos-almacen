import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import type { Pool } from './pool.js';

const carpeta = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migraciones');

/** Aplica, en orden y una sola vez, los archivos .sql de la carpeta migraciones. */
export async function migrar(pool: Pool): Promise<string[]> {
  const cliente = await pool.connect();
  const aplicadas: string[] = [];
  try {
    // Un candado evita que dos procesos migren a la vez.
    await cliente.query('SELECT pg_advisory_lock(72_610_001)');
    await cliente.query(
      'CREATE TABLE IF NOT EXISTS migraciones (nombre text PRIMARY KEY, aplicada_en timestamptz NOT NULL DEFAULT now())',
    );
    const { rows } = await cliente.query<{ nombre: string }>('SELECT nombre FROM migraciones');
    const hechas = new Set(rows.map((r) => r.nombre));
    const archivos = (await readdir(carpeta)).filter((f) => f.endsWith('.sql')).sort();
    for (const archivo of archivos) {
      if (hechas.has(archivo)) continue;
      const sql = await readFile(path.join(carpeta, archivo), 'utf8');
      await cliente.query('BEGIN');
      try {
        await cliente.query(sql);
        await cliente.query('INSERT INTO migraciones (nombre) VALUES ($1)', [archivo]);
        await cliente.query('COMMIT');
        aplicadas.push(archivo);
      } catch (e) {
        await cliente.query('ROLLBACK');
        throw new Error(`Falló la migración ${archivo}: ${(e as Error).message}`, { cause: e });
      }
    }
  } finally {
    await cliente.query('SELECT pg_advisory_unlock(72_610_001)').catch(() => undefined);
    cliente.release();
  }
  return aplicadas;
}
