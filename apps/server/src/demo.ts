/**
 * Demostración sin instalar PostgreSQL ni Docker: usa PostgreSQL integrado (PGlite),
 * guardado en la carpeta .demo-db de la raíz. Solo necesita Node.js.
 *   npm run demo              abre la demo (la primera vez carga el almacén de ejemplo)
 *   npm run demo -- --reiniciar  vuelve a cargar los datos de ejemplo desde cero
 */
import { RAIZ, carpetaWeb } from './entorno.js';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { crearApp } from './app.js';
import { leerConfig } from './config.js';
import { migrar } from './db/migrar.js';
import { crearPool } from './db/pool.js';
import { cargarDatosDemo, USUARIOS_DEMO } from './demo/datos.js';

// Las pruebas E2E usan otra carpeta para no tocar la demo de quien las corre.
const carpeta = path.resolve(RAIZ, process.env.DEMO_CARPETA ?? '.demo-db');
const nueva = !existsSync(carpeta) || process.argv.includes('--reiniciar');

const config = leerConfig({
  ...process.env,
  DATABASE_URL: `pglite://${carpeta}`,
  NODE_ENV: 'development',
  BOLETA_PROVEEDOR: 'simulado',
  PAGO_PROVEEDOR: 'simulado',
});
config.WEB_DIR = carpetaWeb(config.WEB_DIR);
if (!config.WEB_DIR) {
  console.error('Falta compilar la pantalla: usa "npm run demo" desde la carpeta del proyecto.');
  process.exit(1);
}

const pool = crearPool(config.DATABASE_URL);
if (nueva) {
  console.log('Cargando el almacén de ejemplo (tarda unos segundos)...');
  await cargarDatosDemo(pool, config.CAJA_ID);
} else {
  await migrar(pool);
}

const app = await crearApp(config, pool);
// Solo en este PC: la demostración no se abre a la red.
await app.listen({ port: config.PORT, host: '127.0.0.1' });
console.log(`
  Demo lista: abre http://localhost:${config.PORT} en el navegador
  Usuarios: ${USUARIOS_DEMO}
  Para salir: Ctrl + C
`);

for (const senal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(senal, () => {
    void app
      .close()
      .then(() => pool.end())
      .finally(() => process.exit(0));
  });
}
