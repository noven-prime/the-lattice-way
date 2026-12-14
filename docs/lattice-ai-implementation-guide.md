# Lattice AI Implementation Guide

> **Purpose:** This document is a comprehensive prompt for AI assistants to understand and implement the Lattice framework. Provide this document to any AI assistant that needs to work with Lattice.
>
> **Current version: v0.1.0.** All published packages are versioned together. See the [framework primitives](#framework-primitives) section below and [lattice-primitives.md](./lattice-primitives.md).

---

## What is Lattice?

Lattice is a **capability framework** that implements the **viewer/action pattern**. It provides:

1. **Actions** — Type-safe, access-controlled business operations
2. **Capabilities** — Grouped actions with related functionality
3. **Access Control** — Hierarchical scopes + attribute-based conditions
4. **AI Integration** — Actions automatically become AI tools
5. **Event System** — Inter-capability communication
6. **Framework primitives** — Locks, LLM router, Gates, Connections, Schedules, Subscriptions, Agent Dispatcher, Test Registry

**Key Package:** `@the-lattice-way/core`
**React Package:** `@the-lattice-way/react`
**Companion packages:** `@the-lattice-way/llm`, `@the-lattice-way/llm-anthropic`, `@the-lattice-way/llm-openai`, `@the-lattice-way/llm-bedrock`, `@the-lattice-way/subscriptions`, `@the-lattice-way/locks-redis`, `@the-lattice-way/testing`

---

## Architecture Diagrams

Reference these diagrams for visual understanding:

- `./diagrams/lattice-architecture.excalidraw` — Overall system architecture
- `./diagrams/lattice-action-flow.excalidraw` — How actions execute
- `./diagrams/lattice-capability-structure.excalidraw` — Capability anatomy
- `./diagrams/lattice-scope-hierarchy.excalidraw` — Access control system

---

## Core Types Reference

### ActionDefinition

```typescript
interface ActionDefinition<TParams, TResult> {
  id: string;                           // Unique identifier
  name: string;                         // Human-readable name
  description: string;                  // Description for humans and AI

  params?: ActionParamsSchema<TParams>; // JSON Schema for parameters
  result?: ActionResultSchema<TResult>; // JSON Schema for result

  access?: AccessRequirement;           // Access control requirements
  ai?: ActionAIConfig;                  // AI tool configuration

  execute: (params: TParams, context: ActionContext) => Promise<TResult>;
}
```

### ActionContext

```typescript
interface ActionContext {
  user: {
    id: string;
    scope: string;
    attributes: Record<string, unknown>;
  };
  state: unknown;                       // Read-only controller state
  isAiInvocation: boolean;              // True if called by AI
  isAgentInvocation?: boolean;          // True if called by autonomous agent
  surface?: string;                     // Current surface identifier
  experience?: string;                  // Current experience identifier
  emit: (event: string, payload: unknown) => void;
  data?: ActionDataHandler;             // Database operations
  getSetting?: <T>(key: string) => T | undefined;
}
```

### AccessRequirement

```typescript
interface AccessRequirement {
  scopes?: string[];                    // Required scopes (OR logic)
  permissions?: string[];               // Required permissions (OR logic), e.g. 'billing:invoices:write'
  conditions?: AccessCondition;         // ABAC conditions
  public?: boolean;                     // Skip all checks (open action)
}

type AccessCondition =
  | { and: AccessCondition[] }
  | { or: AccessCondition[] }
  | { not: AccessCondition }
  | { userAttr: string; eq?: unknown; in?: unknown[] }
  | { tenantAttr: string; eq?: unknown; in?: unknown[] }
  | { sessionAttr: string; eq?: unknown; in?: unknown[] }
  | { customAttr: string; eq?: unknown; in?: unknown[] };
```

> Condition leaves accept these operators (multiple on one leaf are AND-ed):
> `eq`, `ne`, `in`, `nin`, `contains`, `gt`, `gte`, `lt`, `lte`, `matches`.
> Operator values may use a `{{token}}` template resolved from the `resource`
> attribute bag (falling back to `custom`) — see the Owner Check pattern.

### Enforcement model

`ActionRegistry.execute()` evaluates an action's `access` before running it. A
requirement passes when **every present** check passes:

1. **`public: true`** short-circuits to allow (the supported escape hatch under default-deny).
2. **`scopes`** — coarse, hierarchical, OR within the list. Omit for no scope restriction.
3. **`permissions`** — fine-grained, OR within the list. The caller's resolved permissions
   are supplied via the access context. Format: `capability:action`, `capability:*`, or `*`,
   with an optional `:level` suffix (`none` < `read` < `write` < `full`). A granted permission
   with no level is treated as `full`; a required permission with no level matches any level.
4. **`conditions`** — ABAC (recursive `and`/`or`/`not`, or a flat array evaluated as AND).

**Permission resolution.** `LatticeRoleManager.resolveGrants(userId, scope)` returns
`{ allow, deny }` (deny always wins). Pass `allow` as `permissions` and `deny` as
`deniedPermissions` on the action's user context so role-resolved permissions are actually
enforced. (`resolvePermissions()` returns the allow list only and ignores `deny`.)

**Deny rules.** A `LatticeRole` may carry `deny: string[]`; a denied permission is refused even
under a `*` grant — enabling "grant everything except X" roles.

**Default-deny.** Construct the registry with `{ defaultDeny: true }` to fail closed: an action
with **no** `access` policy is rejected (`reason: 'no_access_policy'`) instead of allowed. Mark
intentionally open actions with `access: { public: true }`. Every decision emits an
`access_decision` registry event (`{ actionId, allowed, reason, userId }`) for audit logging.

### ActionAIConfig

```typescript
interface ActionAIConfig<TParams, TResult> {
  enabled?: boolean;                    // Available as AI tool (default: true)
  description?: string;                 // AI-specific description
  readOnly?: boolean;                   // Safe for autonomous use
  requiresConfirmation?: boolean;       // Needs user confirmation
  hints?: string[];                     // When to use this action
  examples?: Array<{
    params: TParams;
    result: TResult;
    description: string;
  }>;
}
```

### CapabilityManifest

```typescript
interface CapabilityManifest {
  id: string;
  name: string;
  description: string;
  actions: ActionDefinitions;           // Record<string, ActionDefinition>
  features?: FeatureDefinition[];       // Grouped sub-actions (each may include requires?: FeatureRequirements)
  events?: {
    emits?: EventDefinition[];
    listens?: EventSubscription[];
  };
  ai?: {
    enabled?: boolean;
    systemPrompt?: string;
  };
  docs?: CapabilityDocs;               // User-facing documentation
}

interface FeatureDefinition {
  id: string;
  name: string;
  description: string;
  access?: AccessRequirement;
  requires?: FeatureRequirements;       // Scopes, permissions, or plan gates
  actions?: ActionDefinitions;
  ai?: { enabled?: boolean };
}

interface FeatureRequirements {
  scopes?: string[];
  permissions?: string[];
  plan?: string[];
}

// isFeatureAvailable() returns FeatureAvailability
interface FeatureAvailability {
  available: boolean;
  reason?: string;                      // Human-readable explanation when unavailable
  missing?: string[];                   // Which requirements were not met
}
```

### CapabilityDocs

```typescript
interface CapabilityDocs {
  summary: string;                            // One-paragraph user-facing overview
  sections?: DocSection[];                    // Structured guide sections
  actionDocs?: Record<string, ActionDoc>;     // Per-action documentation keyed by action ID
  tips?: ContextualTip[];                     // Contextual hints
  relatedCapabilities?: string[];             // Cross-refs to related capability IDs
}

interface DocSection {
  id: string;                                 // Stable ID for deep linking
  title: string;                              // Section heading
  content: string;                            // Markdown body
  requires?: AccessRequirement;               // Access gating (scopes + conditions)
}

interface ActionDoc {
  help: string;                               // Extended user-facing explanation
  examples?: string[];                        // Natural language usage examples
  warnings?: string[];                        // Safety/risk warnings
}

interface ContextualTip {
  trigger: string;                            // Application-defined trigger key
  content: string;                            // Markdown content
}
```

### Documenting Capabilities

Use `defineDocs()` to author validated documentation alongside your manifest:

```typescript
import { defineDocs } from '@the-lattice-way/core';

const docs = defineDocs({
  summary: 'Place trades, scan for signals, and manage orders across your connected brokerages.',
  sections: [
    {
      id: 'getting-started',
      title: 'Getting Started',
      content: 'Trading works through **signals** and **orders**...',
    },
  ],
  actionDocs: {
    placeOrder: {
      help: 'Submit an order to your connected broker. The risk engine validates every order before submission.',
      examples: ['Place a market buy for 10 shares of AAPL'],
      warnings: ['Orders in live environments use real money.'],
    },
  },
  tips: [
    { trigger: 'first-order', content: 'Your first order! Make sure you\'re in a paper environment.' },
  ],
  relatedCapabilities: ['portfolio', 'strategies'],
});

// Attach to manifest
export const tradingManifest: CapabilityManifest = {
  id: 'trading',
  // ... other fields
  docs,
};
```

When `docs` are present, the AI system prompt is automatically enriched with:
- Per-tool `actionDocs.help` and `actionDocs.warnings`
- Capability-level `summary` and visible `sections`

Use `buildAiSystemPrompt()` from `@the-lattice-way/react` to generate the enriched prompt.

---

## Implementation Templates

### Template 1: Define Actions

```typescript
import { defineActions, type ActionContext } from '@the-lattice-way/core';

interface ListParams {
  limit?: number;
  offset?: number;
  filter?: string;
}

interface CreateParams {
  name: string;
  email: string;
}

interface Entity {
  id: string;
  name: string;
  email: string;
}

export const myActions = defineActions({
  // READ action (safe for AI)
  listEntities: {
    id: 'listEntities',
    name: 'List Entities',
    description: 'Retrieve a paginated list of entities',
    params: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: 'Maximum results to return', default: 20 },
        offset: { type: 'number', description: 'Number of results to skip', default: 0 },
        filter: { type: 'string', description: 'Filter by name' },
      },
    },
    result: {
      type: 'object',
      properties: {
        items: { type: 'array' },
        total: { type: 'number' },
      },
    },
    access: {
      scopes: ['tenant', 'user'],
    },
    ai: {
      enabled: true,
      readOnly: true,
      description: 'Lists all entities with optional filtering and pagination.',
    },
    execute: async (params: ListParams, context: ActionContext): Promise<{ items: Entity[]; total: number }> => {
      const { data } = context;
      const items = await data?.findMany<Entity>('Entity', {
        where: params.filter ? { name: { contains: params.filter } } : undefined,
        take: params.limit ?? 20,
        skip: params.offset ?? 0,
      }) ?? [];
      return { items, total: items.length };
    },
  },

  // WRITE action (requires confirmation)
  createEntity: {
    id: 'createEntity',
    name: 'Create Entity',
    description: 'Create a new entity',
    params: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Entity name' },
        email: { type: 'string', description: 'Contact email' },
      },
      required: ['name', 'email'],
    },
    result: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        name: { type: 'string' },
        email: { type: 'string' },
      },
    },
    access: {
      scopes: ['admin', 'tenant'],
    },
    ai: {
      enabled: true,
      requiresConfirmation: true,
      description: 'Creates a new entity. Always confirm details with user before creating.',
    },
    execute: async (params: CreateParams, context: ActionContext): Promise<Entity> => {
      const { data, emit } = context;
      const entity = await data?.create<Entity>('Entity', {
        data: { name: params.name, email: params.email },
      });
      if (entity) {
        emit('entity:created', { id: entity.id });
      }
      return entity as Entity;
    },
  },

  // DELETE action (dangerous, requires confirmation)
  deleteEntity: {
    id: 'deleteEntity',
    name: 'Delete Entity',
    description: 'Permanently delete an entity',
    params: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Entity ID to delete' },
      },
      required: ['id'],
    },
    result: { type: 'object', properties: { success: { type: 'boolean' } } },
    access: {
      scopes: ['admin'],
      conditions: {
        userAttr: 'canDelete',
        eq: true,
      },
    },
    ai: {
      enabled: true,
      requiresConfirmation: true,
      description: 'DESTRUCTIVE: Permanently deletes an entity. Cannot be undone.',
      hints: ['Always warn user this is permanent', 'Confirm entity ID before deleting'],
    },
    execute: async (params: { id: string }, context: ActionContext): Promise<{ success: boolean }> => {
      const { data, emit } = context;
      await data?.delete('Entity', { where: { id: params.id } });
      emit('entity:deleted', { id: params.id });
      return { success: true };
    },
  },
});
```

### Template 2: Capability Manifest

```typescript
import { defineActions } from '@the-lattice-way/core';
import type { CapabilityManifest } from '@the-lattice-way/core';
import { myActions } from './actions';

export const myCapabilityManifest: CapabilityManifest = {
  id: 'my-capability',
  name: 'My Capability',
  description: 'Manages entities and related operations',

  actions: myActions,

  features: [
    {
      id: 'advanced',
      name: 'Advanced Features',
      description: 'Advanced entity operations',
      access: { scopes: ['admin'] },
      requires: { scopes: ['admin'], permissions: ['bulk-operations'] },
      actions: defineActions({
        bulkDelete: {
          id: 'bulkDelete',
          name: 'Bulk Delete',
          description: 'Delete multiple entities at once',
          params: {
            type: 'object',
            properties: {
              ids: { type: 'array', items: { type: 'string' } },
            },
            required: ['ids'],
          },
          result: { type: 'object', properties: { count: { type: 'number' } } },
          access: { scopes: ['admin'] },
          ai: {
            enabled: true,
            requiresConfirmation: true,
            description: 'DESTRUCTIVE: Deletes multiple entities. Use with extreme caution.',
          },
          execute: async (params, context) => {
            // Implementation
            return { count: params.ids.length };
          },
        },
      }),
    },
  ],

  events: {
    emits: [
      { name: 'entity:created', description: 'Emitted when entity is created', visibility: 'public' },
      { name: 'entity:deleted', description: 'Emitted when entity is deleted', visibility: 'public' },
    ],
  },

  ai: {
    enabled: true,
    systemPrompt: 'You can manage entities including listing, creating, and deleting them.',
  },
};
```

### Template 3: Lattice Configuration

```typescript
import type { LatticeConfig } from '@the-lattice-way/core';

export const latticeConfig: LatticeConfig = {
  app: {
    id: 'my-app',
    name: 'My Application',
    version: '1.0.0',
  },

  scopes: {
    hierarchy: ['root', 'account', 'tenant', 'user'],
    default: 'user',
  },

  surfaces: {
    web: {
      name: 'Web Application',
      description: 'Browser-based interface',
    },
    api: {
      name: 'API',
      description: 'REST API endpoints',
    },
  },

  experiences: {
    admin: {
      name: 'Administrator',
      description: 'Full system access',
      defaultScopes: ['root', 'account', 'tenant'],
    },
    tenant: {
      name: 'Tenant User',
      description: 'Tenant-level access',
      defaultScopes: ['tenant', 'user'],
    },
    viewer: {
      name: 'Viewer',
      description: 'Read-only access',
      defaultScopes: ['user'],
    },
  },
};
```

### Template 4: Runtime Initialization

```typescript
import { LatticeRuntime } from '@the-lattice-way/core';
import { createPrismaActionDataHandler } from '@the-lattice-way/core/headless';
import { PrismaClient } from '@prisma/client';
import { latticeConfig } from './lattice.config';
import { myCapabilityManifest } from './capabilities/my-capability/manifest';

// Create Prisma client
const prisma = new PrismaClient();

// Create runtime
export const runtime = new LatticeRuntime({
  config: latticeConfig,
  dataHandler: createPrismaActionDataHandler({ client: prisma }),
  devMode: process.env.NODE_ENV === 'development',
});

// Initialize and register capabilities
export async function initializeLattice() {
  await runtime.initialize();
  runtime.registerCapability(myCapabilityManifest);
  runtime.setSurface('web');
  runtime.setExperience('admin');
}
```

### Template 5: Action Execution

```typescript
import { runtime } from './runtime';

// Execute an action
async function executeAction() {
  const result = await runtime.executeAction({
    actionId: 'my-capability:listEntities',
    params: { limit: 10, filter: 'test' },
    user: {
      id: 'user-123',
      scope: 'tenant',
      attributes: {
        role: 'admin',
        canDelete: true,
      },
    },
  });

  if (result.success) {
    console.log('Result:', result.result);
    console.log('Duration:', result.duration, 'ms');
  } else {
    console.error('Error:', result.error?.code, result.error?.message);
  }
}
```

### Template 6: React Integration

```tsx
import React from 'react';
import { LatticeProvider, useAction, useAvailableActions } from '@the-lattice-way/react';
import { runtime } from './runtime';

// Provider wrapper
function App() {
  return (
    <LatticeProvider
      runtime={runtime}
      userContext={{ id: 'user-1', scope: 'admin', attributes: {} }}
      surfaceId="web"
      experienceId="admin"
    >
      <EntityList />
    </LatticeProvider>
  );
}

// Component using actions
function EntityList() {
  const { execute, state } = useAction<{ limit: number }, { items: { id: string; name: string }[] }>(
    'my-capability:listEntities'
  );
  const { actions } = useAvailableActions();

  React.useEffect(() => {
    execute({ limit: 20 });
  }, [execute]);

  if (state.isExecuting) return <div>Loading...</div>;
  if (state.error) return <div>Error: {state.error.message}</div>;

  const items = state.lastResult?.success ? state.lastResult.result?.items ?? [] : [];

  return (
    <div>
      <h1>Entities</h1>
      <ul>
        {items.map((item) => (
          <li key={item.id}>{item.name}</li>
        ))}
      </ul>
      <p>Available actions: {actions.map((a) => a.id).join(', ')}</p>
    </div>
  );
}
```

---

## Adapters & Surfaces

A registered set of actions can be projected onto multiple **surfaces** — AI tools, a CLI, an MCP server, an HTTP API. Each surface has a service adapter. The adapters operate on a single application's `{ registry, executor, runtime }` triple (the service layer), not on the React runtime directly.

> **One app vs. many:** A single application uses an adapter directly. To expose **multiple** applications behind one surface — each under its own namespace — use `@the-lattice-way/service-composer` (see [Composing Multiple Apps](#composing-multiple-apps)).

### AI Tools (`@the-lattice-way/service-ai-adapter`)

```typescript
import { createLatticeTools } from '@the-lattice-way/service-ai-adapter';

const tools = createLatticeTools({
  registry,
  executor,
  runtime,
  prefix: 'lattice',           // default 'lattice'; tool names are `<prefix>_<action>`
  filter: (action) => true,    // optional: include/exclude actions
  getUserContext: async () => userContext, // optional
});

tools.definitions;                       // AIToolDefinition[]
tools.getTool('lattice_listEntities');   // AIToolDefinition | undefined
await tools.execute('lattice_listEntities', { limit: 10 }); // ToolExecutionResult
tools.toApiFormat('anthropic');          // 'openai' | 'anthropic' | 'generic'
```

Also exports `createCategoryTools` for category-scoped tool sets.

### CLI (`@the-lattice-way/service-cli-adapter`)

```typescript
import { createLatticeCli } from '@the-lattice-way/service-cli-adapter';

const cli = createLatticeCli({ registry, executor, runtime });
// Commands are keyed `category:command`, e.g. `config:get`.
```

### MCP Server (`@the-lattice-way/service-mcp-adapter`)

```typescript
import { createLatticeMcpServer } from '@the-lattice-way/service-mcp-adapter';

const server = createLatticeMcpServer({ registry, executor, runtime });
await server.start();
```

Exposes actions as MCP tools, runtime state as resources, and action hints as prompts. Also exports the naming helpers `actionToToolName`, `toolNameToActionId`, and `actionToMcpTool` (the single source of truth for the MCP tool shape).

### HTTP API (`@the-lattice-way/service-hono-adapter`)

```typescript
import { createLatticeRoutes } from '@the-lattice-way/service-hono-adapter';

const app = createLatticeRoutes({ registry, executor, runtime, basePath: '/api/lattice' });
```

Also exports `createCategoryRoutes` plus the `HonoAuthMiddleware` / `HonoContextMiddleware` helpers for wiring authentication and per-request service context.

### Composing Multiple Apps

`@the-lattice-way/service-composer` federates **several** Lattice applications onto one surface, each mounted under its own namespace. It is the multi-app analogue of the four single-app adapters (which it depends on, alongside `lattice-core`): a single application is simply a suite of one, and the single-app adapters are unchanged.

Each mounted app brings its own `{ registry, executor, runtime }` — the composer never merges registries or assumes a shared backend; it federates apps and keys the result by namespace. A namespace must be a safe identifier (letters, digits, hyphens, starting with a letter) because it is woven into command names, tool names, and URL paths.

```typescript
import type { LatticeMountedApp } from '@the-lattice-way/service-composer';

interface LatticeMountedApp {
  namespace: string;          // unique, identifier-safe mount name, e.g. 'books'
  registry: ServiceRegistry;
  executor: ServiceExecutor;
  runtime: LatticeRuntime;
  getUserContext?: () => Promise<ServiceUserContext>; // per-app, falls back to suite default
  filter?: (action: ApiServiceAction) => boolean;     // per-app action filter
}
```

Four suite factories mirror the four single-app adapters, each taking `apps: LatticeMountedApp[]`:

```typescript
import {
  createLatticeCliSuite,
  createLatticeToolSuite,
  createLatticeMcpSuite,
  createLatticeRouteSuite,
} from '@the-lattice-way/service-composer';

const apps = [
  { namespace: 'books',   registry: booksReg,   executor: booksExec,   runtime: booksRt },
  { namespace: 'catalog', registry: catalogReg, executor: catalogExec, runtime: catalogRt },
];

const cli   = createLatticeCliSuite({ apps });
const tools = createLatticeToolSuite({ apps });   // returns a LatticeTools spanning every app
const mcp   = createLatticeMcpSuite({ apps });    // returns a single LatticeMcpServer
const http  = createLatticeRouteSuite({ apps, basePath: '/api/lattice' });
```

The namespace becomes each surface's prefix:

| Surface | Naming | Example |
| ------- | ------ | ------- |
| CLI     | `namespace:command`        | `books:config:get`           |
| MCP     | `namespace_action`         | `books_config_get`           |
| AI      | `namespace_action`         | `books_config_get`           |
| HTTP    | `/<basePath>/<namespace>/...` | `/api/lattice/books/config/get` |

The tool suite builds one `LatticeTools` per app (with `prefix = namespace`) and merges them, so `definitions`, `getTool`, `execute`, and `toApiFormat` span every app. Because an MCP `Server` has singleton `tools/list` and `tools/call` handlers, `createLatticeMcpSuite` cannot stack per-app servers; instead it owns one `Server` plus a dispatcher that routes each call to the owning app's executor + runtime + gates, building tool definitions via the adapter's exported `actionToMcpTool`. The route suite mounts each app at `<basePath>/<namespace>` and adds `GET <basePath>/namespaces` listing the mounted namespaces. `HonoMountedApp` extends `LatticeMountedApp` with per-app `extractUserContext` / `onError`.

---

## Implementation Checklist

When implementing a new capability, follow this checklist:

### 1. Define Actions

- [ ] Create `actions.ts` with `defineActions()`
- [ ] Each action has unique `id` matching the key
- [ ] All actions have `name` and `description`
- [ ] Parameters defined with JSON Schema in `params`
- [ ] Result type defined in `result`
- [ ] Access requirements specified in `access`
- [ ] AI configuration in `ai` (enabled, readOnly, requiresConfirmation)
- [ ] Implementation in `execute`

### 2. Create Manifest

- [ ] Create `manifest.ts` exporting a typed `CapabilityManifest` object
- [ ] Unique `id` for capability
- [ ] Human-readable `name` and `description`
- [ ] Actions imported and assigned
- [ ] Features defined (if grouping needed)
- [ ] Events declared (if emitting)
- [ ] AI config set (enabled, systemPrompt)
- [ ] Documentation defined with `defineDocs()` (if user/AI-facing docs needed)

### 3. Register Capability

- [ ] Import manifest in runtime initialization
- [ ] Call `runtime.registerCapability(manifest)`

### 4. Test Actions

- [ ] Test with different user scopes
- [ ] Test access control conditions
- [ ] Verify AI tool generation

---

## Access Control Decision Guide

Use this guide to decide access requirements:

| Operation Type | Scope                 | Conditions       | AI Config                                        |
| -------------- | --------------------- | ---------------- | ------------------------------------------------ |
| List/Read      | `['tenant', 'user']`  | None usually     | `readOnly: true`                                 |
| Create         | `['admin', 'tenant']` | Feature-based    | `requiresConfirmation: true`                     |
| Update         | `['admin', 'tenant']` | Owner check      | `requiresConfirmation: true`                     |
| Delete         | `['admin']`           | Permission check | `requiresConfirmation: true`                     |
| System Config  | `['root']`            | None             | `enabled: false` or `requiresConfirmation: true` |

### Scope Hierarchy

```
root (highest privilege)
  └── account
       └── tenant
            └── user (lowest privilege)
```

A user with `root` scope can access actions requiring `account`, `tenant`, or `user`.
A user with `tenant` scope can only access actions requiring `tenant` or `user`.

---

## Common Patterns

### Pattern: Owner Check

```typescript
access: {
  scopes: ['tenant', 'user'],
  conditions: {
    or: [
      { userAttr: 'role', eq: 'admin' },
      { userAttr: 'ownerId', eq: '{{resourceOwnerId}}' },
    ],
  },
}
```

### Pattern: Feature Flag

```typescript
access: {
  scopes: ['tenant'],
  conditions: {
    tenantAttr: 'features',
    contains: 'advanced-feature',
  },
}
```

### Pattern: Plan Restriction

```typescript
access: {
  scopes: ['tenant'],
  conditions: {
    tenantAttr: 'plan',
    in: ['pro', 'enterprise'],
  },
}
```

### Pattern: MFA Required

```typescript
access: {
  scopes: ['admin'],
  conditions: {
    sessionAttr: 'mfaVerified',
    eq: true,
  },
}
```

---

## Event Patterns

### Emitting Events

```typescript
execute: async (params, context) => {
  const { data, emit } = context;

  const entity = await data?.create('Entity', { data: params });

  // Emit event for other capabilities
  emit('entity:created', {
    id: entity.id,
    name: entity.name,
    createdBy: context.user.id,
  });

  return entity;
}
```

### Event Naming Convention

Use `noun:verb` format:
- `user:created`
- `user:updated`
- `user:deleted`
- `order:placed`
- `payment:processed`

---

## Error Handling

Use `ActionError` for typed errors:

```typescript
import { ActionError } from '@the-lattice-way/core';

execute: async (params, context) => {
  const entity = await context.data?.findOne('Entity', {
    where: { id: params.id },
  });

  if (!entity) {
    throw new ActionError('NOT_FOUND', `Entity ${params.id} not found`);
  }

  if (entity.status === 'locked') {
    throw new ActionError('LOCKED', 'Entity is locked and cannot be modified', {
      entityId: params.id,
      lockedAt: entity.lockedAt,
    });
  }

  // Continue with operation...
}
```

Common error codes:
- `NOT_FOUND` — Resource doesn't exist
- `VALIDATION_ERROR` — Invalid parameters
- `ACCESS_DENIED` — Permission denied
- `CONFLICT` — Resource state conflict
- `LOCKED` — Resource is locked

---

## Page Templates

Pages orchestrate capability compositions. Use `definePage()` to create page definitions.

### Template 7: Page Definition

```typescript
import { definePage } from '@the-lattice-way/core';

export const dashboardPage = definePage({
  id: 'dashboard',
  name: 'Dashboard',
  version: '1.0.0',
  route: '/dashboard',

  // Page-level access (checked first)
  access: {
    scopes: ['user', 'tenant-admin', 'account-admin', 'system-admin'],
  },

  // Capabilities on this page
  capabilities: [
    {
      capabilityId: '@myorg/analytics',
      region: 'main',          // Layout region
      required: true,          // Page fails if unavailable
      priority: 1,             // Rendering order
      features: {
        'advanced-charts': true,
      },
      settings: {
        refreshInterval: 30000,
      },
    },
    {
      capabilityId: '@myorg/notifications',
      region: 'sidebar',
      required: false,         // Graceful degradation
    },
    {
      capabilityId: '@myorg/quick-actions',
      region: 'header',
      access: {                // Override capability access
        scopes: ['tenant-admin+'],
      },
    },
  ],

  // Page-level settings
  settings: {
    layout: 'dashboard',
    refreshInterval: 60000,
  },

  // A/B testing and rollouts
  variants: [
    {
      id: 'beta',
      name: 'Beta Dashboard',
      rollout: { percentage: 10 },
      abTest: { experimentId: 'dashboard-v2' },
      capabilities: [
        { capabilityId: '@myorg/new-analytics', region: 'main' },
      ],
    },
  ],

  // Mount restrictions
  mounts: {
    surfaces: ['web', 'mobile'],
    experiences: ['admin', 'tenant'],
  },
});
```

### Template 8: React Page Component

Page hooks are not shipped with `@the-lattice-way/react`. Resolve pages via the runtime through `useLatticeContext()` and render the result yourself.

```tsx
import { useMemo } from 'react';
import { useLatticeContext } from '@the-lattice-way/react';
import type { ResolvedPage, ResolvedCapabilityEntry } from '@the-lattice-way/core';

function DashboardPage() {
  const { runtime, userContext } = useLatticeContext();

  const page = useMemo<ResolvedPage | null>(
    () => runtime.resolvePage('dashboard', userContext),
    [runtime, userContext]
  );

  if (!page) return <PageError message="Dashboard unavailable" />;
  if (!page.accessible) return <PageAccessDenied reason={page.accessDenied} />;

  const settings = (page.settings ?? {}) as { layout?: string };
  const byRegion = (region: string) =>
    page.composition.filter((c: ResolvedCapabilityEntry) => c.region === region);

  return (
    <div className={`page-layout-${settings.layout ?? 'default'}`}>
      <header>
        {byRegion('header').map((c) => (
          <CapabilityRenderer key={c.capabilityId} {...c} />
        ))}
      </header>

      <main>
        {byRegion('main').map((c) => (
          <CapabilityRenderer key={c.capabilityId} {...c} />
        ))}
      </main>

      <aside>
        {byRegion('sidebar').map((c) => (
          <CapabilityRenderer key={c.capabilityId} {...c} />
        ))}
      </aside>

      {page.variant && (
        <div className="variant-indicator">Testing: {page.variant}</div>
      )}
    </div>
  );
}
```

---

## Summary for AI Assistants

When implementing Lattice:

1. **Use `defineActions()`** — Type-safe action definitions
2. **Type your manifest with `CapabilityManifest`** — Export a plain object annotated as `CapabilityManifest` for type-safe capability definitions
3. **Use `definePage()`** — Type-safe page definitions for capability compositions
4. **Set access requirements** — Always specify `scopes`, add `conditions` for fine-grained control
5. **Configure AI properly** — Set `readOnly` for safe actions, `requiresConfirmation` for destructive ones
6. **Emit events** — Notify other capabilities of significant changes
7. **Handle errors** — Use `ActionError` with proper codes
8. **Follow naming conventions** — Actions: `verbNoun`, Events: `noun:verb`

The key insight is that **every action is potentially an AI tool**. Write descriptions and hints as if explaining to an AI assistant what the action does and when to use it.

### Key Packages

| Package                                 | Purpose                                         |
| --------------------------------------- | ----------------------------------------------- |
| `@the-lattice-way/core`             | Core framework, runtime, types                  |
| `@the-lattice-way/react`            | React integration, hooks, providers             |
| `@the-lattice-way/cli`              | CLI for config management                       |
| `@the-lattice-way/llm`              | Provider-agnostic LLM router + middleware       |
| `@the-lattice-way/llm-anthropic`    | Anthropic Claude adapter                        |
| `@the-lattice-way/llm-openai`       | OpenAI adapter                                  |
| `@the-lattice-way/llm-bedrock`      | AWS Bedrock adapter                             |
| `@the-lattice-way/subscriptions`    | External-condition pub/sub                      |
| `@the-lattice-way/locks-redis`      | Redis-backed lock handler                       |
| `@the-lattice-way/testing`          | `createTestRegistry`, `StubLlmAdapter`, helpers |
| `@the-lattice-way/service-ai-adapter`   | Actions → AI tools (`createLatticeTools`)   |
| `@the-lattice-way/service-cli-adapter`  | Actions → CLI (`createLatticeCli`)          |
| `@the-lattice-way/service-mcp-adapter`  | Actions → MCP server (`createLatticeMcpServer`) |
| `@the-lattice-way/service-hono-adapter` | Actions → HTTP API (`createLatticeRoutes`)  |
| `@the-lattice-way/service-composer`     | Compose many apps into one surface (suite factories) |

---

## Framework Primitives

When building a capability, reach for these framework primitives instead of hand-rolling equivalents:

### 1. Locks (`this.locks` / `registry.locks`)

Mutual exclusion with TTL. Always available — defaults to `InMemoryLockHandler`.

```ts
await this.locks.withLock('reconcile:user-42', async () => {
  // exclusive critical section
}, { ttlSec: 30 });
```

Use for: preventing concurrent schedule fires, serializing reconciliation jobs, gating agent dispatches per entity.

### 2. LLM (`this.llm` / `registry.llm`)

Provider-agnostic chat. Throws if not configured — check that the application wired it.

```ts
const result = await this.llm.chat({
  tier: 'fast',              // 'fast' | 'balanced' | 'reasoning' | 'vision'
  system: 'You are a risk analyst.',
  userMessage: 'Assess this trade.',
  tools: [myTool],
  capabilityId: this.definition.id,
  actionId: 'assessTrade',
});
```

Use for: LLM-backed action logic, agent dispatchers. Do NOT call vendor SDKs directly; the router handles retry/cache/audit/observability.

**Streaming.** `chatStream` takes the same options and yields `LlmStreamEvent`s: the model's words as they are generated (`text`), each tool call once its arguments are complete (`tool_call`), and last the whole turn (`result`) — exactly what `chat` returns for the same request, so a tool loop is built on the stream the same way. Stop reading to cancel; `signal` cancels too.

```ts
for await (const event of this.llm.chatStream({ tier: 'fast', userMessage: 'Read me the forecast.' })) {
  if (event.type === 'text') speak(event.text);          // as it arrives
  if (event.type === 'result') messages.push({ role: 'assistant', content: event.result.contentBlocks });
}
```

The Anthropic and OpenAI adapters stream from their providers; any other adapter streams trivially — its `chat` result yielded in one piece — so callers never have to ask which adapter they have (`capabilities.supportsStreaming` says which is which). Thinking is never streamed; it arrives assembled in the result, signatures included. **Middleware does not run on a stream:** it is shaped around one request and one result (a retry would replay words already spoken; a cache hit has nothing to stream). A call that needs retry, caching, budgets, the tier gate or the audit log goes through `chat`.

### 3. Gates (`.gates([...])` on actions)

Pre-action validation. Register `Gate` instances against `runtime.gates` (or `registry.gates`) and list their IDs on each action.

```ts
action('placeOrder')
  .gates(['risk:validate-pre-trade', 'kill-switch:not-engaged'])
  .execute(async (params, ctx) => { /* ... */ });
```

Use for: cross-cutting checks that apply to multiple actions (risk, kill-switches, tier enforcement). Every surface adapter runs them: rejections surface as HTTP 422 from the Hono adapter, an error result from the CLI and MCP adapters, and `{ success: false, code: 'GATE_REJECTED' }` from AI tools.

### 4. Connections (`this.connections`)

User-owned external credentials, encrypted at rest (AES-256-GCM).

```ts
const conn = await this.connections.resolve(userId, 'broker');
if (!conn) throw new ActionError('NO_BROKER_CONNECTION', 'Connect a broker first');
const client = new AlpacaClient(conn.credentials);
```

Use for: any capability that needs per-user OAuth tokens, API keys, or external-service credentials.

### 5. Schedules (`schedules` on capability manifest)

Declare cron-triggered handlers directly on the capability definition.

```ts
const definition: LatticeCapabilityDefinition = {
  // ...
  schedules: [
    { id: 'daily-scan', cron: '0 6 * * 1-5', handler: 'runDailyScan', scope: 'user' },
  ],
};

// Corresponding service method:
async runDailyScan(_: unknown, ctx: ScheduleFireContext) { /* ... */ }
```

The runner fans out across registered user scopes, applies gates, acquires locks.

### 6. Subscriptions (`this.subscriptions`)

External-condition pub/sub. Applications register `SubscriptionDataSource` and `SubscriptionEvaluator`; capabilities subscribe and dispatch.

```ts
const sub = await this.subscriptions.subscribe({
  subscriberId: `user:${userId}`,
  capabilityId: this.definition.id,
  target: 'AAPL',
  condition: { type: 'price-threshold', op: 'gte', value: 200 },
  delivery: { mode: 'edge' },
  expiration: { type: 'never' },
});

// Register dispatch handler once per capability:
this.subscriptions.onDispatch(this.definition.id, async (dispatch) => {
  // handle fire
});
```

Delivery modes: `once`, `edge`, `level`, `interval`, `throttled`.

### 7. AgentDispatcher (helper class)

Composable LLM-tool-use loop. Use when a capability drives an autonomous agent over an entity.

```ts
const dispatcher = new AgentDispatcher(
  { llm: this.llm, locks: this.locks },
  { getEntity, isEligible, getLockKey, buildContext, selectTools,
    buildSystemPrompt, buildUserMessage, executeTool, journal, getLlmConfig }
);
const result = await dispatcher.dispatch(entityId, { type: 'watch' });
```

The loop caps at `maxRounds` tool-use rounds, journals every action, returns structured `AgentDispatchResult`.

### 8. Test Registry (`@the-lattice-way/testing`)

Stand up a working `LatticeRegistry` with in-memory defaults for unit tests.

```ts
import { createTestRegistry } from '@the-lattice-way/testing';

const { registry, llmAdapter } = await createTestRegistry({
  capabilities: [new MyService()],
  withSubscriptions: true,
  withSchedules: true,
});
llmAdapter.queueResponse({ text: 'scripted reply' });
```

### Decision rubric

- Need a cron handler? → declare in `definition.schedules`, not `setInterval`.
- Need exclusive work? → `this.locks.withLock`, not a custom mutex.
- Need an LLM call? → `this.llm.chat`, not the vendor SDK.
- Need to store API keys? → `this.connections`, not a custom table.
- Need a pre-flight check? → register a `Gate`, attach with `.gates([...])`.
- Need to react to external state? → `this.subscriptions`, not a polling loop.
- Writing a test? → `createTestRegistry()` from `@the-lattice-way/testing`.

---

*This guide is part of the Lattice framework documentation.*
