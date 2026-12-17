/**
 * Emisión de boletas electrónicas. Hoy solo existe el emisor simulado: el real
 * (un proveedor autorizado por el SII) se agrega como otra implementación de
 * esta interfaz cuando haya un cliente con su contrato y credenciales.
 */
import type { Cliente } from '../db/pool.js';

export interface DatosBoleta {
  ventaId: number;
  total: number;
  neto: number;
  iva: number;
  lineas: { nombre: string; cantidad: number; precioUnitario: number; subtotal: number }[];
}

export interface BoletaEmitida {
  folio: number;
  /** 'simulada' en modo demostración; 'aceptada' / 'pendiente' con un proveedor real. */
  estado: string;
  trackId: string | null;
}

export interface EmisorBoletas {
  readonly nombre: string;
  /** Si es false, la boleta impresa debe decir que no es válida ante el SII. */
  readonly validaAnteSii: boolean;
  /** Pide el folio y emite. Recibe el cliente de la transacción de la venta. */
  emitir(db: Cliente, datos: DatosBoleta): Promise<BoletaEmitida>;
  /** Anula con nota de crédito. */
  anular(db: Cliente, folio: number, motivo: string): Promise<void>;
}

export const emisorSimulado: EmisorBoletas = {
  nombre: 'simulado',
  validaAnteSii: false,
  async emitir(db) {
    const { rows } = await db.query<{ folio: number }>("SELECT nextval('folio_boleta')::int AS folio");
    return { folio: rows[0]!.folio, estado: 'simulada', trackId: null };
  },
  async anular() {
    // Con un proveedor real aquí se emite la nota de crédito electrónica.
  },
};

export function crearEmisor(proveedor: 'simulado'): EmisorBoletas {
  switch (proveedor) {
    case 'simulado':
      return emisorSimulado;
  }
}
