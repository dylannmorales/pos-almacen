/**
 * Cobro con tarjeta. El procesador real habla con el terminal integrado de
 * Transbank o Getnet por puerto serial desde el PC de la caja. Mientras no haya
 * terminal, el simulado aprueba todo con un código de autorización inventado.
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
}

export const pagoSimulado: ProcesadorPagos = {
  nombre: 'simulado',
  async cobrar() {
    return { aprobado: true, codigoAutorizacion: String(randomInt(100000, 1000000)) };
  },
};

export function crearProcesador(proveedor: 'simulado'): ProcesadorPagos {
  switch (proveedor) {
    case 'simulado':
      return pagoSimulado;
  }
}
