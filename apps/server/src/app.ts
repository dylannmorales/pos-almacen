import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import cookie from '@fastify/cookie';
import { ZodError } from 'zod';
import type { Config } from './config.js';
import type { Pool } from './db/pool.js';
import { buscarSesion, type UsuarioSesion } from './auth/sesiones.js';
import { ErrorApi, noAutenticado, prohibido } from './errores.js';
import { rutasAuth } from './rutas/auth.js';
import { rutasUsuarios } from './rutas/usuarios.js';
import { rutasProductos } from './rutas/productos.js';
import { rutasBitacora } from './rutas/bitacora.js';

export const COOKIE_SESION = 'pos_sesion';

declare module 'fastify' {
  interface FastifyRequest {
    usuario: UsuarioSesion | null;
  }
  interface FastifyInstance {
    pool: Pool;
    config: Config;
    requerirSesion: (req: FastifyRequest) => Promise<void>;
    requerirAdmin: (req: FastifyRequest) => Promise<void>;
  }
}

export async function crearApp(config: Config, pool: Pool): Promise<FastifyInstance> {
  const app = Fastify({
    logger: config.NODE_ENV === 'test' ? false : { level: 'info', redact: ['req.headers.cookie', 'body.password'] },
    bodyLimit: 256 * 1024,
  });

  app.decorate('pool', pool);
  app.decorate('config', config);
  app.decorateRequest('usuario', null);

  // Solo se acepta JSON. Quitar text/plain obliga a que un formulario de otro sitio
  // no pueda enviar peticiones que pasen por "simples" (protección CSRF junto a SameSite=Strict).
  app.removeContentTypeParser('text/plain');

  await app.register(cookie);

  app.addHook('onRequest', async (req) => {
    const token = req.cookies[COOKIE_SESION];
    req.usuario = token ? await buscarSesion(pool, token) : null;
  });

  app.addHook('onSend', async (_req, reply: FastifyReply) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('Cache-Control', 'no-store');
    reply.header('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'");
  });

  app.decorate('requerirSesion', async (req: FastifyRequest) => {
    if (!req.usuario) throw noAutenticado();
  });
  app.decorate('requerirAdmin', async (req: FastifyRequest) => {
    if (!req.usuario) throw noAutenticado();
    if (req.usuario.rol !== 'admin') throw prohibido();
  });

  app.setErrorHandler((error, req, reply) => {
    if (error instanceof ZodError) {
      return reply.status(400).send({
        error: 'Datos inválidos',
        codigo: 'datos_invalidos',
        detalle: error.issues.map((i) => ({ campo: i.path.join('.'), mensaje: i.message })),
      });
    }
    if (error instanceof ErrorApi) {
      return reply.status(error.status).send({ error: error.message, codigo: error.codigo });
    }
    const pgCodigo = (error as { code?: string }).code;
    if (pgCodigo === '23505') {
      return reply.status(409).send({ error: 'Ya existe un registro con ese valor', codigo: 'duplicado' });
    }
    const status = (error as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500) {
      return reply.status(status).send({ error: (error as Error).message, codigo: 'peticion_invalida' });
    }
    req.log.error(error);
    return reply.status(500).send({ error: 'Error interno del servidor', codigo: 'interno' });
  });

  app.get('/api/salud', async () => {
    await pool.query('SELECT 1');
    return { ok: true };
  });

  await app.register(rutasAuth, { prefix: '/api/auth' });
  await app.register(rutasUsuarios, { prefix: '/api/usuarios' });
  await app.register(rutasProductos, { prefix: '/api/productos' });
  await app.register(rutasBitacora, { prefix: '/api/bitacora' });

  return app;
}
