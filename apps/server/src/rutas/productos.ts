import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { validarCodigo } from '@pos/core';
import { registrar } from '../bitacora.js';
import { enTransaccion, type FilaJson } from '../db/pool.js';
import { ErrorApi, noEncontrado } from '../errores.js';
import { paramId } from '../validacion.js';

const codigo = z
  .string()
  .trim()
  .superRefine((v, ctx) => {
    const r = validarCodigo(v);
    if (!r.valido) ctx.addIssue({ code: z.ZodIssueCode.custom, message: r.motivo });
  });

const cantidadStock = z
  .number()
  .finite()
  .refine((n) => Math.round(n * 1000) === n * 1000, 'Máximo 3 decimales');

const camposProducto = {
  nombre: z.string().trim().min(1).max(120),
  categoria: z.string().trim().min(1).max(60),
  precio: z.number().int().min(0).max(100_000_000),
  stock_minimo: cantidadStock.refine((n) => n >= 0, 'No puede ser negativo'),
  pesable: z.boolean(),
  es_alcohol: z.boolean(),
};

export const nuevoProducto = z.object({
  codigo,
  ...camposProducto,
  categoria: camposProducto.categoria.default('General'),
  stock_minimo: camposProducto.stock_minimo.default(0),
  pesable: camposProducto.pesable.default(false),
  es_alcohol: camposProducto.es_alcohol.default(false),
  stock_inicial: cantidadStock.refine((n) => n >= 0).default(0),
});

export const cambioProducto = z
  .object({ ...camposProducto, activo: z.boolean() })
  .partial()
  .refine((o) => Object.keys(o).length > 0, 'No hay cambios');

export const movimiento = z.object({
  tipo: z.enum(['ingreso', 'ajuste']),
  cantidad: cantidadStock.refine((n) => n !== 0, 'La cantidad no puede ser cero'),
  motivo: z.string().trim().max(200).optional(),
});

export const filtrosProductos = z.object({
  q: z.string().trim().max(60).optional(),
  stock_bajo: z.enum(['true', 'false']).optional(),
  inactivos: z.enum(['true', 'false']).optional(),
  limite: z.coerce.number().int().min(1).max(500).default(100),
});

export const paramCodigo = z.object({ codigo });

const columnas =
  'id, codigo, nombre, categoria, precio, stock, stock_minimo, pesable, es_alcohol, activo, (stock <= stock_minimo) AS stock_bajo';

interface Producto {
  id: number;
  codigo: string;
  nombre: string;
  precio: number;
  stock: number;
  pesable: boolean;
  [k: string]: unknown;
}

function exigirCantidadValida(pesable: boolean, cantidad: number): void {
  if (!pesable && !Number.isInteger(cantidad)) {
    throw new ErrorApi(400, 'Este producto se vende por unidad: la cantidad debe ser entera', 'cantidad_no_entera');
  }
}

