import { desglosarIva, redondearEfectivo } from './montos.js';

export type MedioPago = 'efectivo' | 'debito' | 'credito' | 'transferencia';

export interface LineaVenta {
  codigo: string;
  nombre: string;
  /** Precio unitario con IVA incluido, en pesos. */
  precioUnitario: number;
  /** Unidades, o kilos con hasta 3 decimales para productos pesables. */
  cantidad: number;
}

export interface TotalesVenta {
  /** Suma de las líneas, con IVA. */
  total: number;
  neto: number;
  iva: number;
  /** Lo que se cobra: igual al total, o redondeado si es efectivo. */
  aCobrar: number;
  /** aCobrar − total (negativo si el redondeo bajó). */
  ajusteRedondeo: number;
}

export function subtotalLinea(linea: LineaVenta): number {
  if (!Number.isSafeInteger(linea.precioUnitario) || linea.precioUnitario < 0) {
    throw new Error('El precio debe ser un entero de pesos no negativo');
  }
  if (!(linea.cantidad > 0)) throw new Error('La cantidad debe ser mayor que cero');
  return Math.round(linea.precioUnitario * linea.cantidad);
}

export function calcularTotales(lineas: readonly LineaVenta[], medio: MedioPago): TotalesVenta {
  const total = lineas.reduce((suma, l) => suma + subtotalLinea(l), 0);
  const { neto, iva } = desglosarIva(total);
  const aCobrar = medio === 'efectivo' ? redondearEfectivo(total) : total;
  return { total, neto, iva, aCobrar, ajusteRedondeo: aCobrar - total };
}

/** Vuelto de un pago en efectivo. Falla si el cliente pagó menos de lo que se cobra. */
export function calcularVuelto(aCobrar: number, recibido: number): number {
  if (!Number.isSafeInteger(recibido)) throw new Error('El monto recibido debe ser un entero de pesos');
  if (recibido < aCobrar) throw new Error('El monto recibido es menor que el total');
  return recibido - aCobrar;
}
