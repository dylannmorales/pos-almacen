import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import { z, ZodError } from 'zod';
import { es } from 'zod/locales';
import type { Config } from './config.js';
import type { Pool } from './db/pool.js';
import { buscarSesion, type UsuarioSesion } from './auth/sesiones.js';
import { ErrorApi, noAutenticado, prohibido } from './errores.js';
import { rutasAuth } from './rutas/auth.js';
import { rutasUsuarios } from './rutas/usuarios.js';
import { rutasProductos } from './rutas/productos.js';
import { rutasBitacora } from './rutas/bitacora.js';
import { rutasCaja } from './rutas/caja.js';
import { rutasVentas } from './rutas/ventas.js';
import { rutasReportes } from './rutas/reportes.js';
import { rutasEmpresa } from './rutas/empresa.js';
import { crearEmisor, enviarPendientes, type EmisorBoletas } from './servicios/boletas.js';
import { publicarDocumentacion, RUTA_DOCS } from './documentacion/pagina.js';
import { crearProcesador, type ProcesadorPagos } from './servicios/pagos.js';

// Los mensajes de validación se muestran en la caja: van en español.
z.config(es());

export const COOKIE_SESION = 'pos_sesion';

declare module 'fastify' {
  interface FastifyRequest {
    usuario: UsuarioSesion | null;
  }
  interface FastifyInstance {
    pool: Pool;
    config: Config;
    /** Todas las rutas registradas, como "GET /api/salud". */
    rutas: string[];
    emisor: EmisorBoletas;
    procesadorPagos: ProcesadorPagos;
    requerirSesion: (req: FastifyRequest) => Promise<void>;
    requerirAdmin: (req: FastifyRequest) => Promise<void>;
  }
}

/** Para pruebas: reemplaza el emisor o el procesador de pagos configurados. */
export interface Servicios {
  emisor?: EmisorBoletas;
  procesadorPagos?: ProcesadorPagos;
}

/** Cada cuánto se reintenta enviar al SII lo que quedó pendiente (por ejemplo, sin internet). */
const SEGUNDOS_REINTENTO_SII = 60;

export async function crearApp(config: Config, pool: Pool, servicios: Servicios = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger: config.NODE_ENV === 'test' ? false : { level: 'info', redact: ['req.headers.cookie', 'body.password'] },
    bodyLimit: 256 * 1024,
  });

  app.decorate('pool', pool);
  app.decorate('config', config);
  app.decorate('rutas', []);
  app.addHook('onRoute', ({ method, url }) => {
    for (const m of [method].flat()) if (m !== 'HEAD') app.rutas.push(`${m} ${url.replace(/(?<=.)\/$/, '')}`);
  });
  app.decorate('emisor', servicios.emisor ?? crearEmisor(config.BOLETA_PROVEEDOR));
  app.decorate('procesadorPagos', servicios.procesadorPagos ?? crearProcesador(config.PAGO_PROVEEDOR));
  app.decorateRequest('usuario', null);

  // Solo se acepta JSON. Quitar text/plain obliga a que un formulario de otro sitio
  // no pueda enviar peticiones que pasen por "simples" (protección CSRF junto a SameSite=Strict).
  app.removeContentTypeParser('text/plain');

  await app.register(cookie);
  // Límite por IP; solo se aplica a las rutas que lo piden (el inicio de sesión).
  await app.register(rateLimit, {
    global: false,
    errorResponseBuilder: () =>
      new ErrorApi(429, 'Demasiados intentos desde este equipo. Espera un minuto y vuelve a intentar', 'demasiados_intentos'),
  });

  if (config.NODE_ENV !== 'test') {
    let reintento: NodeJS.Timeout | undefined;
    app.addHook('onReady', async () => {
      reintento = setInterval(() => {
        enviarPendientes(pool, app.emisor).catch((e) => app.log.warn({ err: e }, 'Envío al SII pendiente'));
      }, SEGUNDOS_REINTENTO_SII * 1000);
      reintento.unref();
    });
    app.addHook('onClose', async () => clearInterval(reintento));
  }

  app.addHook('onRequest', async (req) => {
    const token = req.cookies[COOKIE_SESION];
    req.usuario = token ? await buscarSesion(pool, token) : null;
  });

  app.addHook('onSend', async (req, reply: FastifyReply) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('Cache-Control', 'no-store');
    // Swagger UI pone estilos en línea; solo su página los puede usar.
    const estilos = req.url.startsWith(RUTA_DOCS) ? " style-src 'self' 'unsafe-inline';" : '';
    reply.header(
      'Content-Security-Policy',
      `default-src 'self';${estilos} img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`,
    );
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
    // Clase 22 de PostgreSQL: un dato que no cabe en su columna (un total gigante, un carácter nulo).
    if (pgCodigo?.startsWith('22')) {
      return reply.status(400).send({ error: 'Un valor está fuera de rango', codigo: 'datos_invalidos' });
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
  await app.register(rutasCaja, { prefix: '/api/caja' });
  await app.register(rutasVentas, { prefix: '/api/ventas' });
  await app.register(rutasReportes, { prefix: '/api/reportes' });
  await app.register(rutasEmpresa, { prefix: '/api/empresa' });

  // En el almacén no hace falta; en desarrollo y en la demo, sí.
  if (config.NODE_ENV !== 'production') await publicarDocumentacion(app);

  // En producción el mismo servidor entrega la pantalla web compilada.
  if (config.WEB_DIR) {
    await app.register(fastifyStatic, { root: config.WEB_DIR });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) return reply.status(404).send({ error: 'Ruta no encontrada', codigo: 'no_encontrado' });
      return reply.sendFile('index.html');
    });
  }

  return app;
}
