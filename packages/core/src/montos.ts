/** Montos en pesos chilenos: siempre enteros, sin decimales. */

export const TASA_IVA = 0.19;

function exigirEntero(monto: number, nombre: string): void {
  if (!Number.isSafeInteger(monto)) throw new Error(`${nombre} debe ser un número entero de pesos`);
}

/**
 * Separa neto e IVA de un total con IVA incluido.
 * El neto se redondea al peso y el IVA es la diferencia, así neto + IVA = total siempre.
 */
export function desglosarIva(totalConIva: number): { neto: number; iva: number } {
  exigirEntero(totalConIva, 'El total');
  const neto = Math.round(totalConIva / (1 + TASA_IVA));
  return { neto, iva: totalConIva - neto };
}

/**
 * Redondeo de pagos en efectivo (Ley 20.956): si el total termina en 1 a 5 baja a la
 * decena; si termina en 6 a 9 sube. Los pagos electrónicos se cobran exactos.
 */
export function redondearEfectivo(total: number): number {
  exigirEntero(total, 'El total');
  const unidad = ((total % 10) + 10) % 10;
  if (unidad === 0) return total;
  return unidad <= 5 ? total - unidad : total + (10 - unidad);
}

const formateador = new Intl.NumberFormat('es-CL', {
  style: 'currency',
  currency: 'CLP',
  maximumFractionDigits: 0,
});

export const formatearPesos = (monto: number): string => formateador.format(monto);
