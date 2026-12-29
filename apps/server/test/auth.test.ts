import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CLAVE, configPruebas, cookieDe, entrar, prepararEntorno, type Entorno } from './ayuda.js';
import { crearApp } from '../src/app.js';
import { MAX_INTENTOS } from '../src/rutas/auth.js';

let e: Entorno;
beforeAll(async () => {
  e = await prepararEntorno();
});
afterAll(async () => e.cerrar());

describe('inicio de sesión', () => {
  it('entrega una cookie httpOnly y SameSite=Strict', async () => {
    const r = await e.app.inject({ method: 'POST', url: '/api/auth/login', payload: { usuario: 'ANA', password: CLAVE } });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ usuario: 'ana', rol: 'admin' });
    const c = r.cookies.find((x) => x.name === 'pos_sesion')!;
    expect(c.httpOnly).toBe(true);
    expect(c.sameSite).toBe('Strict');

    const yo = await e.app.inject({ method: 'GET', url: '/api/auth/yo', headers: { cookie: cookieDe(r) } });
    expect(yo.json()).toMatchObject({ nombre: 'Ana Admin', caja: 'caja-prueba' });
  });

  it('no guarda el token en texto plano', async () => {
    const cookie = await entrar(e.app, 'beto');
    const token = cookie.split('=')[1]!;
    const { rows } = await e.pool.query('SELECT 1 FROM sesiones WHERE token_hash = $1', [token]);
    expect(rows).toHaveLength(0);
  });

  it('responde igual si el usuario no existe o la clave es mala', async () => {
    const a = await e.app.inject({ method: 'POST', url: '/api/auth/login', payload: { usuario: 'nadie', password: 'x' } });
    const b = await e.app.inject({ method: 'POST', url: '/api/auth/login', payload: { usuario: 'beto', password: 'x' } });
    expect(a.statusCode).toBe(401);
    expect(b.statusCode).toBe(401);
    expect(a.json()).toEqual(b.json());
  });

  it(`bloquea la cuenta tras ${MAX_INTENTOS} intentos fallidos, aun con la clave correcta`, async () => {
    await e.pool.query(
      "INSERT INTO usuarios (usuario, nombre, rol, password_hash) SELECT 'carla', 'Carla', 'cajero', password_hash FROM usuarios WHERE usuario = 'beto'",
    );
    for (let i = 0; i < MAX_INTENTOS; i++) {
      await e.app.inject({ method: 'POST', url: '/api/auth/login', payload: { usuario: 'carla', password: 'mala' } });
    }
    const r = await e.app.inject({ method: 'POST', url: '/api/auth/login', payload: { usuario: 'carla', password: CLAVE } });
    expect(r.statusCode).toBe(401);
    const { rows } = await e.pool.query("SELECT accion FROM bitacora WHERE accion = 'cuenta_bloqueada'");
    expect(rows).toHaveLength(1);
  });

  it('una cuenta bloqueada responde igual que un usuario que no existe', async () => {
    const bloqueada = await e.app.inject({ method: 'POST', url: '/api/auth/login', payload: { usuario: 'carla', password: CLAVE } });
    const nadie = await e.app.inject({ method: 'POST', url: '/api/auth/login', payload: { usuario: 'nadie', password: CLAVE } });
    expect(bloqueada.statusCode).toBe(nadie.statusCode);
    expect(bloqueada.json()).toEqual(nadie.json());
  });

  it('intentos simultáneos no se saltan el bloqueo', async () => {
    await e.pool.query(
      "INSERT INTO usuarios (usuario, nombre, rol, password_hash) SELECT 'dora', 'Dora', 'cajero', password_hash FROM usuarios WHERE usuario = 'beto'",
    );
    await Promise.all(
      Array.from({ length: MAX_INTENTOS }, () =>
        e.app.inject({ method: 'POST', url: '/api/auth/login', payload: { usuario: 'dora', password: 'mala' } }),
      ),
    );
    const { rows } = await e.pool.query("SELECT (bloqueado_hasta > now()) IS TRUE AS bloqueada FROM usuarios WHERE usuario = 'dora'");
    expect(rows[0].bloqueada).toBe(true);
  });

  it('limita los intentos de inicio de sesión por IP', async () => {
    const app = await crearApp(configPruebas({ LOGIN_INTENTOS_POR_MINUTO: '3' }), e.pool);
    const intento = () => app.inject({ method: 'POST', url: '/api/auth/login', payload: { usuario: 'nadie', password: 'x' } });
    for (let i = 0; i < 3; i++) expect((await intento()).statusCode).toBe(401);
    const r = await intento();
    expect(r.statusCode).toBe(429);
    expect(r.json().codigo).toBe('demasiados_intentos');
    await app.close();
  });

  it('cerrar sesión invalida la cookie', async () => {
    const cookie = await entrar(e.app, 'beto');
    await e.app.inject({ method: 'POST', url: '/api/auth/logout', headers: { cookie } });
    const r = await e.app.inject({ method: 'GET', url: '/api/auth/yo', headers: { cookie } });
    expect(r.statusCode).toBe(401);
  });

  it('rechaza cuerpos que no sean JSON (protección CSRF)', async () => {
    const r = await e.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'content-type': 'text/plain' },
      payload: '{"usuario":"ana","password":"clave-segura-123"}',
    });
    expect(r.statusCode).toBe(415);
  });

  it('envía cabeceras de seguridad', async () => {
    const r = await e.app.inject({ method: 'GET', url: '/api/salud' });
    expect(r.headers['x-frame-options']).toBe('DENY');
    expect(r.headers['x-content-type-options']).toBe('nosniff');
  });
});

