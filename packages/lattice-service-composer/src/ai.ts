/**
 * AI tool suite — compose many Lattice apps into one AI tool surface.
 *
 * Each app's actions become tools named `<namespace>_<action>` (e.g.
 * `books_config_get`), so an LLM sees one flat, collision-free tool list across
 * every mounted app. Built directly on the single-app `createLatticeTools`: one
 * `LatticeTools` per app (with `prefix = namespace`), then merged. Each app's
 * `execute` keeps its own executor/runtime closure, so tool calls route to the
 * owning backend. The AI adapter is untouched.
 */

import {
  createLatticeTools,
  type AIToolDefinition,
  type LatticeTools,
  type ToolExecutionResult,
} from '@the-lattice-way/service-ai-adapter';
import { assertValidNamespaces, type LatticeMountedApp } from './types.js';

export interface CreateToolSuiteConfig {
  /** The applications to mount, each under its own namespace. */
  apps: LatticeMountedApp[];
}

/**
 * Compose a single {@link LatticeTools} from multiple mounted apps.
 *
 * Same shape the single-app adapter returns — `definitions`, `getTool`,
 * `execute`, `toApiFormat` all span every app, keyed by the `<namespace>_`
 * tool-name prefix.
 */
export function createLatticeToolSuite(config: CreateToolSuiteConfig): LatticeTools {
  const { apps } = config;

  assertValidNamespaces(apps);

  const definitions: AIToolDefinition[] = [];
  /** tool name -> the owning app's LatticeTools, for execute/getTool dispatch. */
  const owners = new Map<string, LatticeTools>();

  for (const app of apps) {
    const tools = createLatticeTools({
      registry: app.registry,
      executor: app.executor,
      runtime: app.runtime,
      prefix: app.namespace,
      filter: app.filter,
      getUserContext: app.getUserContext,
    });

    for (const definition of tools.definitions) {
      definitions.push(definition);
      owners.set(definition.name, tools);
    }
  }

  return {
    definitions,

    getTool(name: string): AIToolDefinition | undefined {
      return owners.get(name)?.getTool(name);
    },

    async execute(name: string, input: Record<string, unknown>): Promise<ToolExecutionResult> {
      const owner = owners.get(name);
      if (!owner) return { success: false, error: `Unknown tool: ${name}` };
      return owner.execute(name, input);
    },

    toApiFormat(format: 'openai' | 'anthropic' | 'generic'): unknown[] {
      switch (format) {
        case 'openai':
          return definitions.map((def) => ({
            type: 'function',
            function: { name: def.name, description: def.description, parameters: def.inputSchema },
          }));
        case 'anthropic':
          return definitions.map((def) => ({
            name: def.name,
            description: def.description,
            input_schema: def.inputSchema,
          }));
        case 'generic':
        default:
          return definitions;
      }
    },
  };
}
