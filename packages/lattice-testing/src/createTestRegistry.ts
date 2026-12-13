import {
  InMemoryConnectionStorage,
  InMemoryLockHandler,
  InMemoryScheduleStateHandler,
  LatticeRegistry,
  NoopScheduleDriver,
  AesGcmCredentialEncryption,
  type LatticeService,
  type ScopeContext,
} from '@the-lattice-way/core';
import { LlmRouter, type LlmAdapter, type LlmMiddleware } from '@the-lattice-way/llm';
import {
  InMemorySubscriptionStorage,
  SubscriptionBus,
  type SubscriptionDataSource,
  type SubscriptionEvaluator,
} from '@the-lattice-way/subscriptions';
import { StubLlmAdapter } from './StubLlmAdapter.js';

export interface TestRegistryConfig {
  /** Capability services to register immediately. */
  capabilities?: LatticeService[];
  /** Scope instances to register. */
  scopes?: Array<{ scope: ScopeContext; parent?: ScopeContext }>;
  /** Seed LLM adapter + middleware. Defaults to a StubLlmAdapter. */
  llm?: {
    adapter?: LlmAdapter;
    middleware?: LlmMiddleware[];
  };
  /** If true, configure SubscriptionBus with in-memory storage. */
  withSubscriptions?: boolean;
  /** Sources and evaluators to register with the SubscriptionBus. */
  subscriptionSources?: SubscriptionDataSource[];
  subscriptionEvaluators?: SubscriptionEvaluator[];
  /** If true, configure schedules with a Noop driver. */
  withSchedules?: boolean;
}

export interface TestRegistryHarness {
  registry: LatticeRegistry;
  llmAdapter: StubLlmAdapter | LlmAdapter;
  llm: LlmRouter;
  subscriptions?: SubscriptionBus;
}

/**
 * Spin up a fully-functional LatticeRegistry with in-memory defaults for
 * capability-level unit tests.
 */
export async function createTestRegistry(
  config: TestRegistryConfig = {}
): Promise<TestRegistryHarness> {
  const stubAdapter = config.llm?.adapter ?? new StubLlmAdapter();
  const router = new LlmRouter({
    adapters: { [stubAdapter.id]: stubAdapter },
    routing: { default: stubAdapter.id },
    middleware: config.llm?.middleware,
  });

  // Encryption key is deterministic for tests.
  const key = Buffer.alloc(32, 0);

  let bus: SubscriptionBus | undefined;
  if (config.withSubscriptions) {
    bus = new SubscriptionBus({
      storage: new InMemorySubscriptionStorage(),
      sources: config.subscriptionSources ?? [],
      evaluators: config.subscriptionEvaluators ?? [],
      pollIntervalSec: 3600, // never auto-poll in tests
    });
  }

  const registry = new LatticeRegistry({
    locks: { handler: new InMemoryLockHandler() },
    llm: router,
    connections: {
      storage: new InMemoryConnectionStorage(),
      encryption: new AesGcmCredentialEncryption({ key }),
    },
    schedules: config.withSchedules
      ? {
          driver: new NoopScheduleDriver(),
          stateHandler: new InMemoryScheduleStateHandler(),
        }
      : undefined,
    subscriptions: bus,
  });

  // Register scopes.
  if (config.scopes) {
    for (const { scope, parent } of config.scopes) {
      // ScopeManager is not directly accessible; register via side effects if a scope type is unknown
      // (apps should have registered scope types before calling this helper).
      try {
        (registry as unknown as {
          scopeManager: { registerScopeInstance(scope: ScopeContext, parent?: ScopeContext): void };
        }).scopeManager.registerScopeInstance(scope, parent);
      } catch {
        /* ignore — scope type not registered */
      }
    }
  }

  // Register capabilities.
  if (config.capabilities) {
    for (const cap of config.capabilities) {
      registry.register(cap);
    }
  }

  return { registry, llmAdapter: stubAdapter, llm: router, subscriptions: bus };
}
