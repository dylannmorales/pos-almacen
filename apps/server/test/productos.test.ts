import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { entrar, prepararEntorno, type Entorno } from './ayuda.js';

let e: Entorno;
let admin: string;
let cajero: string;

beforeAll(async () => {
  e = await prepararEntorno();
  admin = await entrar(e.app, 'ana');
  cajero = await entrar(e.app, 'beto');
});
afterAll(async () => e.cerrar());

const leche = {
  codigo: '7801610001196',
  nombre: 'Leche entera 1 L',
  categoria: 'Lácteos',
  precio: 1090,
  stock_minimo: 6,
  stock_inicial: 12,
};

describe('productos', () => {
  it('rechaza un EAN-13 con dígito verificador malo', async () => {
    const r = await e.app.inject({
      method: 'POST',
      url: '/api/productos',
      headers: { cookie: admin },
      payload: { ...leche, codigo: '7801610001197' },
    });
    expect(r.statusCode).toBe(400);
    expect(r.json().detalle[0].mensaje).toMatch(/verificador/);
  });

  it('el cajero no puede crear productos', async () => {
    const r = await e.app.inject({ method: 'POST', url: '/api/productos', headers: { cookie: cajero }, payload: leche });
    expect(r.statusCode).toBe(403);
  });

  it('crea un producto con stock inicial y lo registra', async () => {
    const r = await e.app.inject({ method: 'POST', url: '/api/productos', headers: { cookie: admin }, payload: leche });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({ stock: 12, stock_bajo: false });
    const mov = await e.pool.query('SELECT tipo, cantidad FROM movimientos_stock');
    expect(mov.rows).toEqual([{ tipo: 'ingreso', cantidad: 12 }]);
  });

  it('no permite códigos duplicados', async () => {
    const r = await e.app.inject({ method: 'POST', url: '/api/productos', headers: { cookie: admin }, payload: leche });
    expect(r.statusCode).toBe(409);
  });

  it('el cajero encuentra el producto al escanear', async () => {
    const r = await e.app.inject({ method: 'GET', url: `/api/productos/codigo/${leche.codigo}`, headers: { cookie: cajero } });
    expect(r.statusCode).toBe(200);
    expect(r.json().nombre).toBe('Leche entera 1 L');
    const malo = await e.app.inject({ method: 'GET', url: '/api/productos/codigo/7801610001197', headers: { cookie: cajero } });
    expect(malo.statusCode).toBe(400);
  });

  it('busca por nombre sin que % o _ actúen como comodín', async () => {
    const r = await e.app.inject({ method: 'GET', url: '/api/productos?q=leche', headers: { cookie: cajero } });
    expect(r.json()).toHaveLength(1);
    const comodin = await e.app.inject({ method: 'GET', url: '/api/productos?q=%25', headers: { cookie: cajero } });
    expect(comodin.json()).toHaveLength(0);
  });

  it('un ajuste exige motivo y deja el stock y la bitácora al día', async () => {
    const { rows } = await e.pool.query<{ id: number }>('SELECT id FROM productos');
    const id = rows[0]!.id;
    const sinMotivo = await e.app.inject({
      method: 'POST',
      url: `/api/productos/${id}/stock`,
      headers: { cookie: admin },
      payload: { tipo: 'ajuste', cantidad: -7 },
    });
    expect(sinMotivo.statusCode).toBe(400);

    const r = await e.app.inject({
      method: 'POST',
      url: `/api/productos/${id}/stock`,
      headers: { cookie: admin },
      payload: { tipo: 'ajuste', cantidad: -7, motivo: 'Vencidos' },
    });
    expect(r.json()).toMatchObject({ stock: 5, stock_bajo: true });

    const bajos = await e.app.inject({ method: 'GET', url: '/api/productos?stock_bajo=true', headers: { cookie: cajero } });
    expect(bajos.json()).toHaveLength(1);

    const log = await e.app.inject({ method: 'GET', url: '/api/bitacora?accion=stock_ajustado', headers: { cookie: admin } });
    expect(log.json()[0]).toMatchObject({ usuario: 'Ana Admin', detalle: { cantidad: -7, motivo: 'Vencidos' } });
  });

  it('un producto por unidad no acepta cantidades con decimales', async () => {
    const { rows } = await e.pool.query<{ id: number }>('SELECT id FROM productos');
    const r = await e.app.inject({
      method: 'POST',
      url: `/api/productos/${rows[0]!.id}/stock`,
      headers: { cookie: admin },
      payload: { tipo: 'ingreso', cantidad: 1.5 },
    });
    expect(r.statusCode).toBe(400);
  });

  it('registra el precio anterior y el nuevo al editar', async () => {
    const { rows } = await e.pool.query<{ id: number }>('SELECT id FROM productos');
    await e.app.inject({ method: 'PATCH', url: `/api/productos/${rows[0]!.id}`, headers: { cookie: admin }, payload: { precio: 1190 } });
    const log = await e.app.inject({ method: 'GET', url: '/api/bitacora?accion=producto_modificado', headers: { cookie: admin } });
    expect(log.json()[0].detalle).toEqual({ precio: { antes: 1090, despues: 1190 } });
  });
});

describe('bitácora', () => {
  it('no se puede modificar ni borrar desde la base de datos', async () => {
    await expect(e.pool.query('DELETE FROM bitacora')).rejects.toThrow(/no se puede/);
    await expect(e.pool.query("UPDATE bitacora SET accion = 'x'")).rejects.toThrow(/no se puede/);
  });

  it('solo la ve un administrador', async () => {
    const r = await e.app.inject({ method: 'GET', url: '/api/bitacora', headers: { cookie: cajero } });
    expect(r.statusCode).toBe(403);
  });
});
