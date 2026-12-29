// Graba docs/venta.gif: una venta completa (escanear, cobrar, boleta). Con la demo corriendo.
// Uso: CHROME="ruta a chrome" POS_URL=http://localhost:3000 node herramientas/gif-venta.mjs
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const B = process.env.POS_URL ?? 'http://localhost:3000';
const salida = process.argv[2] ?? 'docs/venta.gif';
const dir = mkdtempSync(path.join(tmpdir(), 'gif-'));
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME ?? '/usr/bin/google-chrome',
  args: ['--no-sandbox'],
  defaultViewport: { width: 1280, height: 800, deviceScaleFactor: 1 },
});
const page = await browser.newPage();
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

// Cada cuadro guarda cuánto se muestra; al final ffmpeg los une.
const cuadros = [];
async function cuadro(ms) {
  const f = path.join(dir, `${String(cuadros.length).padStart(4, '0')}.png`);
  await page.screenshot({ path: f });
  cuadros.push([f, ms]);
}

await page.goto(B + '/#venta', { waitUntil: 'networkidle0' });
await page.waitForSelector('#u');
await page.type('#u', 'camila');
await page.type('#p', 'demo-cajera-123');
await page.click('button.pri');
await page.waitForSelector('#scan');
await espera(500);
const prods = await page.evaluate(async () => await (await fetch('/api/productos?limite=500')).json());
const c = (n) => prods.find((p) => p.nombre.startsWith(n)).codigo;

await cuadro(1200);
for (const codigo of [c('Leche'), '2*' + c('Fideos'), c('Pan de molde'), c('Huevos'), c('Bebida cola')]) {
  await page.focus('#scan');
  // El lector escribe el código de golpe: dos cuadros mientras aparece y uno con la línea agregada.
  const mitad = Math.ceil(codigo.length / 2);
  await page.keyboard.type(codigo.slice(0, mitad));
  await cuadro(120);
  await page.keyboard.type(codigo.slice(mitad));
  await cuadro(250);
  await page.keyboard.press('Enter');
  await espera(250);
  await cuadro(800);
}
await page.keyboard.press('F2');
await page.waitForSelector('#rec');
await espera(300);
await cuadro(1100);
for (const parcial of ['20', '20000']) {
  await page.$eval('#rec', (el) => {
    el.value = '';
  });
  await page.type('#rec', parcial);
  await cuadro(parcial.length < 5 ? 200 : 1300);
}
await page.keyboard.press('Enter');
await page.waitForSelector('.receipt');
await espera(500);
await cuadro(3500);
await browser.close();

// Lista para ffmpeg con la duración de cada cuadro; el último se repite como pide el formato.
const lista = cuadros.map(([f, ms]) => `file '${f}'\nduration ${ms / 1000}`).join('\n') + `\nfile '${cuadros.at(-1)[0]}'\n`;
writeFileSync(path.join(dir, 'lista.txt'), lista);
execFileSync('ffmpeg', [
  '-y',
  '-loglevel',
  'error',
  '-f',
  'concat',
  '-safe',
  '0',
  '-i',
  path.join(dir, 'lista.txt'),
  '-vf',
  'fps=10,scale=960:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4',
  salida,
]);
rmSync(dir, { recursive: true });
const total = cuadros.reduce((s, [, ms]) => s + ms, 0) / 1000;
console.log(`${salida}: ${cuadros.length} cuadros, ${total.toFixed(1)} s`);
