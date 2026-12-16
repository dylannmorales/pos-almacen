/**
 * Códigos de barras GS1 (EAN-13 y EAN-8).
 * Un lector que lee mal un dígito produce un código con dígito verificador inválido:
 * se rechaza en vez de agregar el producto equivocado.
 */

function digitoVerificadorGs1(cuerpo: string): number {
  let suma = 0;
  // Desde la derecha, los dígitos alternan peso 3 y 1, empezando por 3.
  for (let i = 0; i < cuerpo.length; i++) {
    const digito = Number(cuerpo[cuerpo.length - 1 - i]);
    suma += digito * (i % 2 === 0 ? 3 : 1);
  }
  return (10 - (suma % 10)) % 10;
}

function esGs1Valido(codigo: string, largo: number): boolean {
  if (codigo.length !== largo || !/^\d+$/.test(codigo)) return false;
  return digitoVerificadorGs1(codigo.slice(0, -1)) === Number(codigo.at(-1));
}

export const esEan13Valido = (codigo: string): boolean => esGs1Valido(codigo, 13);
export const esEan8Valido = (codigo: string): boolean => esGs1Valido(codigo, 8);

/** Completa un cuerpo de 12 dígitos con su dígito verificador. */
export function completarEan13(cuerpo12: string): string {
  if (!/^\d{12}$/.test(cuerpo12)) throw new Error('El cuerpo de un EAN-13 son 12 dígitos');
  return cuerpo12 + digitoVerificadorGs1(cuerpo12);
}

export type ResultadoCodigo =
  | { valido: true; tipo: 'ean13' | 'ean8' | 'interno' }
  | { valido: false; motivo: string };

/**
 * Valida un código de producto. Los códigos numéricos de 8 o 13 dígitos deben ser
 * EAN válidos. Los códigos internos (pesables, productos sin código) usan el prefijo
 * GS1 de uso interno 20–29 o letras y números.
 */
export function validarCodigo(codigo: string): ResultadoCodigo {
  const c = codigo.trim();
  if (c.length === 0) return { valido: false, motivo: 'El código está vacío' };
  if (c.length > 32) return { valido: false, motivo: 'El código es demasiado largo' };
  if (/^\d{13}$/.test(c)) {
    return esEan13Valido(c)
      ? { valido: true, tipo: 'ean13' }
      : { valido: false, motivo: 'El dígito verificador del EAN-13 no calza' };
  }
  if (/^\d{8}$/.test(c)) {
    return esEan8Valido(c)
      ? { valido: true, tipo: 'ean8' }
      : { valido: false, motivo: 'El dígito verificador del EAN-8 no calza' };
  }
  if (!/^[A-Za-z0-9-]+$/.test(c)) {
    return { valido: false, motivo: 'El código solo puede tener letras, números y guiones' };
  }
  return { valido: true, tipo: 'interno' };
}
