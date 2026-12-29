/**
 * La documentación contra el servidor real, con los datos de la demo:
 *   - cada ruta registrada está documentada, y al revés;
 *   - cada respuesta calza campo a campo con su esquema;
 *   - cada ejemplo de error es, letra por letra, lo que responde el servidor.
 * Si alguien cambia una ruta y olvida la documentación, esto falla.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { crearApp } from '../src/app.js';
import { cargarDatosDemo } from '../src/demo/datos.js';
import { ENDPOINTS, type Endpoint } from '../src/documentacion/endpoints.js';
import { crearMarkdown } from '../src/documentacion/markdown.js';
import { crearDocumento, cuerpoError, erroresDe } from '../src/documentacion/openapi.js';
import { RAIZ } from '../src/entorno.js';
import type { ResultadoPago } from '../src/servicios/pagos.js';
import { configPruebas, entrar, prepararEntorno, type Entorno } from './ayuda.js';

let e: Entorno;
let cajera: string;
let admin: string;
/** Lo que hará el terminal de pago en el próximo cobro. */
let terminal: () => ResultadoPago;
const aprobar = (): ResultadoPago => ({ aprobado: true, codigoAutorizacion: '123456' });

const clave = (x: Pick<Endpoint, 'metodo' | 'ruta'>) => `${x.metodo.toUpperCase()} ${x.ruta}`;
const buscar = (nombre: string): Endpoint => {
  const encontrado = ENDPOINTS.find((x) => clave(x) === nombre);
  if (!encontrado) throw new Error(`${nombre} no está documentado`);
  return encontrado;
};
const vistos = new Set<string>();

interface Peticion {
  ids?: Record<string, string | number>;
  filtros?: Record<string, string>;
  /** Nombre de un ejemplo documentado, o un cuerpo propio. */
  cuerpo?: string | object;
  /** Cookie; por defecto, la del rol que pide el endpoint. */
  como?: string;
  app?: FastifyInstance;
}

/** Hace la petición y comprueba que la respuesta, buena o mala, sea una de las documentadas. */
async function pedir(nombre: string, p: Peticion = {}) {
  const x = buscar(nombre);
  const cookie = p.como ?? { publico: '', sesion: cajera, admin }[x.acceso];
  const url = x.ruta.replace(/\{(\w+)\}/g, (_t, n: string) => String(p.ids?.[n]));
  const payload = typeof p.cuerpo === 'string' ? (x.ejemplos![p.cuerpo] as object) : p.cuerpo;
  const r = await (p.app ?? e.app).inject({
    method: x.metodo.toUpperCase() as 'GET',
    url,
    query: p.filtros,
    headers: cookie ? { cookie } : {},
    payload,
  });
  if (r.statusCode < 400) {
    expect(r.statusCode, `${nombre}: ${r.body}`).toBe(x.status ?? 200);
    const calza = x.respuesta.safeParse(r.json());
    expect(calza.error?.issues ?? [], `${nombre} responde algo distinto a lo documentado`).toEqual([]);
    vistos.add(nombre);
  } else {
    const { codigo } = r.json();
    const documentado = erroresDe(x).find((d) => d.status === r.statusCode && d.codigo === codigo);
    expect(documentado, `${nombre} dio un error sin documentar: ${r.statusCode} ${r.body}`).toBeDefined();
    expect(r.json(), nombre).toEqual(cuerpoError(documentado!));
    vistos.add(`${nombre} ${r.statusCode} ${codigo}`);
  }
  return r;
}

beforeAll(async () => {
  terminal = aprobar;
  e = await prepararEntorno({
    procesadorPagos: { nombre: 'simulado', cobrar: async () => Promise.resolve(terminal()), reversar: () => Promise.resolve(true) },
  });
  await cargarDatosDemo(e.pool, 'caja-prueba');
  cajera = await entrar(e.app, 'camila', 'demo-cajera-123');
  admin = await entrar(e.app, 'jorge', 'demo-admin-123');
});
afterAll(async () => e.cerrar());

