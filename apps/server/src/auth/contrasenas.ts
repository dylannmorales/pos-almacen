import { hash, verify } from '@node-rs/argon2';

// Parámetros de Argon2id recomendados por OWASP (19 MiB, 2 pasadas).
const opciones = { memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

export const LARGO_MINIMO = 10;

export function validarContrasena(clave: string): string | null {
  if (clave.length < LARGO_MINIMO) return `La contraseña debe tener al menos ${LARGO_MINIMO} caracteres`;
  if (clave.length > 128) return 'La contraseña es demasiado larga';
  return null;
}

export const hashearContrasena = (clave: string): Promise<string> => hash(clave, opciones);

export async function verificarContrasena(hashGuardado: string, clave: string): Promise<boolean> {
  try {
    return await verify(hashGuardado, clave);
  } catch {
    return false;
  }
}

// Hash de una clave que nadie conoce: se verifica cuando el usuario no existe,
// para que la respuesta tarde lo mismo y no revele qué usuarios existen.
let hashFicticio: Promise<string> | undefined;
export const obtenerHashFicticio = (): Promise<string> =>
  (hashFicticio ??= hash('clave-ficticia-que-nadie-usa', opciones));
