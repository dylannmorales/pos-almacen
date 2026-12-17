/** Carga el almacén de ejemplo en la base de .env (PostgreSQL). Se niega a correr en producción. */
import '../src/entorno.js';
import { leerConfig } from '../src/config.js';
import { crearPool } from '../src/db/pool.js';
import { cargarDatosDemo, USUARIOS_DEMO } from '../src/demo/datos.js';

const config = leerConfig();
if (config.NODE_ENV === 'production') {
  console.error('No se cargan datos de ejemplo en producción');
  process.exit(1);
}
const pool = crearPool(config.DATABASE_URL);
await cargarDatosDemo(pool, config.CAJA_ID);
await pool.end();
console.log(`Datos de ejemplo cargados. Usuarios: ${USUARIOS_DEMO}`);
