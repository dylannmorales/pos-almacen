/**
 * Crea el primer administrador. Pide la contraseña por consola sin mostrarla
 * y sin dejarla en el historial de comandos.
 *   npm run crear-admin -- <usuario> "<Nombre Apellido>"
 */
import '../src/entorno.js';
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { hashearContrasena, validarContrasena } from '../src/auth/contrasenas.js';
import { registrar } from '../src/bitacora.js';
import { leerConfig } from '../src/config.js';
import { migrar } from '../src/db/migrar.js';
import { crearPool } from '../src/db/pool.js';

const [usuario, nombre] = process.argv.slice(2);
if (!usuario || !nombre) {
  console.error('Uso: npm run crear-admin -- <usuario> "<Nombre Apellido>"');
  process.exit(1);
}

function preguntarOculto(pregunta: string): Promise<string> {
  let silenciar = false;
  const salida = new Writable({
    write(chunk: Buffer, _enc, cb) {
      if (!silenciar) process.stdout.write(chunk);
      cb();
    },
  });
  const rl = createInterface({ input: process.stdin, output: salida, terminal: true });
  return new Promise((resolve) => {
    rl.question(pregunta, (r) => {
      rl.close();
      process.stdout.write('\n');
      resolve(r);
    });
    silenciar = true;
  });
}

const clave = await preguntarOculto('Contraseña: ');
const error = validarContrasena(clave);
if (error) {
  console.error(error);
  process.exit(1);
}
if ((await preguntarOculto('Repite la contraseña: ')) !== clave) {
  console.error('Las contraseñas no coinciden');
  process.exit(1);
}

const config = leerConfig();
const pool = crearPool(config.DATABASE_URL);
await migrar(pool);
const { rows } = await pool.query<{ id: number }>(
  "INSERT INTO usuarios (usuario, nombre, rol, password_hash) VALUES ($1, $2, 'admin', $3) RETURNING id",
  [usuario.toLowerCase(), nombre, await hashearContrasena(clave)],
);
await registrar(pool, {
  usuarioId: null,
  caja: config.CAJA_ID,
  accion: 'admin_creado_por_consola',
  entidad: 'usuario',
  entidadId: rows[0]!.id,
});
console.log(`Administrador ${usuario} creado`);
await pool.end();
