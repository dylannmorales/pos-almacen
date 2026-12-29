import './entorno.js';
import { carpetaWeb } from './entorno.js';
import { crearApp } from './app.js';
import { leerConfig } from './config.js';
import { migrar } from './db/migrar.js';
import { crearPool } from './db/pool.js';

const config = leerConfig();
config.WEB_DIR = carpetaWeb(config.WEB_DIR);
const pool = crearPool(config.DATABASE_URL);
await migrar(pool);
const app = await crearApp(config, pool);

// Solo escucha en la red local del almacén; no se expone a internet.
await app.listen({ port: config.PORT, host: '0.0.0.0' });
if (config.WEB_DIR) app.log.info(`Pantalla de venta en http://localhost:${config.PORT}`);

for (const senal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(senal, () => {
    void app
      .close()
      .then(() => pool.end())
      .finally(() => process.exit(0));
  });
}
