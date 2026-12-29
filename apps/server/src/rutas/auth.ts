import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { obtenerHashFicticio, verificarContrasena } from '../auth/contrasenas.js';
import { cerrarSesion, crearSesion } from '../auth/sesiones.js';
import { registrar } from '../bitacora.js';
import { ErrorApi } from '../errores.js';
import { COOKIE_SESION } from '../app.js';

export const MAX_INTENTOS = 5;
export const MINUTOS_BLOQUEO = 15;

export const cuerpoLogin = z.object({
  usuario: z.string().trim().toLowerCase().min(1).max(32),
  password: z.string().min(1).max(128),
});

interface FilaLogin {
  id: number;
  nombre: string;
  rol: 'cajero' | 'admin';
  password_hash: string;
  activo: boolean;
  bloqueado: boolean;
}

export const rutasAuth: FastifyPluginAsync = async (app) => {
  const { pool, config } = app;
  // Un solo mensaje para usuario inexistente, clave mala, cuenta desactivada o bloqueada:
  // así la respuesta no revela qué usuarios existen ni cuáles están bloqueados.
  const credencialesInvalidas = () =>
    new ErrorApi(
      401,
      `Usuario o contraseña incorrectos. Tras ${MAX_INTENTOS} intentos fallidos la cuenta se bloquea ${MINUTOS_BLOQUEO} minutos`,
      'credenciales',
    );

  app.post('/login', { config: { rateLimit: { max: config.LOGIN_INTENTOS_POR_MINUTO, timeWindow: 60_000 } } }, async (req, reply) => {
    const { usuario, password } = cuerpoLogin.parse(req.body);
    const { rows } = await pool.query<FilaLogin>(
      `SELECT id, nombre, rol, password_hash, activo,
              coalesce(bloqueado_hasta > now(), false) AS bloqueado
         FROM usuarios WHERE usuario = $1`,
      [usuario],
    );
    const u = rows[0];

    // Siempre se verifica una clave, exista o no el usuario, para que todas las respuestas tarden lo mismo.
    const claveOk = await verificarContrasena(u && !u.bloqueado ? u.password_hash : await obtenerHashFicticio(), password);

    if (!u) {
      await registrar(pool, { usuarioId: null, caja: config.CAJA_ID, accion: 'login_fallido', detalle: { usuario } });
      throw credencialesInvalidas();
    }
    if (u.bloqueado) {
      await registrar(pool, { usuarioId: u.id, caja: config.CAJA_ID, accion: 'login_bloqueado' });
      throw credencialesInvalidas();
    }

    if (!u.activo || !claveOk) {
      // Contador atómico: intentos simultáneos no pueden saltarse el bloqueo.
      const { rows: r } = await pool.query<{ intentos: number; bloqueada: boolean }>(
        `UPDATE usuarios
            SET intentos_fallidos = CASE WHEN intentos_fallidos + 1 >= $2 THEN 0 ELSE intentos_fallidos + 1 END,
                bloqueado_hasta = CASE WHEN intentos_fallidos + 1 >= $2 THEN now() + $3 * interval '1 minute' ELSE bloqueado_hasta END
          WHERE id = $1
      RETURNING intentos_fallidos AS intentos, coalesce(bloqueado_hasta > now(), false) AS bloqueada`,
        [u.id, MAX_INTENTOS, MINUTOS_BLOQUEO],
      );
      const bloqueada = r[0]?.bloqueada ?? false;
      await registrar(pool, {
        usuarioId: u.id,
        caja: config.CAJA_ID,
        accion: bloqueada ? 'cuenta_bloqueada' : 'login_fallido',
        detalle: bloqueada ? { intentos: MAX_INTENTOS } : { intentos: r[0]?.intentos },
      });
      throw credencialesInvalidas();
    }

    // Solo entra si la cuenta sigue activa y sin bloqueo en este momento (otro intento pudo bloquearla).
    const entra = await pool.query(
      `UPDATE usuarios SET intentos_fallidos = 0, bloqueado_hasta = NULL
        WHERE id = $1 AND activo AND (bloqueado_hasta IS NULL OR bloqueado_hasta <= now())`,
      [u.id],
    );
    if (!entra.rowCount) throw credencialesInvalidas();

    const token = await crearSesion(pool, u.id, config.CAJA_ID, config.SESION_HORAS);
    await registrar(pool, { usuarioId: u.id, caja: config.CAJA_ID, accion: 'login' });

    reply.setCookie(COOKIE_SESION, token, {
      path: '/',
      httpOnly: true,
      sameSite: 'strict',
      secure: config.NODE_ENV === 'production',
      maxAge: config.SESION_HORAS * 3600,
    });
    return { id: u.id, usuario, nombre: u.nombre, rol: u.rol };
  });

  app.post('/logout', { preHandler: app.requerirSesion }, async (req, reply) => {
    const token = req.cookies[COOKIE_SESION];
    if (token) await cerrarSesion(pool, token);
    await registrar(pool, { usuarioId: req.usuario!.id, caja: req.usuario!.caja, accion: 'logout' });
    reply.clearCookie(COOKIE_SESION, { path: '/' });
    return { ok: true };
  });

  app.get('/yo', { preHandler: app.requerirSesion }, async (req) => req.usuario);
};
