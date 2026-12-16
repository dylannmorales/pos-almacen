import { describe, expect, it } from 'vitest';
import { calcularTotales, calcularVuelto } from '../src/venta.js';

const pan = { codigo: 'PAN-KG', nombre: 'Pan corriente', precioUnitario: 2390, cantidad: 0.5 };
const leche = { codigo: '7801610001196', nombre: 'Leche 1 L', precioUnitario: 1093, cantidad: 2 };

describe('calcularTotales', () => {
  it('redondea solo en efectivo', () => {
    const efectivo = calcularTotales([pan, leche], 'efectivo');
    expect(efectivo.total).toBe(1195 + 2186);
    expect(efectivo.aCobrar).toBe(3380);
    expect(efectivo.ajusteRedondeo).toBe(-1);

    const debito = calcularTotales([pan, leche], 'debito');
    expect(debito.aCobrar).toBe(3381);
    expect(debito.ajusteRedondeo).toBe(0);
  });
  it('desglosa el IVA del total sin redondear', () => {
    const t = calcularTotales([leche], 'efectivo');
    expect(t.neto + t.iva).toBe(t.total);
  });
  it('rechaza cantidades y precios inválidos', () => {
    expect(() => calcularTotales([{ ...pan, cantidad: 0 }], 'debito')).toThrow();
    expect(() => calcularTotales([{ ...pan, precioUnitario: 10.5 }], 'debito')).toThrow();
  });
});

describe('calcularVuelto', () => {
  it('calcula el vuelto y rechaza pagos insuficientes', () => {
    expect(calcularVuelto(3380, 5000)).toBe(1620);
    expect(() => calcularVuelto(3380, 3000)).toThrow();
  });
});