export const rutasProductos: FastifyPluginAsync = async (app) => {
  const { pool } = app;

  app.get('/', { preHandler: app.requerirSesion }, async (req) => {
    const f = filtrosProductos.parse(req.query);
    const condiciones: string[] = [];
    const valores: unknown[] = [];
    if (f.inactivos !== 'true') condiciones.push('activo');
    if (f.stock_bajo === 'true') condiciones.push('stock <= stock_minimo');
    if (f.q) {
      valores.push(`%${f.q.toLowerCase().replace(/[\\%_]/g, (c) => '\\' + c)}%`);
      condiciones.push(
        `(lower(nombre) LIKE $${valores.length} OR lower(categoria) LIKE $${valores.length} OR codigo LIKE $${valores.length})`,
      );
    }
    valores.push(f.limite);
    const where = condiciones.length ? `WHERE ${condiciones.join(' AND ')}` : '';
    const { rows } = await pool.query<Producto>(
      `SELECT ${columnas} FROM productos ${where} ORDER BY nombre LIMIT $${valores.length}`,
      valores,
    );
    return rows;
  });

  // Lo que consulta la caja en cada escaneo.
  app.get('/codigo/:codigo', { preHandler: app.requerirSesion }, async (req) => {
    const { codigo: c } = paramCodigo.parse(req.params);
    const { rows } = await pool.query<Producto>(`SELECT ${columnas} FROM productos WHERE codigo = $1 AND activo`, [c]);
    if (!rows[0]) throw noEncontrado('El producto');
    return rows[0];
  });

  app.post('/', { preHandler: app.requerirAdmin }, async (req, reply) => {
    const d = nuevoProducto.parse(req.body);
    exigirCantidadValida(d.pesable, d.stock_inicial);
    const yo = req.usuario!;
    const creado = await enTransaccion(pool, async (c) => {
      const { rows } = await c.query<Producto>(
        `INSERT INTO productos (codigo, nombre, categoria, precio, stock, stock_minimo, pesable, es_alcohol)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING ${columnas}`,
        [d.codigo, d.nombre, d.categoria, d.precio, d.stock_inicial, d.stock_minimo, d.pesable, d.es_alcohol],
      );
      const p = rows[0]!;
      if (d.stock_inicial > 0) {
        await c.query(
          `INSERT INTO movimientos_stock (producto_id, tipo, cantidad, stock_resultante, motivo, usuario_id)
           VALUES ($1, 'ingreso', $2, $2, 'Stock inicial', $3)`,
          [p.id, d.stock_inicial, yo.id],
        );
      }
      await registrar(c, {
        usuarioId: yo.id,
        caja: yo.caja,
        accion: 'producto_creado',
        entidad: 'producto',
        entidadId: p.id,
        detalle: { codigo: d.codigo, nombre: d.nombre, precio: d.precio },
      });
      return p;
    });
    return reply.status(201).send(creado);
  });

  app.patch('/:id', { preHandler: app.requerirAdmin }, async (req) => {
    const { id } = paramId.parse(req.params);
    const cambios = cambioProducto.parse(req.body);
    const yo = req.usuario!;
    return enTransaccion(pool, async (c) => {
      const antes = (await c.query<Producto>(`SELECT ${columnas} FROM productos WHERE id = $1 FOR UPDATE`, [id])).rows[0];
      if (!antes) throw noEncontrado('El producto');
      const campos = Object.keys(cambios) as (keyof typeof cambios)[];
      const sets = campos.map((k, i) => `${k} = $${i + 2}`);
      const { rows } = await c.query<Producto>(
        `UPDATE productos SET ${sets.join(', ')}, actualizado_en = now() WHERE id = $1 RETURNING ${columnas}`,
        [id, ...campos.map((k) => cambios[k])],
      );
      const detalle: Record<string, { antes: unknown; despues: unknown }> = {};
      for (const k of campos) detalle[k] = { antes: antes[k], despues: cambios[k] };
      await registrar(c, { usuarioId: yo.id, caja: yo.caja, accion: 'producto_modificado', entidad: 'producto', entidadId: id, detalle });
      return rows[0];
    });
  });

  app.post('/:id/stock', { preHandler: app.requerirAdmin }, async (req, reply) => {
    const { id } = paramId.parse(req.params);
    const m = movimiento.parse(req.body);
    if (m.tipo === 'ingreso' && m.cantidad < 0) {
      throw new ErrorApi(400, 'Un ingreso debe ser positivo; usa un ajuste para descontar', 'cantidad_invalida');
    }
    if (m.tipo === 'ajuste' && !m.motivo) {
      throw new ErrorApi(400, 'Un ajuste de stock necesita un motivo (merma, vencido, conteo, etc.)', 'motivo_requerido');
    }
    const yo = req.usuario!;
    const resultado = await enTransaccion(pool, async (c) => {
      const p = (await c.query<Producto>('SELECT id, pesable, stock FROM productos WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (!p) throw noEncontrado('El producto');
      exigirCantidadValida(p.pesable, m.cantidad);
      const { rows } = await c.query<Producto>(
        `UPDATE productos SET stock = stock + $2, actualizado_en = now() WHERE id = $1 RETURNING ${columnas}`,
        [id, m.cantidad],
      );
      const actualizado = rows[0]!;
      await c.query(
        `INSERT INTO movimientos_stock (producto_id, tipo, cantidad, stock_resultante, motivo, usuario_id)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [id, m.tipo, m.cantidad, actualizado.stock, m.motivo ?? null, yo.id],
      );
      await registrar(c, {
        usuarioId: yo.id,
        caja: yo.caja,
        accion: m.tipo === 'ingreso' ? 'stock_ingresado' : 'stock_ajustado',
        entidad: 'producto',
        entidadId: id,
        detalle: { cantidad: m.cantidad, stock_resultante: actualizado.stock, motivo: m.motivo },
      });
      return actualizado;
    });
    return reply.status(201).send(resultado);
  });

  app.get('/:id/movimientos', { preHandler: app.requerirAdmin }, async (req) => {
    const { id } = paramId.parse(req.params);
    const { rows } = await pool.query<FilaJson>(
      `SELECT m.id, m.tipo, m.cantidad, m.stock_resultante, m.motivo, m.creado_en, u.nombre AS usuario
         FROM movimientos_stock m JOIN usuarios u ON u.id = m.usuario_id
        WHERE m.producto_id = $1 ORDER BY m.creado_en DESC, m.id DESC LIMIT 200`,
      [id],
    );
    return rows;
  });
};
