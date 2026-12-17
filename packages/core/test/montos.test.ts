import { describe, expect, it } from 'vitest';
import { desglosarIva, formatearPesos, redondearEfectivo } from '../src/montos.js';

describe('desglosarIva', () => {
  it('neto + IVA siempre suma el total', () => {
    for (let total = 0; total <= 50000; total += 7) {
      const { neto, iva } = desglosarIva(total);
      expect(neto + iva).toBe(total);
    }
  });
  it('calcula el 19%', () => {
    expect(desglosarIva(1190)).toEqual({ neto: 1000, iva: 190 });
    expect(desglosarIva(1000)).toEqual({ neto: 840, iva: 160 });
  });
  it('rechaza decimales', () => {
    expect(() => desglosarIva(10.5)).toThrow();
  });
});

describe('redondearEfectivo (Ley 20.956)', () => {
  it.each([
    [1990, 1990],
    [1991, 1990],
    [1995, 1990],
    [1996, 2000],
    [1999, 2000],
    [5, 0],
    [6, 10],
  ])('%i → %i', (total, esperado) => {
    expect(redondearEfectivo(total)).toBe(esperado);
  });
});

describe('formatearPesos', () => {
  it('usa formato chileno', () => {
    expect(formatearPesos(12990).replace(/\s/g, '')).toBe('$12.990');
  });
});
