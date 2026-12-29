import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { entrar, prepararEntorno, type Entorno } from './ayuda.js';
import { enviarPendientes, type DocumentoTributario, type EmisorBoletas } from '../src/servicios/boletas.js';
import type { ProcesadorPagos } from '../src/servicios/pagos.js';

// Terminal de pago y emisor de prueba, para provocar las fallas que el simulado nunca tiene.
let modoPago: 'aprobar' | 'rechazar' | 'cerrar_caja' = 'aprobar';
let codigo = 100000;
const reversados: string[] = [];
const pagos: ProcesadorPagos = {
  nombre: 'prueba',
  async cobrar() {
    if (modoPago === 'rechazar') return { aprobado: false, codigoAutorizacion: null, mensaje: 'Fondos insuficientes' };
    if (modoPago === 'cerrar_caja') {
      // Otra persona cierra la caja mientras el cliente pasa la tarjeta.
      await e.app.inject({ method: 'POST', url: '/api/caja/cerrar', headers: { cookie: cajero }, payload: { efectivo_contado: 0 } });
    }
    return { aprobado: true, codigoAutorizacion: String(++codigo) };
  },
  async reversar(c) {
    reversados.push(c);
    return true;
  },
};

let sinInternet = false;
const enviados: DocumentoTributario[] = [];
const emisor: EmisorBoletas = {
  nombre: 'prueba',
  validaAnteSii: false,
  async enviar(doc) {
    if (sinInternet) throw new Error('getaddrinfo ENOTFOUND');
    enviados.push(doc);
    return { estado: 'aceptada', trackId: `T-${doc.tipo}-${doc.folio}` };
  },
};

let e: Entorno;
let admin: string;
let cajero: string;
let leche: number;

beforeAll(async () => {
  e = await prepararEntorno({ emisor, procesadorPagos: pagos });
  admin = await entrar(e.app, 'ana');
  cajero = await entrar(e.app, 'beto');
  const r = await e.app.inject({
    method: 'POST',
    url: '/api/productos',
    headers: { cookie: admin },
    payload: { codigo: '7801610001196', nombre: 'Leche', precio: 1000, stock_inicial: 50 },
  });
  leche = r.json().id;
  await abrirCaja();
});
afterAll(async () => e.cerrar());

const abrirCaja = () =>
  e.app.inject({ method: 'POST', url: '/api/caja/abrir', headers: { cookie: cajero }, payload: { fondo_inicial: 10000 } });
const vender = (medio_pago: string, cantidad = 1) =>
  e.app.inject({
    method: 'POST',
    url: '/api/ventas',
    headers: { cookie: cajero },
    payload: { lineas: [{ producto_id: leche, cantidad }], medio_pago },
  });
const anular = (id: number, cookie = admin) =>
  e.app.inject({
    method: 'POST',
    url: `/api/ventas/${id}/anular`,
    headers: { cookie },
    payload: { motivo: 'Cliente devolvió el producto' },
  });
const turnoActual = async () => (await e.app.inject({ method: 'GET', url: '/api/caja/actual', headers: { cookie: cajero } })).json().turno;
const stock = async () => (await e.pool.query('SELECT stock FROM productos WHERE id = $1', [leche])).rows[0].stock;
const ids: Record<number, number> = {};

