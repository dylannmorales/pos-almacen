import { defineConfig } from 'vitest/config';

// Corre las pruebas de los tres paquetes juntas para medir una sola cobertura.
export default defineConfig({
  test: {
    projects: ['packages/core', 'apps/server', 'apps/web'],
    coverage: {
      provider: 'v8',
      include: ['packages/*/src/**', 'apps/*/src/**'],
      // Puntos de entrada (los cubre la prueba E2E, que abre la demo real) y archivos sin lógica.
      exclude: ['**/*.sql', '**/*.css', '**/index.ts', '**/main.tsx', '**/demo.ts', '**/entorno.ts'],
      reporter: ['text', 'html', 'json-summary'],
      // Un poco bajo lo actual: el CI falla si un cambio trae código sin probar.
      thresholds: { statements: 88, branches: 80, functions: 83, lines: 90 },
    },
  },
});
