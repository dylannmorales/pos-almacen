/** Carga productos de ejemplo para desarrollo. Se niega a correr en producción. */
import 'dotenv/config';
import { leerConfig } from '../src/config.js';
import { migrar } from '../src/db/migrar.js';
import { crearPool } from '../src/db/pool.js';

const config = leerConfig();
if (config.NODE_ENV === 'production') {
  console.error('No se cargan datos de ejemplo en producción');
  process.exit(1);
}

// [código, nombre, categoría, precio, stock, mínimo, pesable, alcohol]
const productos: [string, string, string, number, number, number, boolean, boolean][] = [
  ['4006381333931', 'Lápiz pasta azul', 'Librería', 450, 40, 10, false, false],
  ['96385074', 'Chicle menta', 'Golosinas', 300, 120, 30, false, false],
  ['PAN-KG', 'Pan corriente (kg)', 'Panadería', 2390, 25.5, 5, true, false],
  ['QUESO-KG', 'Queso gauda (kg)', 'Fiambrería', 11990, 4.2, 1, true, false],
  ['CERV-LATA', 'Cerveza lager lata 470 cc', 'Bebidas alcohólicas', 1290, 48, 12, false, true],
];

const pool = crearPool(config.DATABASE_URL);
await migrar(pool);
for (const [codigo, nombre, categoria, precio, stock, minimo, pesable, alcohol] of productos) {
  await pool.query(
    `INSERT INTO productos (codigo, nombre, categoria, precio, stock, stock_minimo, pesable, es_alcohol)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT (codigo) DO NOTHING`,
    [codigo, nombre, categoria, precio, stock, minimo, pesable, alcohol],
  );
}
console.log(`${productos.length} productos de ejemplo cargados`);
await pool.end();
