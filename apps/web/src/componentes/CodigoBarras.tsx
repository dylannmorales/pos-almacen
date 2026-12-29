import { esEan13Valido } from '@pos/core';

// Tablas de codificación EAN-13.
const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const G = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111'];
const R = ['1110010', '1100110', '1101100', '1000010', '1011100', '1001110', '1010000', '1000100', '1001000', '1110100'];
const PARIDAD = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

export function CodigoBarras({ codigo }: { codigo: string }) {
  if (!esEan13Valido(codigo)) {
    return (
      <svg viewBox="0 0 95 60">
        <text x="47" y="34" textAnchor="middle" fontSize="9" fill="#777">
          Sin código EAN-13
        </text>
      </svg>
    );
  }
  const d = [...codigo].map(Number);
  const par = PARIDAD[d[0]!]!;
  let bits = '101';
  for (let i = 1; i <= 6; i++) bits += (par[i - 1] === 'L' ? L : G)[d[i]!];
  bits += '01010';
  for (let i = 7; i <= 12; i++) bits += R[d[i]!];
  bits += '101';
  const barras: number[] = [];
  for (let i = 0; i < bits.length; i++) if (bits[i] === '1') barras.push(i);
  return (
    <svg viewBox="0 0 95 60" preserveAspectRatio="none" fill="#111" role="img" aria-label={`Código de barras ${codigo}`}>
      {barras.map((i) => (
        <rect key={i} x={i} y={0} width={1} height={i < 3 || (i >= 45 && i < 50) || i >= 92 ? 60 : 54} />
      ))}
    </svg>
  );
}
