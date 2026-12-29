import { afterAll, beforeAll, expect, it } from 'vitest';
import { cargarDatosDemo } from '../src/demo/datos.js';
import { prepararEntorno, type Entorno } from './ayuda.js';

let e: Entorno;
beforeAll(async () => {
  e = await prepararEntorno();
  await cargarDatosDemo(e.pool, 'caja-prueba');
});
afterAll(async () => e.cerrar());

const numero = async (sql: string) => Number(Object.values((await e.pool.query<Record<string, unknown>>(sql)).rows[0]!)[0]);

it('los datos de ejemplo cuadran: cada venta suma sus líneas y cada cierre suma sus ventas', async () => {
  expect(await numero("SELECT count(*) FROM ventas WHERE estado = 'emitida'")).toBe(135);
  expect(
    await numero('SELECT count(*) FROM ventas v WHERE total <> (SELECT sum(subtotal) FROM venta_lineas l WHERE l.venta_id = v.id)'),
  ).toBe(0);
  expect(await numero('SELECT count(*) FROM ventas WHERE neto + iva <> total OR total + ajuste_redondeo <> a_cobrar')).toBe(0);
  expect(
    await numero(`SELECT count(*) FROM turnos_caja t WHERE cerrado_en IS NOT NULL
                     AND total_vendido <> (SELECT sum(a_cobrar) FROM ventas v WHERE v.turno_id = t.id)`),
  ).toBe(0);
});

it('entran los usuarios que anuncia la demo, y el desactivado no', async () => {
  const entrar = (usuario: string, password: string) =>
    e.app.inject({ method: 'POST', url: '/api/auth/login', payload: { usuario, password } });
  expect((await entrar('jorge', 'demo-admin-123')).statusCode).toBe(200);
  expect((await entrar('camila', 'demo-cajera-123')).statusCode).toBe(200);
  expect((await entrar('paula', 'demo-cajera-123')).statusCode).toBe(401);
});
