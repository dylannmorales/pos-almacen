import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { hashearContrasena, validarContrasena, verificarContrasena } from '../auth/contrasenas.js';
import { cerrarSesionesDeUsuario } from '../auth/sesiones.js';
import { registrar } from '../bitacora.js';
import { ErrorApi, noEncontrado } from '../errores.js';
import { paramId } from '../validacion.js';

const contrasena = z.string().superRefine((v, ctx) => {
  const error = validarContrasena(v);
  if (error) ctx.addIssue({ code: z.ZodIssueCode.custom, message: error });
});

export const nuevoUsuario = z.object({
  usuario: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9._-]{3,32}$/, 'Entre 3 y 32 letras minúsculas, números, punto, guion'),
  nombre: z.string().trim().min(1).max(80),
  rol: z.enum(['cajero', 'admin']),
  password: contrasena,
});

export const cambioUsuario = z
  .object({
    nombre: z.string().trim().min(1).max(80),
    rol: z.enum(['cajero', 'admin']),
    activo: z.boolean(),
  })
  .partial()
  .refine((o) => Object.keys(o).length > 0, 'No hay cambios');

export const cuerpoContrasenaPropia = z.object({ actual: z.string().max(128), nueva: contrasena });
export const cuerpoContrasena = z.object({ password: contrasena });

const columnas = 'id, usuario, nombre, rol, activo, (bloqueado_hasta > now()) IS TRUE AS bloqueado, creado_en';

interface FilaUsuario {
  id: number;
  usuario: string;
  nombre: string;
  rol: 'cajero' | 'admin';
  activo: boolean;
  bloqueado: boolean;
  creado_en: string;
}

export const rutasUsuarios: FastifyPluginAsync = async (app) => {
  const { pool } = app;

  // Cambiar la propia contraseña: cualquier usuario con sesión.
  app.post('/yo/contrasena', { preHandler: app.requerirSesion }, async (req) => {
    const { actual, nueva } = cuerpoContrasenaPropia.parse(req.body);
    const yo = req.usuario!;
    const { rows } = await pool.query<{ password_hash: string }>('SELECT password_hash FROM usuarios WHERE id = $1', [yo.id]);
    if (!rows[0] || !(await verificarContrasena(rows[0].password_hash, actual))) {
      throw new ErrorApi(400, 'La contraseña actual no es correcta', 'credenciales');
    }
    await pool.query('UPDATE usuarios SET password_hash = $2 WHERE id = $1', [yo.id, await hashearContrasena(nueva)]);
    await registrar(pool, { usuarioId: yo.id, caja: yo.caja, accion: 'contrasena_cambiada', entidad: 'usuario', entidadId: yo.id });
    return { ok: true };
  });

  app.get('/', { preHandler: app.requerirAdmin }, async () => {
    const { rows } = await pool.query<FilaUsuario>(`SELECT ${columnas} FROM usuarios ORDER BY nombre`);
    return rows;
  });

  app.post('/', { preHandler: app.requerirAdmin }, async (req, reply) => {
    const datos = nuevoUsuario.parse(req.body);
    const { rows } = await pool.query<FilaUsuario>(
      `INSERT INTO usuarios (usuario, nombre, rol, password_hash) VALUES ($1, $2, $3, $4) RETURNING ${columnas}`,
      [datos.usuario, datos.nombre, datos.rol, await hashearContrasena(datos.password)],
    );
    const creado = rows[0]!;
    await registrar(pool, {
      usuarioId: req.usuario!.id,
      caja: req.usuario!.caja,
      accion: 'usuario_creado',
      entidad: 'usuario',
      entidadId: creado.id,
      detalle: { usuario: datos.usuario, rol: datos.rol },
    });
    return reply.status(201).send(creado);
  });

  app.patch('/:id', { preHandler: app.requerirAdmin }, async (req) => {
    const { id } = paramId.parse(req.params);
    const cambios = cambioUsuario.parse(req.body);
    const yo = req.usuario!;
    if (id === yo.id && (cambios.activo === false || cambios.rol === 'cajero')) {
      throw new ErrorApi(400, 'No puedes desactivarte ni quitarte el rol de administrador', 'auto_bloqueo');
    }
    const { rows } = await pool.query<FilaUsuario>(
      `UPDATE usuarios SET nombre = coalesce($2, nombre), rol = coalesce($3, rol), activo = coalesce($4, activo)
        WHERE id = $1 RETURNING ${columnas}`,
      [id, cambios.nombre ?? null, cambios.rol ?? null, cambios.activo ?? null],
    );
    if (!rows[0]) throw noEncontrado('El usuario');
    if (cambios.activo === false || cambios.rol) await cerrarSesionesDeUsuario(pool, id);
    await registrar(pool, {
      usuarioId: yo.id,
      caja: yo.caja,
      accion: 'usuario_modificado',
      entidad: 'usuario',
      entidadId: id,
      detalle: cambios,
    });
    return rows[0];
  });

  // Un administrador asigna una contraseña nueva (olvido o bloqueo). Cierra las sesiones abiertas.
  app.post('/:id/contrasena', { preHandler: app.requerirAdmin }, async (req) => {
    const { id } = paramId.parse(req.params);
    const { password } = cuerpoContrasena.parse(req.body);
    const { rowCount } = await pool.query(
      'UPDATE usuarios SET password_hash = $2, intentos_fallidos = 0, bloqueado_hasta = NULL WHERE id = $1',
      [id, await hashearContrasena(password)],
    );
    if (!rowCount) throw noEncontrado('El usuario');
    await cerrarSesionesDeUsuario(pool, id);
    await registrar(pool, {
      usuarioId: req.usuario!.id,
      caja: req.usuario!.caja,
      accion: 'contrasena_restablecida',
      entidad: 'usuario',
      entidadId: id,
    });
    return { ok: true };
  });
};
