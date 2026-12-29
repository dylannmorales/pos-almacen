import { defineConfig, devices } from '@playwright/test';

const PUERTO = 3199;

/**
 * Prueba de punta a punta: abre la demo real (servidor, PostgreSQL integrado y pantalla
 * compilada) con su propia base, y la usa desde un navegador.
 *
 * Con E2E_CANAL=msedge o E2E_CANAL=chrome usa el navegador ya instalado en el PC, sin
 * descargar otro. CHROME indica la ruta de un navegador, igual que en `npm run capturas`.
 */
export default defineConfig({
  testDir: 'e2e',
  // Las pruebas comparten la caja abierta: van una detrás de otra.
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: `http://localhost:${PUERTO}`,
    locale: 'es-CL',
    timezoneId: 'America/Santiago',
    trace: 'on-first-retry',
    channel: process.env.E2E_CANAL,
    launchOptions: { executablePath: process.env.CHROME },
  },
  webServer: {
    command: 'node apps/server/dist/demo.js --reiniciar',
    url: `http://localhost:${PUERTO}/api/salud`,
    env: { PORT: String(PUERTO), DEMO_CARPETA: '.demo-db-e2e' },
    timeout: 120_000,
  },
});
