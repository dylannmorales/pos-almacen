// Saca capturas de pantalla del sistema con datos de ejemplo (npm run demo primero).
// Uso: CHROME="ruta a chrome" npm run capturas
import puppeteer from 'puppeteer-core';
const B = process.env.POS_URL ?? 'http://localhost:3000';
const out = process.argv[2] ?? 'docs/capturas';
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME ?? '/usr/bin/google-chrome',
  args: ['--no-sandbox'],
  defaultViewport: { width: 1440, height: 900, deviceScaleFactor: 1 },
});
const page = await browser.newPage();
const errores = [];
page.on('console', (m) => m.type() === 'error' && errores.push(m.text()));
page.on('pageerror', (e) => errores.push(String(e)));
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const foto = async (n) => {
  await espera(400);
  await page.screenshot({ path: `${out}/${n}.png` });
};

async function entrar(u, p) {
  await page.goto(B + '/#venta', { waitUntil: 'networkidle0' });
  await page.waitForSelector('#u');
  await page.type('#u', u);
  await page.type('#p', p);
  await foto('00-login');
  await page.click('button.pri');
  await page.waitForSelector('header.top');
}
async function escanear(c) {
  await page.focus('#scan');
  await page.keyboard.type(c);
  await page.keyboard.press('Enter');
  await espera(150);
}

await entrar('camila', 'demo-cajera-123');
await page.waitForSelector('#scan');
const prods = await page.evaluate(async () => await (await fetch('/api/productos?limite=500')).json());
const c = (n) => prods.find((p) => p.nombre.startsWith(n)).codigo;
await escanear(c('Leche'));
await escanear('2*' + c('Fideos'));
await escanear(c('Pan de molde'));
await escanear(c('Huevos'));
await escanear('0,750*PAN-KG');
await escanear(c('Cerveza'));
await foto('02-alcohol');
await page.click('#md button.pri');
await espera(200);
await foto('01-venta');
await page.keyboard.press('F2');
await page.waitForSelector('#rec');
await page.type('#rec', '20000');
await foto('03-cobrar');
await page.keyboard.press('Enter');
await page.waitForSelector('.receipt');
await foto('04-boleta');
await page.keyboard.press('Escape');
await page.keyboard.press('F3');
await page.waitForSelector('#md input');
await page.keyboard.type('leche');
await foto('05-buscar');
await page.keyboard.press('Escape');
await page.click('#who button');
await espera(300);

await entrar('jorge', 'demo-admin-123');
for (const [h, n] of [
  ['reportes', '06-reportes'],
  ['productos', '07-productos'],
  ['caja', '08-caja'],
  ['usuarios', '09-usuarios'],
]) {
  await page.goto(`${B}/#${h}`, { waitUntil: 'networkidle0' });
  await espera(500);
  await foto(n);
}
await page.goto(`${B}/#reportes`, { waitUntil: 'networkidle0' });
await espera(400);
console.log('errores:', errores);
await browser.close();
