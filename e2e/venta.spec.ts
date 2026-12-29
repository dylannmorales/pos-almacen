import { expect, test, type Page } from '@playwright/test';

async function entrar(page: Page, usuario: string, clave: string) {
  await page.goto('/');
  await page.getByLabel('Usuario').fill(usuario);
  await page.getByLabel('Contraseña').fill(clave);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByLabel('Código de barras')).toBeFocused();
}

interface Producto {
  codigo: string;
  nombre: string;
  precio: number;
  stock: number;
}

/** Lee un producto por la API, con la sesión del navegador. */
async function producto(page: Page, nombre: string): Promise<Producto> {
  const lista = (await (await page.request.get('/api/productos', { params: { q: nombre } })).json()) as Producto[];
  return lista[0]!;
}

/** Igual que un lector USB: teclea el código de golpe y Enter, sin hacer clic en ninguna parte. */
async function escanear(page: Page, codigo: string) {
  await page.keyboard.type(codigo);
  await page.keyboard.press('Enter');
}

test('una venta completa en efectivo, solo con el lector y el teclado', async ({ page }) => {
  const errores: string[] = [];
  page.on('pageerror', (e) => errores.push(e.message));
  await entrar(page, 'camila', 'demo-cajera-123');

  const leche = await producto(page, 'Leche entera');
  const cerveza = await producto(page, 'Cerveza');

  await test.step('escanea leche, tres cervezas y pan por kilo', async () => {
    await escanear(page, leche.codigo);
    await escanear(page, `3*${cerveza.codigo}`);
    await expect(page.getByRole('dialog', { name: 'Venta de alcohol' })).toBeVisible();
    // Recién abierta no reclama nada: no confunde el Enter que la abrió con otro escaneo.
    await expect(page.getByRole('alert')).toBeEmpty();
    // Otro escaneo no puede confirmar la edad por accidente; F10 sí.
    await escanear(page, leche.codigo);
    await expect(page.getByRole('alert')).toContainText('vuelve a escanearlo');
    await page.keyboard.press('F10');
    await expect(page.getByRole('dialog')).toBeHidden();
    await escanear(page, '0,455*PAN-KG');
    await expect(page.locator('.tkt tbody tr')).toHaveCount(3);
  });

  // 1.190 + 3 × 1.290 + 0,455 kg × 2.390 (1.087) = 6.147; en efectivo, 6.150.
  await test.step('cobra con un billete de $10.000', async () => {
    await page.keyboard.press('F2');
    const cobrar = page.getByRole('dialog', { name: 'Cobrar' });
    await expect(cobrar).toContainText('$6.150');
    await page.keyboard.type('10000');
    await expect(cobrar).toContainText('Vuelto$3.850');
    await page.keyboard.press('Enter');
  });

  let folio = '';
  await test.step('muestra la boleta y deja la caja lista para la siguiente venta', async () => {
    const boleta = page.getByRole('dialog', { name: 'Venta registrada' });
    await expect(boleta).toContainText('Redondeo efectivo$3');
    await expect(boleta).toContainText('NO VÁLIDO COMO BOLETA ELECTRÓNICA');
    folio = /Boleta n\.º (\d+)/.exec(await boleta.innerText())![1]!;
    await page.keyboard.press('Enter');
    await expect(boleta).toBeHidden();
    await expect(page.getByText('Lista para vender')).toBeVisible();
    await expect(page.getByLabel('Código de barras')).toBeFocused();
  });

  await test.step('el stock bajó en la base', async () => {
    expect((await producto(page, 'Leche entera')).stock).toBe(leche.stock - 1);
    expect((await producto(page, 'Cerveza')).stock).toBe(cerveza.stock - 3);
  });

  await test.step('el administrador ve la boleta y la anula: el stock vuelve', async () => {
    await page.getByRole('button', { name: 'Cerrar sesión' }).click();
    await entrar(page, 'jorge', 'demo-admin-123');
    await page.getByRole('link', { name: 'Reportes' }).click();
    const fila = page.getByRole('row').filter({ has: page.getByRole('cell', { name: folio, exact: true }) });
    await expect(fila).toContainText('$6.150');
    await fila.getByRole('button', { name: 'Anular' }).click();
    await page.getByLabel('Motivo').fill('Prueba de punta a punta');
    await page.getByRole('button', { name: 'Anular boleta' }).click();
    await expect(fila).toContainText('Anulada');
    expect((await producto(page, 'Leche entera')).stock).toBe(leche.stock);
  });

  expect(errores).toEqual([]);
});

test('una venta con débito cobra el monto exacto y guarda la autorización', async ({ page }) => {
  await entrar(page, 'camila', 'demo-cajera-123');
  await escanear(page, (await producto(page, 'Yogur')).codigo);
  await escanear(page, '0,455*PAN-KG');
  await page.keyboard.press('F2');
  await page.keyboard.press('F6');
  await expect(page.getByRole('dialog', { name: 'Cobrar' })).toContainText('$1.477');
  await page.getByRole('button', { name: 'Confirmar pago' }).click();
  await expect(page.getByRole('dialog', { name: 'Venta registrada' })).toContainText(/Autorización \d{6}/);
});
