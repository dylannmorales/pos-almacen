import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { entrar, prepararEntorno, type Entorno } from './ayuda.js';

let e: Entorno;
let admin: string;
let cajero: string;
const ids: Record<string, number> = {};

beforeAll(async () => {
  e = await prepararEntorno();
  admin = await entrar(e.app, 'ana');
  cajero = await entrar(e.app, 'beto');
  const productos = [
    { codigo: '7801610001196', nombre: 'Leche', precio: 1093, stock_inicial: 10 },
    { codigo: 'PAN-KG', nombre: 'Pan (kg)', precio: 2390, pesable: true, stock_inicial: 5 },
    { codigo: 'CERV', nombre: 'Cerveza', precio: 1290, es_alcohol: true, stock_inicial: 6 },
  ];
  for (const p of productos) {
    const r = await e.app.inject({ method: 'POST', url: '/api/productos', headers: { cookie: admin }, payload: p });
    ids[p.codigo] = r.json().id;
  }
});
afterAll(async () => e.cerrar());

const vender = (payload: unknown, cookie = cajero) => e.app.inject({ method: 'POST', url: '/api/ventas', headers: { cookie }, payload });

describe('caja y ventas', () => {
  it('no se vende con la caja cerrada', async () => {
    const r = await vender({ lineas: [{ producto_id: ids['7801610001196'], cantidad: 1 }], medio_pago: 'efectivo' });
    expect(r.statusCode).toBe(409);
  });

  it('abre la caja una sola vez', async () => {
    const r = await e.app.inject({
      method: 'POST',
      url: '/api/caja/abrir',
      headers: { cookie: cajero },
      payload: { fondo_inicial: 20000 },
    });
    expect(r.statusCode).toBe(201);
    const otra = await e.app.inject({ method: 'POST', url: '/api/caja/abrir', headers: { cookie: cajero }, payload: { fondo_inicial: 0 } });
    expect(otra.statusCode).toBe(409);
  });

  it('vende en efectivo con redondeo, vuelto, folio y descuento de stock', async () => {
    const r = await vender({
      lineas: [
        { producto_id: ids['7801610001196'], cantidad: 2 },
        { producto_id: ids['PAN-KG'], cantidad: 0.5 },
      ],
      medio_pago: 'efectivo',
      recibido: 5000,
    });
    expect(r.statusCode).toBe(201);
    const v = r.json();
    expect(v).toMatchObject({ folio: 1, total: 3381, a_cobrar: 3380, ajuste_redondeo: -1, vuelto: 1620, boleta_estado: 'simulada' });
    expect(v.neto + v.iva).toBe(v.total);
    const { rows } = await e.pool.query('SELECT codigo, stock FROM productos ORDER BY id');
    expect(rows).toEqual([
      { codigo: '7801610001196', stock: 8 },
      { codigo: 'PAN-KG', stock: 4.5 },
      { codigo: 'CERV', stock: 6 },
    ]);
  });

  it('ignora precios enviados desde la pantalla', async () => {
    const r = await vender({ lineas: [{ producto_id: ids['7801610001196'], cantidad: 1, precio: 1 }], medio_pago: 'debito' });
    expect(r.json()).toMatchObject({ total: 1093, a_cobrar: 1093, folio: 2 });
    expect(r.json().codigo_autorizacion).toMatch(/^\d{6}$/);
  });

  it('exige confirmar mayoría de edad para alcohol', async () => {
    const sin = await vender({ lineas: [{ producto_id: ids.CERV, cantidad: 1 }], medio_pago: 'debito' });
    expect(sin.statusCode).toBe(400);
    const con = await vender({ lineas: [{ producto_id: ids.CERV, cantidad: 1 }], medio_pago: 'debito', alcohol_confirmado: true });
    expect(con.statusCode).toBe(201);
  });

  it('rechaza pago insuficiente y fracciones en productos por unidad', async () => {
    expect(
      (await vender({ lineas: [{ producto_id: ids['7801610001196'], cantidad: 1 }], medio_pago: 'efectivo', recibido: 500 })).statusCode,
    ).toBe(400);
    expect((await vender({ lineas: [{ producto_id: ids['7801610001196'], cantidad: 1.5 }], medio_pago: 'debito' })).statusCode).toBe(400);
  });

  it('solo un admin anula, con motivo, y el stock vuelve', async () => {
    const { rows } = await e.pool.query<{ id: number }>('SELECT id FROM ventas WHERE folio = 2');
    const id = rows[0]!.id;
    expect(
      (await e.app.inject({ method: 'POST', url: `/api/ventas/${id}/anular`, headers: { cookie: cajero }, payload: { motivo: 'error' } }))
        .statusCode,
    ).toBe(403);
    const r = await e.app.inject({
      method: 'POST',
      url: `/api/ventas/${id}/anular`,
      headers: { cookie: admin },
      payload: { motivo: 'Cliente se arrepintió' },
    });
    expect(r.json().estado).toBe('anulada');
    const s = await e.pool.query("SELECT stock FROM productos WHERE codigo = '7801610001196'");
    expect(s.rows[0].stock).toBe(8);
  });

  it('el reporte del día cuenta solo ventas vigentes', async () => {
    const r = await e.app.inject({ method: 'GET', url: '/api/reportes/dia', headers: { cookie: admin } });
    expect(r.json()).toMatchObject({ ventas: 2, total: 3380 + 1290, anuladas: 1 });
  });

  it('cierra la caja con arqueo', async () => {
    const r = await e.app.inject({
      method: 'POST',
      url: '/api/caja/cerrar',
      headers: { cookie: cajero },
      payload: { efectivo_contado: 23000 },
    });
    expect(r.json()).toMatchObject({ efectivo_esperado: 23380, diferencia: -380 });
    const actual = await e.app.inject({ method: 'GET', url: '/api/caja/actual', headers: { cookie: cajero } });
    expect(actual.json().turno).toBeNull();
  });
});