describe('documentación escrita', () => {
  it('cubre exactamente las rutas del servidor', () => {
    const registradas = e.app.rutas.filter((r) => !r.includes('/api/docs')).map((r) => r.replace(/:(\w+)/g, '{$1}'));
    expect(ENDPOINTS.map(clave).sort()).toEqual(registradas.sort());
  });

  it('sus ejemplos calzan con los esquemas', () => {
    for (const x of ENDPOINTS) {
      expect(x.respuesta.safeParse(x.ejemploRespuesta).error?.issues ?? [], clave(x)).toEqual([]);
      for (const [n, v] of Object.entries(x.ejemplos ?? {})) expect(x.cuerpo!.safeParse(v).success, `${clave(x)}: ${n}`).toBe(true);
    }
  });

  it('docs/API.md y docs/openapi.json están al día (si falla: npm run docs:api)', () => {
    const leer = (f: string) => readFileSync(path.join(RAIZ, 'docs', f), 'utf8').replaceAll('\r\n', '\n');
    expect(leer('API.md')).toBe(crearMarkdown());
    expect(JSON.parse(leer('openapi.json'))).toEqual(JSON.parse(JSON.stringify(crearDocumento())));
  });

  it('se publica en /api/docs, salvo en producción', async () => {
    expect((await e.app.inject('/api/docs/')).body).toContain('swagger-ui');
    expect((await e.app.inject('/api/docs/json')).json()).toMatchObject({ openapi: '3.1.0' });
    const produccion = await crearApp(configPruebas({ NODE_ENV: 'production' }), e.pool);
    expect((await produccion.inject('/api/docs/')).statusCode).toBe(404);
    await produccion.close();
  });
});

