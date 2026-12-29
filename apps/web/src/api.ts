/** Cliente de la API. La sesión viaja en una cookie httpOnly: la pantalla nunca ve el token. */

export class ErrorApi extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly codigo?: string,
  ) {
    super(message);
  }
}

/** Lo que responde la API cuando algo sale mal. */
interface CuerpoError {
  error?: string;
  codigo?: string;
  detalle?: { campo: string; mensaje: string }[];
}

let alExpirar: (() => void) | null = null;
export const avisarSesionExpirada = (fn: () => void) => {
  alExpirar = fn;
};

async function pedir<T>(metodo: string, ruta: string, cuerpo?: unknown): Promise<T> {
  const r = await fetch(`/api${ruta}`, {
    method: metodo,
    headers: cuerpo === undefined ? {} : { 'Content-Type': 'application/json' },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
    credentials: 'same-origin',
  });
  const datos: unknown = r.status === 204 ? null : await r.json().catch(() => null);
  if (!r.ok) {
    if (r.status === 401 && !ruta.startsWith('/auth/login')) alExpirar?.();
    const e = datos as CuerpoError | null;
    throw new ErrorApi(r.status, e?.detalle?.[0]?.mensaje ?? e?.error ?? `Error ${r.status}`, e?.codigo);
  }
  return datos as T;
}

export const api = {
  get: <T>(ruta: string) => pedir<T>('GET', ruta),
  post: <T>(ruta: string, cuerpo: unknown = {}) => pedir<T>('POST', ruta, cuerpo),
  patch: <T>(ruta: string, cuerpo: unknown) => pedir<T>('PATCH', ruta, cuerpo),
};

// Tipos de la API
export type Rol = 'cajero' | 'admin';
export interface Usuario {
  id: number;
  usuario: string;
  nombre: string;
  rol: Rol;
  caja?: string;
}
export interface Producto {
  id: number;
  codigo: string;
  nombre: string;
  categoria: string;
  precio: number;
  stock: number;
  stock_minimo: number;
  pesable: boolean;
  es_alcohol: boolean;
  activo: boolean;
  stock_bajo: boolean;
}
export type MedioPago = 'efectivo' | 'debito' | 'credito' | 'transferencia';
export interface LineaVendida {
  producto_id: number;
  codigo: string;
  nombre: string;
  precio_unitario: number;
  cantidad: number;
  subtotal: number;
}
export interface Venta {
  id: number;
  folio: number;
  creado_en: string;
  caja: string;
  cajero: string;
  medio_pago: MedioPago;
  total: number;
  neto: number;
  iva: number;
  ajuste_redondeo: number;
  a_cobrar: number;
  recibido: number | null;
  vuelto: number | null;
  codigo_autorizacion: string | null;
  estado: 'emitida' | 'anulada';
  motivo_anulacion: string | null;
  boleta_estado: string;
  lineas: LineaVendida[];
  /** Si está anulada: la nota de crédito y si el dinero ya se devolvió. */
  nota_credito_folio: number | null;
  monto_devuelto: number | null;
  reembolso_estado: 'hecho' | 'pendiente' | null;
}
export interface Turno {
  id: number;
  caja: string;
  abierto_en: string;
  abierto_por: string;
  fondo_inicial: number;
  ventas: number;
  total_vendido: number;
  efectivo_ventas: number;
  por_medio: Record<string, number>;
  efectivo_esperado: number;
  devoluciones: number;
  total_devuelto: number;
  efectivo_devuelto: number;
}
export interface Empresa {
  razon_social: string;
  rut: string;
  giro: string;
  direccion: string;
  comuna: string;
  boleta: { proveedor: string; valida_ante_sii: boolean };
  pagos: { proveedor: string };
}
