/**
 * Pre-action gates for the Lattice framework.
 *
 * A Gate evaluates before an action's execute function. If any registered gate
 * throws a GateError, the action is rejected before execution.
 *
 * Adapters (Hono, MCP, CLI, AI tools) are responsible for invoking `registry.gates.runGates`
 * after access/ai checks and before calling `action.execute`. Application code
 * doesn't need to invoke gates directly.
 */

import type { ExecutionContext } from '../types/context.js';

export interface GateContext {
  capabilityId: string;
  actionId: string;
  params: unknown;
  executionContext: ExecutionContext;
  /**
   * Registry reference — typed as unknown to avoid a cyclic type dependency.
   * Concrete gates that need registry access cast to their expected interface.
   */
  registry: unknown;
}

export class GateError extends Error {
  constructor(
    message: string,
    public readonly gateId: string,
    public readonly code: string,
    public readonly detail?: unknown
  ) {
    super(message);
    this.name = 'GateError';
  }
}

export interface Gate {
  readonly id: string;
  /**
   * Evaluate the gate. Resolve successfully to pass, throw `GateError` to reject.
   * Throwing any other error type is treated as an internal gate failure.
   */
  evaluate(ctx: GateContext): Promise<void>;
}
