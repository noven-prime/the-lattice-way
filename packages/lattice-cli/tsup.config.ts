import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  dts: true,
  splitting: false,
  sourcemap: true,
  banner: {
    js: '#!/usr/bin/env node',
  },
  external: ['@the-lattice-way/core'],
  outExtension() {
    return {
      js: '.js',
    };
  },
});
