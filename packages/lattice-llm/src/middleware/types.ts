import type { LlmAdapter } from '../adapter-base.js';
import type { LlmChatOptions, LlmChatResult } from '../types.js';

export interface LlmMiddlewareContext {
  options: LlmChatOptions;
  adapter: LlmAdapter;
  /**
   * Registry reference if the router was constructed from a registry. Otherwise
   * null. Middleware that wants to emit events or read settings should guard
   * on nullability.
   */
  registry: unknown | null;
}

export type LlmMiddlewareNext = (
  options: LlmChatOptions
) => Promise<LlmChatResult>;

export interface LlmMiddleware {
  readonly id: string;
  /** Lower `order` runs earlier on request (and later on response). Default: 100. */
  readonly order?: number;
  apply(
    ctx: LlmMiddlewareContext,
    next: LlmMiddlewareNext
  ): Promise<LlmChatResult>;
}
