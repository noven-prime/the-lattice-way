/**
 * Handler Resolver
 *
 * Maps string handler references from definitions to bound service methods.
 * This pattern keeps definitions serializable while providing type safety.
 */

import type { LatticeCapabilityDefinition, ToolDefinition } from '../types/index.js';

/**
 * A function that can be invoked as a handler
 */
export type HandlerFunction<TParams = unknown, TResult = unknown> = (
  params: TParams,
  ...args: unknown[]
) => Promise<TResult> | TResult;

/**
 * Handler map type for a capability definition
 *
 * Maps all handler string references to their implementations.
 */
export type HandlerMap<TDefinition extends LatticeCapabilityDefinition> = {
  [K in ExtractHandlerNames<TDefinition>]: HandlerFunction;
};

/**
 * Extract all handler names from a capability definition
 */
type ExtractHandlerNames<TDefinition extends LatticeCapabilityDefinition> =
  | ExtractCapabilityToolHandlers<TDefinition>
  | ExtractFeatureToolHandlers<TDefinition>
  | ExtractRequestHandlers<TDefinition>;

/**
 * Extract handler names from capability-level tools
 */
type ExtractCapabilityToolHandlers<TDefinition extends LatticeCapabilityDefinition> =
  TDefinition['ai'] extends { tools: Array<infer Tool> }
    ? Tool extends { handler: infer H }
      ? H extends string
        ? H
        : never
      : never
    : never;

/**
 * Extract handler names from feature-level tools
 */
type ExtractFeatureToolHandlers<TDefinition extends LatticeCapabilityDefinition> =
  TDefinition['features'][number] extends { ai: { tools: Array<infer Tool> } }
    ? Tool extends { handler: infer H }
      ? H extends string
        ? H
        : never
      : never
    : never;

/**
 * Extract handler names from request events
 */
type ExtractRequestHandlers<TDefinition extends LatticeCapabilityDefinition> =
  TDefinition['events'] extends { requests: Array<infer Request> }
    ? Request extends { id: infer Id }
      ? Id extends string
        ? Id
        : never
      : never
    : never;

/**
 * Handler resolver class
 *
 * Resolves string handler references to actual functions using a handler map.
 */
export class HandlerResolver<TDefinition extends LatticeCapabilityDefinition> {
  private readonly handlers: Map<string, HandlerFunction>;

  constructor(handlerMap: HandlerMap<TDefinition>) {
    this.handlers = new Map(Object.entries(handlerMap));
  }

  /**
   * Resolve a handler by name
   */
  resolve(handlerName: string): HandlerFunction | undefined {
    return this.handlers.get(handlerName);
  }

  /**
   * Resolve a handler, throwing if not found
   */
  resolveOrThrow(handlerName: string): HandlerFunction {
    const handler = this.handlers.get(handlerName);
    if (!handler) {
      throw new Error(`Handler not found: ${handlerName}`);
    }
    return handler;
  }

  /**
   * Check if a handler exists
   */
  has(handlerName: string): boolean {
    return this.handlers.has(handlerName);
  }

  /**
   * Get all handler names
   */
  getHandlerNames(): string[] {
    return Array.from(this.handlers.keys());
  }

  /**
   * Resolve all tool handlers from a definition
   */
  resolveToolHandlers(definition: TDefinition): Map<string, HandlerFunction> {
    const resolved = new Map<string, HandlerFunction>();

    // Capability-level tools
    if (definition.ai?.tools) {
      for (const tool of definition.ai.tools) {
        const handler = this.resolve(tool.handler);
        if (handler) {
          resolved.set(`${definition.id}:${tool.id}`, handler);
        }
      }
    }

    // Feature-level tools
    for (const feature of definition.features) {
      if (feature.ai?.tools) {
        for (const tool of feature.ai.tools) {
          const handler = this.resolve(tool.handler);
          if (handler) {
            resolved.set(`${definition.id}:${feature.id}:${tool.id}`, handler);
          }
        }
      }
    }

    return resolved;
  }

  /**
   * Resolve all request handlers from a definition
   */
  resolveRequestHandlers(definition: TDefinition): Map<string, HandlerFunction> {
    const resolved = new Map<string, HandlerFunction>();

    if (definition.events?.requests) {
      for (const request of definition.events.requests) {
        const handler = this.resolve(request.id);
        if (handler) {
          resolved.set(`${definition.id}:${request.id}`, handler);
        }
      }
    }

    return resolved;
  }
}

/**
 * Collect all tool definitions from a capability
 */
export function collectTools(definition: LatticeCapabilityDefinition): Array<{
  tool: ToolDefinition;
  featureId: string | null;
}> {
  const tools: Array<{ tool: ToolDefinition; featureId: string | null }> = [];

  // Capability-level tools
  if (definition.ai?.tools) {
    for (const tool of definition.ai.tools) {
      tools.push({ tool, featureId: null });
    }
  }

  // Feature-level tools
  for (const feature of definition.features) {
    if (feature.ai?.tools) {
      for (const tool of feature.ai.tools) {
        tools.push({ tool, featureId: feature.id });
      }
    }
  }

  return tools;
}
