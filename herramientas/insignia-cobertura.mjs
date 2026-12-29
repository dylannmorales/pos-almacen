// Escribe la insignia de cobertura del README a partir de coverage/coverage-summary.json.
// La usa el CI. Uso: node herramientas/insignia-cobertura.mjs [salida.svg]
import { readFileSync, writeFileSync } from 'node:fs';

const salida = process.argv[2] ?? 'cobertura.svg';
const { total } = JSON.parse(readFileSync('coverage/coverage-summary.json', 'utf8'));
const pct = Math.floor(total.lines.pct);
const color = pct >= 90 ? '#2f8a5b' : pct >= 75 ? '#b7791f' : '#c8371e';
const texto = (x, t) => `<text x="${x}" y="14">${t}</text>`;

writeFileSync(
  salida,
  `<svg xmlns="http://www.w3.org/2000/svg" width="106" height="20" role="img" aria-label="cobertura: ${pct}%">
<title>cobertura: ${pct}%</title>
<clipPath id="r"><rect width="106" height="20" rx="3"/></clipPath>
<g clip-path="url(#r)"><rect width="66" height="20" fill="#555"/><rect x="66" width="40" height="20" fill="${color}"/></g>
<g fill="#fff" text-anchor="middle" font-family="Verdana,DejaVu Sans,sans-serif" font-size="11">${texto(33, 'cobertura')}${texto(86, `${pct}%`)}</g>
</svg>
`,
);
console.log(`${salida}: ${pct}%`);
