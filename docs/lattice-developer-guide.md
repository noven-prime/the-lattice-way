# Lattice Developer Guide

Lattice is a modular capability framework that enables building structured, AI-ready applications with built-in access control, event handling, and configuration management.

> **Current release: v0.1.0**, the first release. All 20 published `@the-lattice-way/*` packages are versioned together. Capability actions are exposed through service adapters (CLI, AI, MCP, HTTP) — one per surface for a single app — and composed across multiple apps via [`@the-lattice-way/service-composer`](#service-adapters-and-the-composer). See [Service Adapters and the Composer](#service-adapters-and-the-composer).
>
> This guide covers capabilities, actions, access control and the service surfaces. The eight framework primitives (Locks, LLM, Gates, Connections, Schedules, Subscriptions, Agent Dispatcher, Test Registry) are summarized [at the end](#framework-primitives-summary) and set up step by step in [lattice-primitives.md](./lattice-primitives.md).

---

## Table of Contents

1. [Why Lattice?](#why-lattice)
2. [Architecture Overview](#architecture-overview)
3. [Core Concepts](#core-concepts)
4. [Capabilities](#capabilities)
5. [Actions](#actions)
6. [Access Control](#access-control)
7. [Implementation Guide](#implementation-guide)
8. [React Integration](#react-integration)
9. [Pages](#pages)
10. [CLI Tool](#cli-tool)
11. [Service Adapters and the Composer](#service-adapters-and-the-composer)
12. [Best Practices](#best-practices)
13. [Framework Primitives (summary)](#framework-primitives-summary)

---

## Why Lattice?

### The Problem

Modern applications face several challenges:

1. **Fragmented Business Logic** — Business operations scattered across UI components, API handlers, and services
2. **Duplicate Code** — The same operations implemented differently for web, mobile, and API
3. **Inconsistent Access Control** — Permission checks duplicated and potentially inconsistent
4. **AI Integration Complexity** — Exposing operations to AI requires manual tool definitions
5. **Configuration Sprawl** — Settings scattered across config files, environment variables, and databases

### The Solution: Viewer/Action Pattern

Lattice implements the **viewer/action pattern** where:

- **Actions** are atomic operations that encapsulate business logic
- **Viewers** (UI components or AI tools) invoke actions through a unified interface
- **Access control** is enforced at the action level, not the viewer level
- **Configuration** cascades through a hierarchical system

This means you write business logic once, and it works everywhere — React components, API handlers, and AI assistants.

---

## Architecture Overview

![Lattice Architecture](./diagrams/lattice-architecture.excalidraw)

### Core Components

| Component          | Purpose                                                 |
| ------------------ | ------------------------------------------------------- |
| **LatticeRuntime** | Central orchestrator that coordinates all components    |
| **ActionRegistry** | Manages action registration, validation, and execution  |
| **AccessEngine**   | Enforces scope-based and attribute-based access control |
| **ScopeEngine**    | Manages hierarchical scope relationships                |
| **MountResolver**  | Resolves capabilities for surfaces and experiences      |
| **EventBus**       | Handles capability event emission and subscription      |
| **ConfigResolver** | Resolves configuration values with cascade support      |

### Data Flow

```
User/AI → LatticeRuntime → ActionRegistry → AccessEngine → Action.execute()
                                                              ↓
                                                    ActionContext
                                                    (user, data, emit)
```

---

## Core Concepts

### Surfaces

Surfaces define **where** your application runs:

```typescript
surfaces: {
  web: {
    name: 'Web Application',
    description: 'Browser-based interface',
  },
  api: {
    name: 'API',
    description: 'REST API endpoints',
  },
  mobile: {
    name: 'Mobile App',
    description: 'Native mobile application',
  },
}
```

### Experiences

Experiences define **who** is using the application:

```typescript
experiences: {
  admin: {
    name: 'Admin Experience',
    description: 'System administrators',
    defaultScopes: ['root', 'account', 'tenant'],
  },
  tenant: {
    name: 'Tenant Experience',
    description: 'Tenant users',
    defaultScopes: ['tenant', 'user'],
  },
  viewer: {
    name: 'Viewer Experience',
    description: 'Read-only access',
    defaultScopes: ['user'],
  },
}
```

### Mount Points

A **mount point** is the intersection of a surface and experience. When you access `web + admin`, Lattice resolves which capabilities and actions are available for that combination.

---

## Capabilities

A **capability** is a self-contained module that provides related functionality.

![Capability Structure](./diagrams/lattice-capability-structure.excalidraw)

### Capability Manifest

```typescript
import { defineActions } from '@the-lattice-way/core';
import type { CapabilityManifest } from '@the-lattice-way/core';

export const userManagementManifest: CapabilityManifest = {
  id: 'user-management',
  name: 'User Management',
  description: 'Manage users, roles, and permissions',

  // AI configuration
  ai: {
    enabled: true,
    systemPrompt: 'You can manage users including creating, updating, and deleting.',
  },

  // Actions (see Actions section)
  actions: userManagementActions,

  // Optional features (grouped actions)
  features: [
    {
      id: 'api-keys',
      name: 'API Key Management',
      description: 'Create and manage API keys',
      access: { scopes: ['admin'] },
      requires: { scopes: ['admin'], permissions: ['manage:api-keys'] },
      actions: apiKeyActions,
    },
  ],

  // Event declarations
  events: {
    emits: [
      { name: 'user:created', description: 'When a user is created' },
      { name: 'user:deleted', description: 'When a user is deleted' },
    ],
  },
};
```

### Documenting Capabilities

Capabilities can carry structured user-facing documentation via the optional `docs` field. This documentation is available at runtime through the registry, filterable by access requirements, and automatically included in AI assistant context.

```typescript
import { defineDocs } from '@the-lattice-way/core';

const docs = defineDocs({
  summary: 'Manage users, roles, and permissions across your organization.',
  sections: [
    {
      id: 'getting-started',
      title: 'Getting Started',
      content: 'Users are organized into **roles** with specific **permissions**...',
    },
    {
      id: 'api-keys',
      title: 'API Key Management',
      content: 'API keys provide programmatic access...',
      requires: { scopes: ['admin'] },  // Only visible to admins
    },
  ],
  actionDocs: {
    createUser: {
      help: 'Create a new user in your organization.',
      examples: ['Create a user with email john@example.com and role viewer'],
      warnings: ['Users count toward your plan seat limit.'],
    },
  },
  tips: [
    { trigger: 'first-user-invite', content: 'New users receive an invitation email automatically.' },
  ],
  relatedCapabilities: ['analytics', 'tenant-management'],
});

export const manifest: CapabilityManifest = {
  id: 'user-management',
  // ... other fields
  docs,
};
```

**Runtime access:** `runtime.getCapabilityDocs(id)`, `runtime.getAllDocs()`, `runtime.getActionDoc(capId, actionId)`

**React hooks:** `useCapabilityDocs(id)` (access-filtered sections), `useActionDoc(capId, actionId)`, `useContextualTips(id, trigger?)`

**AI enrichment:** `buildAiSystemPrompt(tools, runtime, userContext)` generates prompts enriched with docs; `getToolSchema(tool, actionDoc?)` enriches individual tool schemas.

### What Goes in a Capability?

- **Single Responsibility** — One capability per domain (users, billing, analytics)
- **Actions** — All operations related to that domain
- **Features** — Optional groupings for sub-functionality
- **Events** — What the capability emits for others to listen to
- **Settings** — Configuration specific to this capability
- **Documentation** — User-facing docs, action help, and contextual tips

---

## Actions

Actions are the atomic units of business logic in Lattice.

![Action Flow](./diagrams/lattice-action-flow.excalidraw)

### Defining Actions

Use the `defineActions` helper for type-safe action definitions:

```typescript
import { defineActions } from '@the-lattice-way/core';

export const userManagementActions = defineActions({
  listUsers: {
    id: 'listUsers',
    name: 'List Users',
    description: 'Retrieve a paginated list of users',

    // Parameter schema (JSON Schema compatible)
    params: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: 'Max results', default: 20 },
        offset: { type: 'number', description: 'Skip count', default: 0 },
        search: { type: 'string', description: 'Search filter' },
      },
    },

    // Result schema
    result: {
      type: 'object',
      properties: {
        users: { type: 'array', items: { type: 'object' } },
        total: { type: 'number' },
      },
    },

    // Access requirements
    access: {
      scopes: ['admin', 'tenant'],
    },

    // AI configuration
    ai: {
      enabled: true,
      readOnly: true,
      description: 'Lists all users. Use search param to filter by name or email.',
      hints: ['Use this to find users before other operations'],
    },

    // Implementation
    execute: async (params, context) => {
      const { data } = context;
      const users = await data?.findMany('User', {
        take: params.limit ?? 20,
        skip: params.offset ?? 0,
      });
      return { users: users ?? [], total: users?.length ?? 0 };
    },
  },

  createUser: {
    id: 'createUser',
    name: 'Create User',
    description: 'Create a new user account',

    params: {
      type: 'object',
      properties: {
        email: { type: 'string', description: 'User email' },
        name: { type: 'string', description: 'Display name' },
        role: { type: 'string', enum: ['admin', 'user', 'viewer'] },
      },
      required: ['email', 'name'],
    },

    result: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        email: { type: 'string' },
        name: { type: 'string' },
      },
    },

    access: {
      scopes: ['admin'],
      conditions: {
        or: [
          { userAttr: 'canCreateUsers', eq: true },
          { tenantAttr: 'plan', in: ['pro', 'enterprise'] },
        ],
      },
    },

    ai: {
      enabled: true,
      requiresConfirmation: true,
      description: 'Creates a new user. Always confirm with the user before creating.',
    },

    execute: async (params, context) => {
      const { data, emit } = context;

      const user = await data?.create('User', {
        data: {
          email: params.email,
          name: params.name,
          role: params.role ?? 'user',
        },
      });

      // Emit event for other capabilities
      emit('user:created', { userId: user?.id, email: params.email });

      return user;
    },
  },
});
```

### ActionContext

Every action receives a context object:

```typescript
interface ActionContext {
  // Current user information
  user: {
    id: string;
    scope: string;
    attributes: Record<string, unknown>;
  };

  // Controller state (read-only snapshot)
  state: unknown;

  // Whether invoked by AI
  isAiInvocation: boolean;

  // Whether invoked by an autonomous agent
  isAgentInvocation?: boolean;

  // Current surface identifier
  surface?: string;

  // Current experience identifier
  experience?: string;

  // Emit events
  emit: (event: string, payload: unknown) => void;

  // Database operations (if configured)
  data?: {
    create<T>(table: string, params: { data: Record<string, unknown> }): Promise<T>;
    findOne<T>(table: string, params: { where: Record<string, unknown> }): Promise<T | null>;
    findMany<T>(table: string, params?: { where?, take?, skip?, orderBy? }): Promise<T[]>;
    update<T>(table: string, params: { where, data }): Promise<T>;
    delete(table: string, params: { where }): Promise<void>;
  };

  // Get setting value
  getSetting?: <T>(key: string) => T | undefined;
}
```

### AI Configuration

Actions can be exposed as AI tools:

```typescript
ai: {
  // Whether this action is available to AI (default: true)
  enabled: true,

  // More detailed description for LLM understanding
  description: 'Creates a new user account with the specified email and role.',

  // Whether this is safe for autonomous use (read-only)
  readOnly: false,

  // Whether to require user confirmation before execution
  requiresConfirmation: true,

  // Hints for when to use this action
  hints: [
    'Use when asked to add a new team member',
    'Requires admin permissions',
  ],

  // Few-shot examples
  examples: [
    {
      params: { email: 'jane@example.com', name: 'Jane Doe', role: 'admin' },
      result: { id: 'user-1', email: 'jane@example.com', name: 'Jane Doe' },
      description: 'Create an admin user',
    },
  ],
}
```

---

## Access Control

Lattice uses a two-layer access control system.

![Access Control](./diagrams/lattice-scope-hierarchy.excalidraw)

### Layer 1: Scope Hierarchy

Scopes form a hierarchy where higher scopes inherit access to lower scope resources:

```
root > account > tenant > user
```

- **root** — System administrators, full access
- **account** — Account-level admins (manage multiple tenants)
- **tenant** — Tenant admins (manage their tenant)
- **user** — Regular users (access their own resources)

Example:
```typescript
access: {
  scopes: ['admin', 'tenant'],  // Requires admin OR tenant scope
}
```

### Layer 2: ABAC Conditions

Attribute-Based Access Control for fine-grained permissions:

```typescript
access: {
  scopes: ['tenant'],
  conditions: {
    and: [
      { userAttr: 'role', in: ['admin', 'editor'] },
      { tenantAttr: 'plan', eq: 'enterprise' },
      { or: [
        { userAttr: 'isOwner', eq: true },
        { sessionAttr: 'mfaVerified', eq: true },
      ]},
    ],
  },
}
```

### Attribute Types

| Type          | Description             | Example                          |
| ------------- | ----------------------- | -------------------------------- |
| `userAttr`    | User-level attributes   | `role`, `permissions`, `isOwner` |
| `tenantAttr`  | Tenant-level attributes | `plan`, `features`, `quotas`     |
| `sessionAttr` | Session attributes      | `mfaVerified`, `deviceType`      |
| `customAttr`  | Custom application data | Any custom attribute             |

### Access Check Flow

1. **Scope Check** — Does user scope match required scopes?
2. **Condition Evaluation** — Do attributes satisfy conditions?
3. **Grant/Deny** — Both must pass for access

---

## Implementation Guide

### Step 1: Create Lattice Configuration

```typescript
// lattice.config.ts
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
    web: { name: 'Web' },
    api: { name: 'API' },
  },

  experiences: {
    admin: {
      name: 'Admin',
      defaultScopes: ['root', 'account', 'tenant'],
    },
    user: {
      name: 'User',
      defaultScopes: ['tenant', 'user'],
    },
  },
};
```

### Step 2: Create a Capability

```typescript
// capabilities/inventory/manifest.ts
import { defineActions } from '@the-lattice-way/core';
import type { CapabilityManifest } from '@the-lattice-way/core';

const inventoryActions = defineActions({
  listProducts: {
    id: 'listProducts',
    name: 'List Products',
    description: 'Get all products',
    params: {
      type: 'object',
      properties: {
        category: { type: 'string' },
      },
    },
    result: { type: 'array' },
    access: { scopes: ['tenant', 'user'] },
    execute: async (params, context) => {
      return context.data?.findMany('Product', {
        where: params.category ? { category: params.category } : undefined,
      }) ?? [];
    },
  },
});

export const inventoryManifest: CapabilityManifest = {
  id: 'inventory',
  name: 'Inventory Management',
  description: 'Manage product inventory',
  actions: inventoryActions,
};
```

### Step 3: Initialize Runtime

```typescript
// runtime.ts
import { LatticeRuntime } from '@the-lattice-way/core';
import { createPrismaActionDataHandler } from '@the-lattice-way/core/headless';
import { PrismaClient } from '@prisma/client';
import { latticeConfig } from './lattice.config';
import { inventoryManifest } from './capabilities/inventory/manifest';

const prisma = new PrismaClient();

export const runtime = new LatticeRuntime({
  config: latticeConfig,
  dataHandler: createPrismaActionDataHandler({ client: prisma }),
});

// Initialize
await runtime.initialize();

// Register capabilities
runtime.registerCapability(inventoryManifest);

// Set surface and experience
runtime.setSurface('web');
runtime.setExperience('admin');
```

### Step 4: Execute Actions

```typescript
// Execute an action
const result = await runtime.executeAction({
  actionId: 'inventory:listProducts',
  params: { category: 'electronics' },
  user: {
    id: 'user-123',
    scope: 'tenant',
    attributes: { role: 'admin' },
  },
});

if (result.success) {
  console.log('Products:', result.result);
} else {
  console.error('Error:', result.error);
}
```

---

## React Integration

Use `@the-lattice-way/react` for React applications.

### Setup Provider

```tsx
// App.tsx
import { LatticeProvider } from '@the-lattice-way/react';
import { runtime } from './runtime';

function App() {
  return (
    <LatticeProvider runtime={runtime}>
      <YourApp />
    </LatticeProvider>
  );
}
```

### Use Hooks

```tsx
import { useAction, useAvailableActions, useAiTools } from '@the-lattice-way/react';

function ProductList() {
  // Execute an action
  const { execute, loading, error, result } = useAction('inventory:listProducts');

  // Get available actions for current mount
  const actions = useAvailableActions();

  // Get AI tools
  const aiTools = useAiTools();

  return (
    <div>
      <button onClick={() => execute({ category: 'electronics' })}>
        Load Products
      </button>

      {loading && <p>Loading...</p>}
      {error && <p>Error: {error.message}</p>}
      {result && <ProductGrid products={result} />}
    </div>
  );
}
```

### Available Hooks

| Hook                                        | Purpose                                                     |
| ------------------------------------------- | ----------------------------------------------------------- |
| `useLatticeContext()`                       | Access the LatticeRuntime and userContext from the provider |
| `useAction(actionId)`                       | Execute a specific action                                   |
| `useActionState(actionId)`                  | Track execution history for an action                       |
| `useAvailableActions()`                     | Get actions for current mount point                         |
| `useAiTools()`                              | Get AI tool definitions                                     |
| `useCapabilityDocs(capabilityId)`           | Get capability docs with access-filtered sections           |
| `useActionDoc(capabilityId, actionId)`      | Get a single action's documentation                         |
| `useContextualTips(capabilityId, trigger?)` | Get contextual tips, optionally by trigger                  |
| `useLattice()` / `useLatticeFeature()`      | Hooks that work on the registry directly, without a runtime |

> **Pages:** `@the-lattice-way/react` does not ship dedicated page hooks. Resolve pages directly via `runtime.resolvePage()` — see [Using Pages in React](#using-pages-in-react).

---

## Pages

Pages are first-class constructs that orchestrate capability compositions. They define how capabilities are arranged, configured, and accessed within specific routes or views.

### Defining a Page

```typescript
import { definePage } from '@the-lattice-way/core';

export const dashboardPage = definePage({
  id: '@myorg/app/dashboard',
  name: 'Dashboard',
  version: '1.0.0',
  route: '/dashboard',

  // Page-level access control
  access: {
    scopes: ['user', 'tenant-admin', 'account-admin', 'system-admin'],
  },

  // Composition: capabilities + page-level settings
  composition: {
    capabilities: [
      {
        id: '@myorg/analytics',
        viewer: 'dashboard',
        region: 'main',
        features: { 'advanced-charts': true },
        settings: { refreshInterval: 30000 },
      },
      {
        id: '@myorg/notifications',
        viewer: 'compact',
        region: 'sidebar',
        optional: true,
        priority: 1,
      },
    ],
    settings: {
      layout: 'grid',
      theme: 'light',
    },
  },

  // A/B testing and rollout variants (Record keyed by variantId)
  variants: {
    beta: {
      description: 'Beta Dashboard',
      capabilityOverrides: {
        '@myorg/analytics': { viewer: 'beta' },
      },
    },
  },

  // Deployment controls how variants are selected
  deployment: {
    defaultVariant: undefined,
    rollout: { beta: { percentage: 10 } },
  },
});
```

### Using Pages in React

Resolve pages via the runtime through `useLatticeContext()` and render the result yourself — page hooks are not shipped in `@the-lattice-way/react`.

```tsx
import { useMemo } from 'react';
import { useLatticeContext } from '@the-lattice-way/react';
import type { ResolvedPage } from '@the-lattice-way/core';

function DashboardPage() {
  const { runtime, userContext } = useLatticeContext();

  const page = useMemo<ResolvedPage | null>(
    () => runtime.resolvePage('@myorg/app/dashboard', userContext),
    [runtime, userContext]
  );

  if (!page) return <Error message="Page not found or access denied" />;

  const settings = (page.settings ?? {}) as { layout?: string; theme?: string };

  return (
    <div className={`layout-${settings.layout} theme-${settings.theme}`}>
      {page.composition.map((cap) => (
        <RegionRenderer
          key={cap.capabilityId}
          region={cap.region}
          capability={cap}
        />
      ))}
    </div>
  );
}
```

### Page Resolution

Pages are resolved through the `PageResolver` which:

1. **Access Check** — Verifies page-level access requirements
2. **Variant Selection** — Selects rollout → A/B → default variant
3. **Capability Resolution** — Resolves each capability with layered access
4. **Settings Merge** — Merges page → capability → feature settings
5. **Viewer Resolution** — Determines which viewer to render

`runtime.resolvePage(pageId, userContext, options?)` returns a `ResolvedPage | null`:

```typescript
const resolved = runtime.resolvePage('@myorg/app/dashboard', {
  id: 'user-123',
  scope: 'tenant-admin',
  attributes: { plan: 'enterprise' },
});

if (resolved) {
  console.log(resolved.variant);      // 'beta' or '' if no variant selected
  console.log(resolved.composition);  // ResolvedCapabilityEntry[]
  console.log(resolved.settings);     // Merged settings
}
```

---

## CLI Tool

The `@the-lattice-way/cli` package manages a project's configuration from the command line. It reads the project's `lattice.config.ts` for defaults and keeps overrides and the audit log in a local data directory.

### Installation

```bash
npm install -g @the-lattice-way/cli
# or
pnpm add -g @the-lattice-way/cli
```

### Project setup

The CLI looks in the current directory for `lattice.config.ts` (or `.mts`, `.js`, `.mjs`, `.cjs`, `.json`). Pass `--config <path>` to use another file. TypeScript files are loaded directly, with no build step.

The file exports the config as its default export (or as `latticeConfig` or `config`), and the capability manifests as `capabilities` (or `manifests`):

```typescript
// lattice.config.ts
import { defineLatticeConfig } from '@the-lattice-way/core';
import { ordersManifest } from './capabilities/orders';

export default defineLatticeConfig({ /* ... */ });
export const capabilities = [ordersManifest];
```

Overrides and the audit log are kept in `./.lattice` (change it with `--data-dir`). The directory is created the first time a command writes something, and commands that only read work without it.

### Scopes and keys

Every command that reads or writes overrides takes `--scope`:

| Scope                    | Meaning                          |
| ------------------------ | -------------------------------- |
| `global` (default)       | Applies to everyone              |
| `tenant:<id>`            | One tenant                       |
| `user:<id>`              | One user                         |
| `tenant:<id>/user:<id>`  | One user within one tenant       |

Effective values are resolved from the most specific layer to the least: user, tenant, global, then the defaults from `lattice.config.ts` and the manifests.

Keys take the form `<entityType>:<entityId>`. For capabilities:

| Key                                         | Value                       |
| ------------------------------------------- | --------------------------- |
| `capability:<id>.enabled`                   | Capability on or off        |
| `capability:<id>.features.<feature>.enabled` | Feature on or off          |
| `capability:<id>.surfaces.<surface>.enabled` | Surface on or off          |
| `capability:<id>.settings.<name>`           | A capability setting        |

Every change the CLI makes is written to the audit log with the actor (`--actor`, else `$LATTICE_ACTOR`, else `$USER`) and an optional `--reason`.

### Configuration commands

```bash
# View overrides at a scope, or effective values with where each comes from
lattice config view --scope tenant:acme
lattice config view --merged --scope tenant:acme --entity capability:orders
lattice config view --merged --format json

# Write a layer (defaults, overrides or merged) to a JSON file, or - for stdout
lattice config extract --layer defaults --output ./defaults.json
lattice config extract --layer overrides --scope tenant:acme --output ./acme.json

# Import overrides from a file made by config extract (or a key → value JSON map)
lattice config import ./acme.json --scope tenant:acme --dry-run
lattice config import ./acme.json --scope tenant:acme --strategy replace --reason "Q3 rollout"

# Compare configuration
lattice config diff                                  # defaults vs effective values at --scope
lattice config diff global tenant:acme               # two scopes
lattice config diff ./staging.json ./production.json # two extracted files

# Check a file before importing it (exits with code 1 on errors)
lattice config validate ./acme.json --strict

# Remove overrides so the defaults (or a wider scope) apply again
lattice config reset --entity capability:orders --scope tenant:acme
lattice config reset --all --scope user:jo
```

Only the overrides layer can be imported; defaults always come from `lattice.config.ts`. `--strategy merge` (the default) keeps overrides the file doesn't list, and `--strategy replace` removes them. When comparing a file with a scope, extract the file with `--layer merged`, because scopes are compared by their effective values.

### Capability commands

```bash
lattice capability list                         # alias: lattice cap ls
lattice capability list --disabled --scope tenant:acme --format json
lattice capability info orders --scope tenant:acme

lattice capability enable orders --scope tenant:acme --reason "Pilot"
lattice capability disable orders --feature export --scope user:jo
```

### Framework primitive commands

These commands look at the framework primitives in a running app's registry. They read the registry that the app hands to the CLI with `setLatticeRegistryResolver()`, exported from `@the-lattice-way/cli`.

```bash
lattice llm adapters                          # registered LLM adapters and what each supports
lattice schedules list                        # registered schedules
lattice schedules fire daily-scan             # run a schedule now, across all its scopes
lattice connections list u-1 broker           # a user's connections of one type
lattice subs list --capability alerts         # active subscriptions (also --subscriber <id>)
lattice gates list                            # registered gates
```

### Using the same layer in code

The CLI and the built-in `capabilities.*` service actions both read and write through `ConfigAdmin` from `@the-lattice-way/core`, so they agree on keys, scopes and audit entries:

```typescript
import { ConfigAdmin, parseScope } from '@the-lattice-way/core';

const admin = new ConfigAdmin({ persistence, config, manifests });
const acme = parseScope('tenant:acme'); // { global: false, tenantId: 'acme' }
await admin.setCapabilityEnabled('orders', false, { scope: acme, actor: 'ops' });
const state = await admin.getCapability('orders', acme);
```

The configuration and capability commands work on a local data directory only. No CLI command connects to a running Lattice service over the network.

---

## Service Adapters and the Composer

A Lattice application exposes its capability actions through **service adapters** — one adapter per surface. Each adapter takes the same `{ registry, executor, runtime }` triple and turns a single app's actions into that surface's native shape:

| Surface | Package | Factory | Returns |
| ------- | ------- | ------- | ------- |
| CLI | `@the-lattice-way/service-cli-adapter` | `createLatticeCli` | a `LatticeCli` |
| AI tools | `@the-lattice-way/service-ai-adapter` | `createLatticeTools` | AI tool definitions |
| MCP | `@the-lattice-way/service-mcp-adapter` | `createLatticeMcpServer` | an MCP server |
| HTTP | `@the-lattice-way/service-hono-adapter` | `createLatticeRoutes` | a Hono app |

```typescript
import { createLatticeCli } from '@the-lattice-way/service-cli-adapter';

const cli = createLatticeCli({ registry, executor, runtime });
// config:get, manifests:list, ...
```

### Composing multiple apps

`@the-lattice-way/service-composer` is the multi-app analogue. It mounts **multiple apps into one surface**, each under its own namespace, without merging their registries — every app keeps its own `registry`, `executor`, and `runtime`. There is one suite factory per surface:

| Surface | Suite factory |
| ------- | ------------- |
| CLI | `createLatticeCliSuite` |
| AI tools | `createLatticeToolSuite` |
| MCP | `createLatticeMcpSuite` |
| HTTP | `createLatticeRouteSuite` |

Each takes `apps: LatticeMountedApp[]`, where:

```typescript
interface LatticeMountedApp {
  namespace: string;          // unique, identifier-safe (e.g. "books")
  registry: ServiceRegistry;
  executor: ServiceExecutor;
  runtime: LatticeRuntime;
  getUserContext?: () => Promise<ServiceUserContext>;  // per-app; falls back to suite default
  filter?: (action: ApiServiceAction) => boolean;      // per-app action filter
}
```

```typescript
import { createLatticeCliSuite } from '@the-lattice-way/service-composer';

const cli = createLatticeCliSuite({
  apps: [
    { namespace: 'books',   registry: booksReg,   executor: booksExec,   runtime: booksRt },
    { namespace: 'catalog', registry: catalogReg, executor: catalogExec, runtime: catalogRt },
  ],
});
// books:config:get, catalog:manifests:list, ...
```

The namespace is woven into each surface's naming:

- **CLI**: `namespace:command` (e.g. `books:config:get`)
- **MCP / AI**: `namespace_action` (e.g. `books_config_get`)
- **HTTP**: `/<basePath>/<namespace>/...` (e.g. `/api/lattice/books/config/get`)

A single app is simply a suite of one; the single-app adapters above are unchanged and remain the direct path. The composer depends on `lattice-core` plus the four service adapters.

---

## Best Practices

### Action Design

1. **Single Responsibility** — Each action does one thing well
2. **Idempotent When Possible** — Same params should produce same result
3. **Clear Naming** — Use verb-noun: `listUsers`, `createOrder`, `deleteProduct`
4. **Validate Early** — Use params schema for input validation
5. **Emit Events** — Notify other capabilities of significant changes

### Access Control

1. **Principle of Least Privilege** — Start with minimal access, expand as needed
2. **Prefer Scopes** — Use scope hierarchy for coarse access
3. **Use Conditions Sparingly** — Only for fine-grained requirements
4. **Document Requirements** — Make access rules clear in descriptions

### AI Integration

1. **Mark Read-Only** — Set `readOnly: true` for safe actions
2. **Require Confirmation** — Use `requiresConfirmation: true` for destructive operations
3. **Provide Hints** — Help AI understand when to use each action
4. **Include Examples** — Few-shot examples improve AI accuracy

### Event Handling

1. **Namespace Events** — Use `capability:action` format: `user:created`
2. **Include Context** — Pass relevant IDs and data in payloads
3. **Keep Payloads Small** — Don't send entire objects, just identifiers
4. **Document Events** — Declare emitted events in manifest

### Configuration

1. **Use Settings** — Store configurable values in capability settings
2. **Support Overrides** — Allow tenant/user-level configuration
3. **Provide Defaults** — Always have sensible default values

---

## Further Reading

- [Lattice AI Implementation Guide](./lattice-ai-implementation-guide.md) — Detailed prompt for AI assistants
- [Lattice Framework Overview](./lattice-framework.md) — High-level concepts
- [Lattice Specification](./lattice-spec.md) — Technical specification
- [Framework Primitives](./lattice-primitives.md) — Set up locks, LLM, gates, connections, schedules, subscriptions and more
- [CHANGELOG](https://github.com/noven-prime/the-lattice-way/blob/main/packages/lattice-core/CHANGELOG.md) — Release notes

---

## Framework Primitives (summary)

Lattice has eight opt-in framework primitives. Full code examples are in [lattice-primitives.md](./lattice-primitives.md).

### Locks — mutual exclusion

```ts
await this.locks.withLock('job-runner:user-42', async () => {
  // exclusive work
}, { ttlSec: 60 });
```

- `InMemoryLockHandler` (default), `PrismaLockHandler`, `RedisLockHandler` (`@the-lattice-way/locks-redis`).

### LLM — provider-agnostic chat

```ts
const res = await this.llm.chat({
  tier: 'balanced',
  system: 'You are helpful.',
  userMessage: 'Summarize this report.',
});
```

- `@the-lattice-way/llm` comes with `lattice-core`; install an adapter package (Anthropic / OpenAI / Bedrock).
- Middleware pipeline: retry, cache, audit-pre/post, observability, budget, prompt-caching, tier-gate.

### Gates — pre-action validation

```ts
action('placeOrder')
  .gates(['risk:validate', 'kill-switch:not-engaged'])
  .execute(async (params, ctx) => { /* ... */ });
```

- Register gates against `runtime.gates` / `registry.gates`.
- Hono, MCP, CLI adapters evaluate gates before `execute`. `GateError` → HTTP 422.

### Connections — encrypted user credentials

```ts
const conn = await this.connections.create({
  userId: 'u-1',
  type: 'broker',
  providerId: 'alpaca',
  credentials: { apiKey, apiSecret },
});
```

- AES-256-GCM at rest via `AesGcmCredentialEncryption`.

### Schedules — declared on manifest

```ts
definition.schedules = [
  { id: 'daily-scan', cron: '0 6 * * 1-5', handler: 'runDailyScan', scope: 'user' },
];
```

- `ScheduleRunner` fans out across `registry.getScopeInstances('user')`, applies feature/tier gates, acquires locks, invokes handlers, records run state.

### Subscriptions — external-condition pub/sub

```ts
const sub = await this.subscriptions.subscribe({
  subscriberId: 'agent-42',
  capabilityId: 'alerts',
  target: 'AAPL',
  condition: { type: 'price-threshold', op: 'gte', value: 200 },
  delivery: { mode: 'edge' },
  expiration: { type: 'never' },
});
```

- Delivery modes: `once` / `edge` / `level` / `interval` / `throttled`.
- Applications register `SubscriptionDataSource` + `SubscriptionEvaluator` per condition type.

### Agent Dispatcher — LLM tool-use loop

Composes `registry.llm` + `registry.locks` to drive entity-scoped agent loops with bounded rounds and structured journaling.

### Test Registry

```ts
import { createTestRegistry } from '@the-lattice-way/testing';
const { registry, llmAdapter } = await createTestRegistry();
llmAdapter.queueResponse({ text: 'scripted reply' });
```

---

*Lattice is maintained by Noven Prime LLC and released under the Apache License 2.0.*
