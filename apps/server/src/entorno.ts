/** Carga el archivo .env de la raíz del repositorio, se ejecute desde donde se ejecute. */
import { config } from 'dotenv';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
config({ path: path.join(RAIZ, '.env'), quiet: true });

/** La pantalla web compilada, si existe. */
export function carpetaWeb(configurada?: string): string | undefined {
  if (configurada) return path.resolve(RAIZ, configurada);
  const porDefecto = path.join(RAIZ, 'apps/web/dist');
  return existsSync(path.join(porDefecto, 'index.html')) ? porDefecto : undefined;
}
