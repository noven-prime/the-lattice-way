#!/usr/bin/env node

/**
 * Lattice MCP Server CLI Entrypoint
 *
 * Starts a Lattice MCP server with stdio transport.
 * Designed for use with Claude Desktop, Claude Code, and other MCP hosts.
 *
 * Usage:
 *   npx @the-lattice-way/service-mcp-adapter --config ./lattice.config.ts
 *
 * Claude Desktop config (claude_desktop_config.json):
 *   {
 *     "mcpServers": {
 *       "my-app": {
 *         "command": "npx",
 *         "args": ["@the-lattice-way/service-mcp-adapter", "--config", "./lattice.config.ts"]
 *       }
 *     }
 *   }
 */

import { resolve } from 'node:path';
import { parseArgs } from 'node:util';

async function main() {
  const { values } = parseArgs({
    options: {
      config: { type: 'string', short: 'c', default: './lattice.config.ts' },
      scope: { type: 'string', default: 'admin' },
      prefix: { type: 'string', default: 'lattice' },
    },
  });

  const configPath = resolve(values.config!);

  // Dynamic import of the config file
  let configModule: { default: unknown };
  try {
    configModule = await import(configPath);
  } catch (error) {
    console.error(`Failed to load config from ${configPath}:`, error);
    process.exit(1);
  }

  // Import lattice-core dynamically to avoid bundling issues
  const { LatticeRuntime, createServiceRegistry, createServiceExecutor, allServiceActions } =
    await import('@the-lattice-way/core');

  const latticeConfig = configModule.default as Parameters<typeof LatticeRuntime>[0]['config'];

  // Initialize runtime
  const runtime = new LatticeRuntime({ config: latticeConfig });
  await runtime.initialize();

  // Create service registry and executor
  const registry = createServiceRegistry({ runtime });
  for (const action of allServiceActions) {
    registry.registerAction(action);
  }

  const executor = createServiceExecutor({ registry });

  // Import and start MCP server
  const { startLatticeMcpServer } = await import('../src/index.js');

  await startLatticeMcpServer({
    registry,
    executor,
    runtime,
    prefix: values.prefix,
    getUserContext: async () => ({
      userId: process.env.LATTICE_MCP_USER ?? 'mcp-user',
      scope: values.scope!,
      attributes: { isAiAgent: true, transport: 'mcp-stdio' },
    }),
  });

  console.error(`Lattice MCP server started (stdio)`);
}

main().catch((err) => {
  console.error('Failed to start Lattice MCP server:', err);
  process.exit(1);
});
