/**
 * MCP Prompts Handler (Stub)
 *
 * Exposes action hints and examples as MCP prompts.
 * This is a minimal stub for MVP — full prompt generation
 * from action AI config can be added later.
 */

import type { Server } from '@modelcontextprotocol/sdk/server/index.js';
import {
  ListPromptsRequestSchema,
  GetPromptRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import type { LatticeRuntime } from '@the-lattice-way/core';

/**
 * Register MCP prompt handlers on the server.
 */
export function registerPromptHandlers(
  server: Server,
  _runtime: LatticeRuntime,
): void {
  // ─── prompts/list ───────────────────────────────────────────
  server.setRequestHandler(ListPromptsRequestSchema, async () => {
    return { prompts: [] };
  });

  // ─── prompts/get ────────────────────────────────────────────
  server.setRequestHandler(GetPromptRequestSchema, async (request) => {
    const { name } = request.params;
    throw new Error(`Prompt not found: ${name}`);
  });
}
