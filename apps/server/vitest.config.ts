import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    // En pruebas se usa el código fuente de @pos/core, sin compilar.
    alias: { '@pos/core': fileURLToPath(new URL('../../packages/core/src/index.ts', import.meta.url)) },
  },
  test: {
    // Las pruebas comparten una base de datos: se corren en serie.
    fileParallelism: false,
    hookTimeout: 30000,
  },
});
