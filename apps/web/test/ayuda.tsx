import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';
import type { Contexto } from '../src/App.tsx';
import type { Empresa, Producto, Turno, Usuario, Venta } from '../src/api.ts';
import { ProveedorAvisos } from '../src/componentes/Avisos.tsx';
import type { ReactElement } from 'react';

type Respuesta = { status?: number; cuerpo?: unknown };
type Rutas = Record<string, unknown>;

/** Respuesta de error de la API, como la manda el servidor. */
export class Falla {
  constructor(
    readonly status: number,
    readonly error: string,
    readonly codigo?: string,
  ) {}
}

/**
 * Reemplaza fetch por una API de mentira. Las rutas se escriben "GET /productos" (sin el
 * ?filtro) y su valor es la respuesta, una Falla o una función que recibe el cuerpo enviado.
 * Una ruta que no está declarada hace fallar la prueba en vez de pasar inadvertida.
 */
export function simularApi(rutas: Rutas) {
  const llamadas: { ruta: string; url: string; cuerpo: unknown }[] = [];
  vi.stubGlobal('fetch', (url: string, opciones: RequestInit = {}) => {
    const ruta = `${opciones.method ?? 'GET'} ${url.replace(/^\/api/, '').replace(/\?.*$/, '')}`;
    const cuerpo: unknown = typeof opciones.body === 'string' ? JSON.parse(opciones.body) : undefined;
    llamadas.push({ ruta, url, cuerpo });
    if (!(ruta in rutas)) throw new Error(`La prueba no declaró la ruta ${ruta}`);
    const definida = rutas[ruta];
    const valor: unknown = typeof definida === 'function' ? (definida as (c: unknown) => unknown)(cuerpo) : definida;
    const r: Respuesta =
      valor instanceof Falla ? { status: valor.status, cuerpo: { error: valor.error, codigo: valor.codigo } } : { cuerpo: valor };
    return Promise.resolve(new Response(JSON.stringify(r.cuerpo), { status: r.status ?? 200 }));
  });
  return {
    llamadas,
    /** Cuerpos enviados a una ruta, en orden. */
    enviado: (ruta: string) => llamadas.filter((l) => l.ruta === ruta).map((l) => l.cuerpo),
  };
}

export const cajera: Usuario = { id: 2, usuario: 'camila', nombre: 'Camila Rojas', rol: 'cajero', caja: 'caja-1' };
export const admin: Usuario = { id: 1, usuario: 'jorge', nombre: 'Jorge Soto', rol: 'admin', caja: 'caja-1' };

export const empresa: Empresa = {
  razon_social: 'Almacén de prueba',
  rut: '76.000.000-0',
  giro: 'Venta de alimentos',
  direccion: 'Calle 123',
  comuna: 'Ñuñoa',
  boleta: { proveedor: 'simulado', valida_ante_sii: false },
  pagos: { proveedor: 'simulado' },
};

const producto = (p: Partial<Producto> & Pick<Producto, 'id' | 'codigo' | 'nombre' | 'precio'>): Producto => ({
  categoria: 'Abarrotes',
  stock: 20,
  stock_minimo: 5,
  pesable: false,
  es_alcohol: false,
  activo: true,
  stock_bajo: false,
  ...p,
});

export const leche = producto({ id: 1, codigo: '7801610001196', nombre: 'Leche entera 1 L', precio: 1093, categoria: 'Lácteos' });
export const pan = producto({ id: 2, codigo: 'PAN-KG', nombre: 'Pan corriente (kg)', precio: 2390, pesable: true });
export const cerveza = producto({ id: 3, codigo: 'CERV', nombre: 'Cerveza lager', precio: 1290, es_alcohol: true, categoria: 'Alcoholes' });
export const aceite = producto({ id: 4, codigo: 'ACEITE', nombre: 'Aceite vegetal 1 L', precio: 2790, stock: 2, stock_bajo: true });
export const productos = [leche, pan, cerveza, aceite];

export const turno: Turno = {
  id: 7,
  caja: 'caja-1',
  abierto_en: '2026-12-01T12:00:00Z',
  abierto_por: 'Camila Rojas',
  fondo_inicial: 50000,
  ventas: 3,
  total_vendido: 30000,
  efectivo_ventas: 12000,
  por_medio: { efectivo: 12000, debito: 18000 },
  devoluciones: 0,
  total_devuelto: 0,
  efectivo_devuelto: 0,
  efectivo_esperado: 62000,
};

export const venta: Venta = {
  id: 90,
  folio: 15,
  creado_en: '2026-12-01T13:00:00Z',
  caja: 'caja-1',
  cajero: 'Camila Rojas',
  medio_pago: 'efectivo',
  total: 2186,
  neto: 1837,
  iva: 349,
  ajuste_redondeo: 4,
  a_cobrar: 2190,
  recibido: 5000,
  vuelto: 2810,
  codigo_autorizacion: null,
  estado: 'emitida',
  motivo_anulacion: null,
  boleta_estado: 'simulada',
  lineas: [{ producto_id: 1, codigo: leche.codigo, nombre: leche.nombre, precio_unitario: 1093, cantidad: 2, subtotal: 2186 }],
  nota_credito_folio: null,
  monto_devuelto: null,
  reembolso_estado: null,
};

export const contexto = (cambios: Partial<Contexto> = {}): Contexto => ({
  usuario: cajera,
  empresa,
  turno,
  productos,
  recargarTurno: vi.fn(() => Promise.resolve()),
  recargarProductos: vi.fn(() => Promise.resolve()),
  ir: vi.fn(),
  ...cambios,
});

/** Muestra una vista con los avisos disponibles y un usuario que teclea y hace clic. */
export function mostrar(vista: ReactElement) {
  return { usuario: userEvent.setup(), ...render(<ProveedorAvisos>{vista}</ProveedorAvisos>) };
}
