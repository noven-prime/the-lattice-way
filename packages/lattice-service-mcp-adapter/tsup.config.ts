import { defineConfig } from 'tsup';

export default defineConfig([
  {
    entry: ['src/index.ts'],
    format: ['cjs', 'esm'],
    dts: true,
    splitting: false,
    sourcemap: true,
    external: ['@the-lattice-way/core', '@modelcontextprotocol/sdk', 'zod'],
    outExtension({ format }) {
      return {
        js: format === 'cjs' ? '.cjs' : '.js',
      };
    },
  },
  {
    entry: { 'lattice-mcp': 'bin/lattice-mcp.ts' },
    format: ['esm'],
    splitting: false,
    sourcemap: true,
    external: ['@the-lattice-way/core', '@modelcontextprotocol/sdk', 'zod'],
  },
]);
