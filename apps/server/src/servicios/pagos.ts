/**
 * Cobro con tarjeta. El procesador real habla con el terminal integrado de
 * Transbank o Getnet por puerto serial desde el PC de la caja. Mientras no haya
 * terminal, el simulado aprueba todo con un código de autorización inventado.
 *
 * El cobro nunca ocurre dentro de una transacción de la base de datos: la venta
 * queda 'pendiente', se cobra, y recién entonces se confirma. Si la confirmación
 * falla, se llama a reversar() para devolver el cargo.
 */
import { randomInt } from 'node:crypto';

export type MedioElectronico = 'debito' | 'credito';

export interface ResultadoPago {
  aprobado: boolean;
  codigoAutorizacion: string | null;
  mensaje?: string;
}

export interface ProcesadorPagos {
  readonly nombre: string;
  cobrar(monto: number, medio: MedioElectronico): Promise<ResultadoPago>;
  /** Anula un cargo aprobado (venta que no se pudo completar, o nota de crédito). Devuelve true si se hizo. */
  reversar(codigoAutorizacion: string, monto: number): Promise<boolean>;
}

export const pagoSimulado: ProcesadorPagos = {
  nombre: 'simulado',
  async cobrar() {
    return { aprobado: true, codigoAutorizacion: String(randomInt(100000, 1000000)) };
  },
  async reversar() {
    return true;
  },
};

export function crearProcesador(proveedor: 'simulado'): ProcesadorPagos {
  switch (proveedor) {
    case 'simulado':
      return pagoSimulado;
  }
}
