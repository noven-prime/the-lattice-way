import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['cjs', 'esm'],
  dts: true,
  splitting: false,
  sourcemap: true,
  external: [
    '@the-lattice-way/core',
    '@the-lattice-way/service-cli-adapter',
    '@the-lattice-way/service-ai-adapter',
    '@the-lattice-way/service-mcp-adapter',
    '@the-lattice-way/service-hono-adapter',
    '@modelcontextprotocol/sdk',
    'hono',
    'zod',
  ],
  outExtension({ format }) {
    return {
      js: format === 'cjs' ? '.cjs' : '.js',
    };
  },
});
