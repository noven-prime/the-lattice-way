import type { LlmAdapter } from './adapter-base.js';
import type { LlmMiddleware } from './middleware/types.js';
import type {
  LlmAdapterCapabilities,
  LlmChatOptions,
  LlmChatResult,
  LlmStreamEvent,
  LlmStreamingClient,
  CapabilityTier,
} from './types.js';

export interface LlmRouterConfig {
  adapters: Record<string, LlmAdapter>;
  routing: {
    default: string;
    byTier?: Partial<Record<CapabilityTier, string>>;
  };
  middleware?: LlmMiddleware[];
  /** Registry passed into middleware contexts. */
  registry?: unknown;
}

export class LlmRouter implements LlmStreamingClient {
  private readonly adapters: Record<string, LlmAdapter>;
  private readonly routing: LlmRouterConfig['routing'];
  private readonly middleware: LlmMiddleware[];
  private readonly registry: unknown;

  constructor(config: LlmRouterConfig) {
    this.adapters = config.adapters;
    this.routing = config.routing;
    this.middleware = [...(config.middleware ?? [])].sort(
      (a, b) => (a.order ?? 100) - (b.order ?? 100)
    );
    this.registry = config.registry ?? null;
    if (!this.adapters[this.routing.default]) {
      throw new Error(
        `LlmRouter default adapter "${this.routing.default}" is not registered`
      );
    }
  }

  use(middleware: LlmMiddleware): void {
    this.middleware.push(middleware);
    this.middleware.sort((a, b) => (a.order ?? 100) - (b.order ?? 100));
  }

  getAdapter(id: string): LlmAdapter | null {
    return this.adapters[id] ?? null;
  }

  listAdapters(): Array<{
    id: string;
    displayName: string;
    capabilities: LlmAdapterCapabilities;
  }> {
    return Object.values(this.adapters).map((a) => ({
      id: a.id,
      displayName: a.displayName,
      capabilities: a.capabilities,
    }));
  }

  async chat(options: LlmChatOptions): Promise<LlmChatResult> {
    const adapter = this.resolveAdapter(options);
    const ctx = { adapter, registry: this.registry, options };

    // Build middleware chain tail-first.
    let next: (opts: LlmChatOptions) => Promise<LlmChatResult> = async (opts) => {
      const started = Date.now();
      const result = await adapter.chat(opts);
      return {
        ...result,
        latencyMs: result.latencyMs || Date.now() - started,
      };
    };

    for (let i = this.middleware.length - 1; i >= 0; i--) {
      const mw = this.middleware[i];
      const downstream = next;
      next = (opts) =>
        mw.apply({ ...ctx, options: opts }, downstream);
    }

    return next(options);
  }

  /**
   * `chat`, streamed, straight to the adapter the options resolve to.
   *
   * Middleware does not run on a stream: it is shaped around one request
   * and one result (retry would replay words already spoken; a cache hit
   * has nothing to stream). A call that needs retry, caching, budgets, the
   * tier gate or the audit log goes through `chat`.
   */
  chatStream(options: LlmChatOptions): AsyncIterable<LlmStreamEvent> {
    return this.resolveAdapter(options).chatStream(options);
  }

  private resolveAdapter(options: LlmChatOptions): LlmAdapter {
    if (options.adapter) {
      const a = this.adapters[options.adapter];
      if (!a) {
        throw new Error(`LlmRouter: adapter "${options.adapter}" is not registered`);
      }
      return a;
    }
    if (options.tier && this.routing.byTier?.[options.tier]) {
      const id = this.routing.byTier[options.tier]!;
      const a = this.adapters[id];
      if (!a) {
        throw new Error(
          `LlmRouter: tier "${options.tier}" routed to adapter "${id}" which is not registered`
        );
      }
      return a;
    }
    return this.adapters[this.routing.default];
  }
}
