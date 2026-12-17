import '../src/entorno.js';
import { leerConfig } from '../src/config.js';
import { migrar } from '../src/db/migrar.js';
import { crearPool } from '../src/db/pool.js';

const pool = crearPool(leerConfig().DATABASE_URL);
const aplicadas = await migrar(pool);
console.log(aplicadas.length ? `Migraciones aplicadas: ${aplicadas.join(', ')}` : 'La base de datos ya está al día');
await pool.end();
