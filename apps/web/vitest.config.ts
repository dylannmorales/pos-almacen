import { mergeConfig } from 'vite';
import { defineConfig } from 'vitest/config';
import vite from './vite.config.ts';

export default mergeConfig(
  vite,
  defineConfig({
    test: { name: 'web', environment: 'jsdom', setupFiles: ['./test/preparar.ts'] },
  }),
);
