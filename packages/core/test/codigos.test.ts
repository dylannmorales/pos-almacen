import { describe, expect, it } from 'vitest';
import { completarEan13, esEan13Valido, esEan8Valido, validarCodigo } from '../src/codigos.js';

describe('EAN-13', () => {
  it('acepta códigos reales', () => {
    expect(esEan13Valido('7801610001196')).toBe(true);
    expect(esEan13Valido('4006381333931')).toBe(true);
  });
  it('rechaza un dígito mal leído', () => {
    expect(esEan13Valido('7801610001197')).toBe(false);
    expect(esEan13Valido('7801610011196')).toBe(false);
  });
  it('rechaza largos y caracteres inválidos', () => {
    expect(esEan13Valido('780161000119')).toBe(false);
    expect(esEan13Valido('78016100011a6')).toBe(false);
  });
  it('completa el dígito verificador', () => {
    expect(completarEan13('400638133393')).toBe('4006381333931');
    expect(() => completarEan13('123')).toThrow();
  });
});

describe('EAN-8', () => {
  it('valida el dígito verificador', () => {
    expect(esEan8Valido('96385074')).toBe(true);
    expect(esEan8Valido('96385075')).toBe(false);
  });
});

describe('validarCodigo', () => {
  it('distingue tipos', () => {
    expect(validarCodigo('4006381333931')).toEqual({ valido: true, tipo: 'ean13' });
    expect(validarCodigo('96385074')).toEqual({ valido: true, tipo: 'ean8' });
    expect(validarCodigo('PAN-KG')).toEqual({ valido: true, tipo: 'interno' });
  });
  it('rechaza EAN con verificador malo, vacíos y símbolos', () => {
    expect(validarCodigo('4006381333932').valido).toBe(false);
    expect(validarCodigo('  ').valido).toBe(false);
    expect(validarCodigo('abc;drop').valido).toBe(false);
  });
});