describe('cada endpoint responde lo que dice la documentación', () => {
  it('acceso: sin sesión 401, y la cajera no entra a lo de administrador', async () => {
    for (const x of ENDPOINTS.filter((y) => y.acceso !== 'publico')) {
      await pedir(clave(x), { como: 'pos_sesion=nada', ids: { id: 1, codigo: 'X' }, ...(x.cuerpo ? { cuerpo: {} } : {}) });
      if (x.acceso === 'admin') await pedir(clave(x), { como: cajera, ids: { id: 1 }, ...(x.cuerpo ? { cuerpo: {} } : {}) });
    }
  });

  it('sistema y sesión', async () => {
    await pedir('GET /api/salud');
    await pedir('GET /api/empresa');
    await pedir('GET /api/auth/yo');
    const otra = await entrar(e.app, 'camila', 'demo-cajera-123');
    await pedir('POST /api/auth/logout', { como: otra });
    await pedir('POST /api/auth/login', { cuerpo: 'Cajera de la demo' });
    await pedir('POST /api/auth/login', { cuerpo: { usuario: 'camila', password: '' } });
    await pedir('POST /api/auth/login', { cuerpo: { usuario: 'camila', password: 'clave-mala' } });
    const estricta = await crearApp(configPruebas({ LOGIN_INTENTOS_POR_MINUTO: '1' }), e.pool);
    await pedir('POST /api/auth/login', { cuerpo: 'Cajera de la demo', app: estricta });
    await pedir('POST /api/auth/login', { cuerpo: 'Cajera de la demo', app: estricta });
    await estricta.close();
  });

  it('productos', async () => {
    await pedir('GET /api/productos');
    await pedir('GET /api/productos', { filtros: { q: 'leche', stock_bajo: 'false', limite: '5' } });
    await pedir('GET /api/productos', { filtros: { limite: '501' } });
    await pedir('GET /api/productos/codigo/{codigo}', { ids: { codigo: 'PAN-KG' } });
    await pedir('GET /api/productos/codigo/{codigo}', { ids: { codigo: '7801610001197' } });
    await pedir('GET /api/productos/codigo/{codigo}', { ids: { codigo: 'NO-EXISTE' } });

    const creado = await pedir('POST /api/productos', { cuerpo: 'Por unidad' });
    await pedir('POST /api/productos', { cuerpo: 'Por kilo' });
    await pedir('POST /api/productos', { cuerpo: 'Por unidad' });
    await pedir('POST /api/productos', { cuerpo: { codigo: 'X', nombre: 'Sin precio' } });
    await pedir('POST /api/productos', { cuerpo: { codigo: 'X', nombre: 'Por unidad', precio: 100, stock_inicial: 1.5 } });

    const ids = { id: creado.json().id as number };
    await pedir('PATCH /api/productos/{id}', { ids, cuerpo: 'Cambiar el precio' });
    await pedir('PATCH /api/productos/{id}', { ids, cuerpo: {} });
    await pedir('PATCH /api/productos/{id}', { ids: { id: 9999 }, cuerpo: 'Cambiar el precio' });

    const stock = 'POST /api/productos/{id}/stock';
    await pedir(stock, { ids, cuerpo: 'Llegó mercadería' });
    await pedir(stock, { ids, cuerpo: 'Producto vencido' });
    await pedir(stock, { ids, cuerpo: { tipo: 'ingreso', cantidad: 0 } });
    await pedir(stock, { ids, cuerpo: { tipo: 'ingreso', cantidad: -1 } });
    await pedir(stock, { ids, cuerpo: { tipo: 'ajuste', cantidad: -1 } });
    await pedir(stock, { ids, cuerpo: { tipo: 'ingreso', cantidad: 1.5 } });
    await pedir(stock, { ids: { id: 9999 }, cuerpo: 'Llegó mercadería' });

    const historial = await pedir('GET /api/productos/{id}/movimientos', { ids });
    expect(historial.json()).toHaveLength(3);
    await pedir('GET /api/productos/{id}/movimientos', { ids: { id: 'abc' } });
  });

  it('ventas', async () => {
    const vender = (cuerpo: string | object) => pedir('POST /api/ventas', { cuerpo });
    const conDebito = { lineas: [{ producto_id: 2, cantidad: 1 }], medio_pago: 'debito' };
    await vender({ lineas: [], medio_pago: 'efectivo' });
    await vender({ ...conDebito, lineas: [{ producto_id: 2, cantidad: 1.5 }] });
    await vender({ ...conDebito, lineas: [{ producto_id: 25, cantidad: 6 }] });
    await vender({ ...conDebito, medio_pago: 'efectivo', recibido: 100 });
    await vender({ ...conDebito, lineas: [{ producto_id: 9999, cantidad: 1 }] });
    terminal = () => ({ aprobado: false, codigoAutorizacion: null, mensaje: 'Tarjeta sin cupo' });
    await vender(conDebito);
    terminal = () => {
      throw new Error('sin conexión');
    };
    await vender(conDebito);
    terminal = aprobar;
    await vender('Débito, con alcohol');
    const venta = (await vender('Efectivo')).json();
    // El ejemplo de la documentación es esta misma venta: los montos tienen que coincidir.
    const { total, neto, iva, a_cobrar, vuelto, lineas } = venta;
    expect(buscar('POST /api/ventas').ejemploRespuesta).toMatchObject({ total, neto, iva, a_cobrar, vuelto, lineas });

    await pedir('GET /api/ventas/ultima');
    await pedir('GET /api/ventas/{id}', { ids: { id: venta.id } });
    await pedir('GET /api/ventas/{id}', { ids: { id: 'abc' } });
    await pedir('GET /api/ventas/{id}', { ids: { id: 99999 } });
    await pedir('GET /api/ventas');
    await pedir('GET /api/ventas', { filtros: { fecha: '29-12-2026' } });

    const anular = (ids: Peticion['ids'], cuerpo: string | object = 'Cliente se arrepintió') =>
      pedir('POST /api/ventas/{id}/anular', { ids, cuerpo });
    await anular({ id: venta.id }, { motivo: 'x' });
    await anular({ id: 99999 });
    await anular({ id: venta.id });
    await anular({ id: venta.id });

    await e.pool.query('UPDATE folios SET hasta = siguiente - 1');
    await vender('Efectivo');
    await anular({ id: 1 });
    await e.pool.query('UPDATE folios SET hasta = 2147483646');
  });

  it('reportes', async () => {
    const r = await pedir('GET /api/reportes/dia');
    expect(r.json().ventas).toBeGreaterThan(0);
    // 30 de febrero: con el formato correcto pero imposible. Antes daba un error 500.
    await pedir('GET /api/reportes/dia', { filtros: { fecha: '2026-02-30' } });
    await pedir('GET /api/bitacora', { filtros: { accion: 'venta', desde: '2026-01-01T00:00:00Z', limite: '10' } });
    await pedir('GET /api/bitacora', { filtros: { desde: 'ayer' } });
  });

  it('caja', async () => {
    await pedir('GET /api/caja/actual');
    await pedir('GET /api/caja/cierres');
    await pedir('POST /api/caja/abrir', { cuerpo: 'Con sencillo para dar vuelto' });
    await pedir('POST /api/caja/abrir', { cuerpo: { fondo_inicial: -1 } });
    await pedir('POST /api/caja/cerrar', { cuerpo: {} });
    await pedir('POST /api/caja/cerrar', { cuerpo: 'Faltan $150' });
    await pedir('POST /api/caja/cerrar', { cuerpo: 'Faltan $150' });
    await pedir('POST /api/ventas', { cuerpo: 'Efectivo' });
    await pedir('POST /api/ventas/{id}/anular', { ids: { id: 1 }, cuerpo: 'Cliente se arrepintió' });
    expect((await pedir('GET /api/caja/actual')).json()).toEqual({ turno: null });
    await e.pool.query("UPDATE ventas SET caja = 'otra'");
    await pedir('GET /api/ventas/ultima');
    await pedir('POST /api/caja/abrir', { cuerpo: 'Con sencillo para dar vuelto' });
  });

  it('usuarios', async () => {
    await pedir('GET /api/usuarios');
    const ids = { id: (await pedir('POST /api/usuarios', { cuerpo: 'Cajero' })).json().id as number };
    await pedir('POST /api/usuarios', { cuerpo: 'Cajero' });
    await pedir('POST /api/usuarios', { cuerpo: { usuario: 'ñ', nombre: 'X', rol: 'cajero', password: 'una-clave-larga' } });
    await pedir('PATCH /api/usuarios/{id}', { ids, cuerpo: 'Desactivar' });
    await pedir('PATCH /api/usuarios/{id}', { ids, cuerpo: {} });
    await pedir('PATCH /api/usuarios/{id}', { ids: { id: 1 }, cuerpo: 'Desactivar' });
    await pedir('PATCH /api/usuarios/{id}', { ids: { id: 9999 }, cuerpo: 'Desactivar' });
    await pedir('POST /api/usuarios/{id}/contrasena', { ids, cuerpo: 'Clave nueva' });
    await pedir('POST /api/usuarios/{id}/contrasena', { ids, cuerpo: { password: 'corta' } });
    await pedir('POST /api/usuarios/{id}/contrasena', { ids: { id: 9999 }, cuerpo: 'Clave nueva' });
    await pedir('POST /api/usuarios/yo/contrasena', { cuerpo: { actual: 'demo-cajera-123', nueva: 'corta' } });
    await pedir('POST /api/usuarios/yo/contrasena', { cuerpo: 'Clave nueva' });
    await pedir('POST /api/usuarios/yo/contrasena', { cuerpo: 'Clave nueva' });
  });

  it('un valor que no cabe en la base es un 400, no un error interno', async () => {
    const cuerpo = { codigo: 'GIGANTE', nombre: 'Gigante', precio: 100, stock_inicial: 1e12 };
    const r = await e.app.inject({ method: 'POST', url: '/api/productos', headers: { cookie: admin }, payload: cuerpo });
    expect(r.statusCode).toBe(400);
    expect(r.json()).toEqual({ error: 'Un valor está fuera de rango', codigo: 'datos_invalidos' });
  });

  it('no quedó ningún endpoint ni error documentado sin comprobar', () => {
    const documentados = ENDPOINTS.flatMap((x) => [clave(x), ...erroresDe(x).map((d) => `${clave(x)} ${d.status} ${d.codigo}`)]);
    expect([...vistos].sort()).toEqual([...new Set(documentados)].sort());
  });
});
