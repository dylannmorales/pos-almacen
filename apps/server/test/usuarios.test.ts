import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { leerConfig } from '../src/config.js';
import { CLAVE, entrar, prepararEntorno, type Entorno } from './ayuda.js';

let e: Entorno;
let admin: string;
let cajero: string;
let beto: number;

beforeAll(async () => {
  e = await prepararEntorno();
  admin = await entrar(e.app, 'ana');
  cajero = await entrar(e.app, 'beto');
  beto = (await e.pool.query<{ id: number }>("SELECT id FROM usuarios WHERE usuario = 'beto'")).rows[0]!.id;
});
afterAll(async () => e.cerrar());

const pedir = (method: 'GET' | 'POST' | 'PATCH', url: string, cookie: string, payload?: object) =>
  e.app.inject({ method, url, headers: { cookie }, payload });

describe('administrar usuarios', () => {
  it('cambia la propia contraseña solo si la actual es correcta', async () => {
    const mala = await pedir('POST', '/api/usuarios/yo/contrasena', cajero, { actual: 'otra-cosa', nueva: 'clave-nueva-456' });
    expect(mala.statusCode).toBe(400);
    const buena = await pedir('POST', '/api/usuarios/yo/contrasena', cajero, { actual: CLAVE, nueva: 'clave-nueva-456' });
    expect(buena.statusCode).toBe(200);
    await expect(entrar(e.app, 'beto', 'clave-nueva-456')).resolves.toContain('pos_sesion=');
  });

  it('desactivar a un usuario le cierra la sesión al tiro', async () => {
    const cookie = await entrar(e.app, 'beto', 'clave-nueva-456');
    expect((await pedir('GET', '/api/auth/yo', cookie)).statusCode).toBe(200);
    const r = await pedir('PATCH', `/api/usuarios/${beto}`, admin, { activo: false });
    expect(r.json()).toMatchObject({ usuario: 'beto', activo: false });
    expect((await pedir('GET', '/api/auth/yo', cookie)).statusCode).toBe(401);
    await pedir('PATCH', `/api/usuarios/${beto}`, admin, { activo: true });
  });

  it('restablecer la contraseña permite entrar con la nueva', async () => {
    const corta = await pedir('POST', `/api/usuarios/${beto}/contrasena`, admin, { password: 'corta' });
    expect(corta.statusCode).toBe(400);
    expect((await pedir('POST', `/api/usuarios/${beto}/contrasena`, admin, { password: 'clave-repuesta-7' })).statusCode).toBe(200);
    cajero = await entrar(e.app, 'beto', 'clave-repuesta-7');
  });

  it('responde 404 si el usuario no existe y 400 si no hay cambios', async () => {
    expect((await pedir('PATCH', '/api/usuarios/9999', admin, { nombre: 'Nadie' })).statusCode).toBe(404);
    expect((await pedir('POST', '/api/usuarios/9999/contrasena', admin, { password: 'clave-repuesta-7' })).statusCode).toBe(404);
    expect((await pedir('PATCH', `/api/usuarios/${beto}`, admin, {})).statusCode).toBe(400);
  });
});

describe('datos del almacén y salud', () => {
  it('avisa a la pantalla que la boleta es de demostración', async () => {
    const r = await pedir('GET', '/api/empresa', cajero);
    expect(r.json()).toMatchObject({ boleta: { proveedor: 'simulado', valida_ante_sii: false } });
    expect((await e.app.inject('/api/salud')).json()).toEqual({ ok: true });
  });
});

describe('configuración', () => {
  it('no parte con una configuración inválida, y dice cuál es el problema', () => {
    expect(() => leerConfig({ DATABASE_URL: 'no-es-una-url' })).toThrow(/DATABASE_URL/);
    expect(() => leerConfig({ DATABASE_URL: 'postgres://pos@localhost/pos', PORT: 'abc' })).toThrow(/PORT/);
  });
});
