import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { crearApp, type Servicios } from '../src/app.js';
import { leerConfig } from '../src/config.js';
import { hashearContrasena } from '../src/auth/contrasenas.js';
import { migrar } from '../src/db/migrar.js';
import { crearPool, type Pool } from '../src/db/pool.js';

export const URL_PRUEBAS = process.env.DATABASE_URL_TEST ?? 'postgres://pos:pos@localhost:5432/pos_test';
export const CLAVE = 'clave-segura-123';

export interface Entorno {
  app: FastifyInstance;
  pool: Pool;
  cerrar: () => Promise<void>;
}

/** Base de datos limpia, migrada, con un admin (ana) y una cajera (beto). */
export async function prepararEntorno(servicios: Servicios = {}): Promise<Entorno> {
  const pool = crearPool(URL_PRUEBAS);
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await migrar(pool);
  const hash = await hashearContrasena(CLAVE);
  await pool.query(
    `INSERT INTO usuarios (usuario, nombre, rol, password_hash) VALUES
       ('ana', 'Ana Admin', 'admin', $1), ('beto', 'Beto Cajero', 'cajero', $1)`,
    [hash],
  );
  const app = await crearApp(configPruebas(), pool, servicios);
  return {
    app,
    pool,
    cerrar: async () => {
      await app.close();
      await pool.end();
    },
  };
}

/** Configuración de pruebas. El límite por IP se sube porque todas las pruebas entran desde la misma. */
export const configPruebas = (extra: Record<string, string> = {}) =>
  leerConfig({ DATABASE_URL: URL_PRUEBAS, NODE_ENV: 'test', CAJA_ID: 'caja-prueba', LOGIN_INTENTOS_POR_MINUTO: '1000', ...extra });

/** Inicia sesión y devuelve la cookie para las siguientes peticiones. */
export async function entrar(app: FastifyInstance, usuario: string, password = CLAVE): Promise<string> {
  const r = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { usuario, password } });
  if (r.statusCode !== 200) throw new Error(`Login falló: ${r.statusCode} ${r.body}`);
  return cookieDe(r);
}

export function cookieDe(r: LightMyRequestResponse): string {
  const c = r.cookies.find((x) => x.name === 'pos_sesion');
  if (!c) throw new Error('Sin cookie de sesión');
  return `pos_sesion=${c.value}`;
}