describe('cobro fuera de la transacción', () => {
  it('un pago rechazado no consume folio ni stock, y queda registrado', async () => {
    const a = await vender('efectivo');
    expect(a.json()).toMatchObject({ folio: 1, estado: 'emitida', boleta_estado: 'aceptada' });
    ids[1] = a.json().id;

    modoPago = 'rechazar';
    const r = await vender('debito');
    modoPago = 'aprobar';
    expect(r.statusCode).toBe(402);
    const { rows } = await e.pool.query("SELECT estado, folio, nota FROM ventas WHERE estado <> 'emitida'");
    expect(rows).toEqual([{ estado: 'fallida', folio: null, nota: 'Pago rechazado: Fondos insuficientes' }]);
    expect(await stock()).toBe(49);

    const b = await vender('debito');
    expect(b.json()).toMatchObject({ folio: 2, estado: 'emitida' });
    ids[2] = b.json().id;
  });

  it('si la venta no se puede completar después de cobrar, el cargo se reversa', async () => {
    modoPago = 'cerrar_caja';
    const r = await vender('credito');
    modoPago = 'aprobar';
    expect(r.statusCode).toBe(409);
    expect(r.json().error).toMatch(/caja se cerró.*se reversó/);
    expect(reversados).toEqual([String(codigo)]);
    expect(await stock()).toBe(48);
    const bit = await e.pool.query("SELECT detalle FROM bitacora WHERE accion = 'pago_reversado'");
    expect(bit.rows[0].detalle).toMatchObject({ codigo_autorizacion: String(codigo), monto: 1000 });

    // El cierre que ocurrió durante el cobro no incluye esa venta.
    const cierre = (await e.app.inject({ method: 'GET', url: '/api/caja/cierres', headers: { cookie: cajero } })).json()[0];
    expect(cierre).toMatchObject({ total_vendido: 2000, efectivo_esperado: 11000 });
  });

  it('sin internet la venta se completa y la boleta se envía después (contingencia)', async () => {
    await abrirCaja();
    expect((await vender('efectivo')).json().folio).toBe(3);
    ids[3] = (await e.pool.query('SELECT id FROM ventas WHERE folio = 3')).rows[0].id;

    sinInternet = true;
    const r = await vender('efectivo', 2);
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({ folio: 4, estado: 'emitida', boleta_estado: 'pendiente' });
    ids[4] = r.json().id;
    const pendiente = await e.pool.query('SELECT intentos, ultimo_error FROM envios_sii WHERE folio = 4');
    expect(pendiente.rows[0]).toEqual({ intentos: 1, ultimo_error: 'getaddrinfo ENOTFOUND' });

    sinInternet = false;
    expect(await enviarPendientes(e.pool, emisor)).toBe(1);
    const v = await e.app.inject({ method: 'GET', url: `/api/ventas/${ids[4]}`, headers: { cookie: cajero } });
    expect(v.json()).toMatchObject({ boleta_estado: 'aceptada', boleta_track_id: 'T-39-4' });
  });
});

describe('anulación con nota de crédito', () => {
  it('emite una nota de crédito y descuenta el efectivo devuelto del arqueo', async () => {
    const antes = await turnoActual();
    const r = await anular(ids[4]!);
    expect(r.json()).toMatchObject({ estado: 'anulada', folio: 4, nota_credito_folio: 1, monto_devuelto: 2000, reembolso_estado: 'hecho' });
    const despues = await turnoActual();
    expect(despues.efectivo_esperado).toBe(antes.efectivo_esperado - 2000);
    expect(despues).toMatchObject({ devoluciones: 1, efectivo_devuelto: 2000 });

    // La venta original no se modificó; la nota de crédito se envió al SII referenciando la boleta.
    const v = await e.pool.query('SELECT estado FROM ventas WHERE id = $1', [ids[4]]);
    expect(v.rows[0].estado).toBe('emitida');
    expect(enviados.at(-1)).toMatchObject({ tipo: 61, folio: 1, total: 2000, referencia: { tipo: 39, folio: 4 } });
    expect((await anular(ids[4]!)).statusCode).toBe(409);
  });

  it('anular una venta de un turno ya cerrado no cambia ese cierre y reversa la tarjeta', async () => {
    const cierres = () => e.app.inject({ method: 'GET', url: '/api/caja/cierres', headers: { cookie: cajero } }).then((r) => r.json());
    const antes = await cierres();
    const r = await anular(ids[2]!);
    expect(r.json()).toMatchObject({ nota_credito_folio: 2, reembolso_estado: 'hecho' });
    expect(reversados.at(-1)).toBe(r.json().codigo_autorizacion);
    expect(await cierres()).toEqual(antes);
    // Fue con débito: el efectivo del turno actual no cambia, pero la devolución queda en este turno.
    expect(await turnoActual()).toMatchObject({ devoluciones: 2, total_devuelto: 3000, efectivo_devuelto: 2000 });
  });

  it('no se anula con la caja cerrada: la devolución necesita un turno abierto', async () => {
    await e.app.inject({ method: 'POST', url: '/api/caja/cerrar', headers: { cookie: cajero }, payload: { efectivo_contado: 10000 } });
    const r = await anular(ids[3]!);
    expect(r.statusCode).toBe(409);
    expect(r.json().codigo).toBe('caja_cerrada');
  });

  it('el reporte del día descuenta las notas de crédito', async () => {
    const r = await e.app.inject({ method: 'GET', url: '/api/reportes/dia', headers: { cookie: admin } });
    // 4 boletas por 5.000, menos 2 notas de crédito por 3.000.
    expect(r.json()).toMatchObject({ ventas: 2, total: 2000, anuladas: 2 });
  });

  it('los folios de boletas y notas de crédito son correlativos, sin saltos', async () => {
    const b = await e.pool.query('SELECT folio FROM ventas WHERE folio IS NOT NULL ORDER BY folio');
    const n = await e.pool.query('SELECT folio FROM notas_credito ORDER BY folio');
    expect(b.rows.map((x) => x.folio)).toEqual([1, 2, 3, 4]);
    expect(n.rows.map((x) => x.folio)).toEqual([1, 2]);
  });
});
