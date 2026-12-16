import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { obtenerHashFicticio, verificarContrasena } from '../auth/contrasenas.js';
import { cerrarSesion, crearSesion } from '../auth/sesiones.js';
import { registrar } from '../bitacora.js';
import { ErrorApi } from '../errores.js';
import { COOKIE_SESION } from '../app.js';

export const MAX_INTENTOS = 5;
export const MINUTOS_BLOQUEO = 15;

const cuerpoLogin = z.object({
  usuario: z.string().trim().toLowerCase().min(1).max(32),
  password: z.string().min(1).max(128),
});

interface FilaLogin {
  id: number;
  nombre: string;
  rol: 'cajero' | 'admin';
  password_hash: string;
  activo: boolean;
  intentos_fallidos: number;
  bloqueado: boolean;
}

export const rutasAuth: FastifyPluginAsync = async (app) => {
  const { pool, config } = app;
  const credencialesInvalidas = () => new ErrorApi(401, 'Usuario o contraseña incorrectos', 'credenciales');

  app.post('/login', async (req, reply) => {
    const { usuario, password } = cuerpoLogin.parse(req.body);
    const { rows } = await pool.query<FilaLogin>(
      `SELECT id, nombre, rol, password_hash, activo, intentos_fallidos,
              coalesce(bloqueado_hasta > now(), false) AS bloqueado
         FROM usuarios WHERE usuario = $1`,
      [usuario],
    );
    const u = rows[0];

    if (!u) {
      await verificarContrasena(await obtenerHashFicticio(), password);
      await registrar(pool, { usuarioId: null, caja: config.CAJA_ID, accion: 'login_fallido', detalle: { usuario } });
      throw credencialesInvalidas();
    }
    if (u.bloqueado) {
      await registrar(pool, { usuarioId: u.id, caja: config.CAJA_ID, accion: 'login_bloqueado' });
      throw new ErrorApi(423, `Cuenta bloqueada por intentos fallidos. Intenta en ${MINUTOS_BLOQUEO} minutos o pide ayuda a un administrador`, 'bloqueado');
    }

    const ok = u.activo && (await verificarContrasena(u.password_hash, password));
    if (!ok) {
      const intentos = u.intentos_fallidos + 1;
      const bloquear = intentos >= MAX_INTENTOS;
      await pool.query(
        `UPDATE usuarios SET intentos_fallidos = $2,
                bloqueado_hasta = CASE WHEN $3 THEN now() + $4 * interval '1 minute' ELSE bloqueado_hasta END
          WHERE id = $1`,
        [u.id, bloquear ? 0 : intentos, bloquear, MINUTOS_BLOQUEO],
      );
      await registrar(pool, {
        usuarioId: u.id,
        caja: config.CAJA_ID,
        accion: bloquear ? 'cuenta_bloqueada' : 'login_fallido',
        detalle: { intentos },
      });
      throw credencialesInvalidas();
    }

    await pool.query('UPDATE usuarios SET intentos_fallidos = 0, bloqueado_hasta = NULL WHERE id = $1', [u.id]);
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