describe('usuarios', () => {
  it('solo un admin crea usuarios, y la contraseña debe ser larga', async () => {
    const cajero = await entrar(e.app, 'beto');
    const admin = await entrar(e.app, 'ana');
    const nuevo = { usuario: 'dani', nombre: 'Dani', rol: 'cajero', password: 'corta' };

    expect((await e.app.inject({ method: 'POST', url: '/api/usuarios', headers: { cookie: cajero }, payload: nuevo })).statusCode).toBe(
      403,
    );
    expect((await e.app.inject({ method: 'POST', url: '/api/usuarios', headers: { cookie: admin }, payload: nuevo })).statusCode).toBe(400);

    const r = await e.app.inject({
      method: 'POST',
      url: '/api/usuarios',
      headers: { cookie: admin },
      payload: { ...nuevo, password: 'una-clave-larga' },
    });
    expect(r.statusCode).toBe(201);
    expect(r.json()).not.toHaveProperty('password_hash');
  });

  it('desactivar a un usuario cierra sus sesiones', async () => {
    const admin = await entrar(e.app, 'ana');
    const dani = await entrar(e.app, 'dani', 'una-clave-larga');
    const { rows } = await e.pool.query<{ id: number }>("SELECT id FROM usuarios WHERE usuario = 'dani'");
    await e.app.inject({ method: 'PATCH', url: `/api/usuarios/${rows[0]!.id}`, headers: { cookie: admin }, payload: { activo: false } });
    expect((await e.app.inject({ method: 'GET', url: '/api/auth/yo', headers: { cookie: dani } })).statusCode).toBe(401);
  });

  it('un admin no puede desactivarse a sí mismo', async () => {
    const admin = await entrar(e.app, 'ana');
    const { rows } = await e.pool.query<{ id: number }>("SELECT id FROM usuarios WHERE usuario = 'ana'");
    const r = await e.app.inject({
      method: 'PATCH',
      url: `/api/usuarios/${rows[0]!.id}`,
      headers: { cookie: admin },
      payload: { activo: false },
    });
    expect(r.statusCode).toBe(400);
  });

  it('cada uno puede cambiar su propia contraseña conociendo la actual', async () => {
    const beto = await entrar(e.app, 'beto');
    const mala = await e.app.inject({
      method: 'POST',
      url: '/api/usuarios/yo/contrasena',
      headers: { cookie: beto },
      payload: { actual: 'otra', nueva: 'nueva-clave-segura' },
    });
    expect(mala.statusCode).toBe(400);
    const buena = await e.app.inject({
      method: 'POST',
      url: '/api/usuarios/yo/contrasena',
      headers: { cookie: beto },
      payload: { actual: CLAVE, nueva: 'nueva-clave-segura' },
    });
    expect(buena.statusCode).toBe(200);
    await entrar(e.app, 'beto', 'nueva-clave-segura');
  });
});
