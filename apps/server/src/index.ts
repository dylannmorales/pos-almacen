import 'dotenv/config';
import { crearApp } from './app.js';
import { leerConfig } from './config.js';
import { migrar } from './db/migrar.js';
import { crearPool } from './db/pool.js';

const config = leerConfig();
const pool = crearPool(config.DATABASE_URL);
await migrar(pool);
const app = await crearApp(config, pool);

// Solo escucha en la red local del almacén; no se expone a internet.
await app.listen({ port: config.PORT, host: '0.0.0.0' });

for (const senal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(senal, async () => {
    await app.close();
    await pool.end();
    process.exit(0);
  });
}
