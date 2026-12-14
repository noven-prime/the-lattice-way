# Lattice Framework Specification

> **Owner:** Noven Prime LLC
>
> **Version:** v0.1.0, the first release — 20 published `@the-lattice-way/*` packages, versioned together. It includes the framework primitives summarized first below, the core surface described after them, and the service adapters and multi-app [service composer](#service-adapters-and-composition).

## Framework Primitives (read first)

Eight opt-in primitives sit on top of the core registry: Locks, LLM router, Gates, Connections, Schedules, Subscriptions, Agent Dispatcher, and Test Registry. They are summarized here and shown with examples in [lattice-primitives.md](./lattice-primitives.md). The sections after this one describe the core surface.

### Registry

```ts
class LatticeRegistry {
  readonly locks: LockManager;                    // always present (InMemory default)
  readonly llm: LlmRouter | null;                 // configured via config.llm
  readonly gates: GateRegistry;                   // always present, empty
  readonly connections: ConnectionManager | null; // configured via config.connections
  readonly schedules: ScheduleRunner | null;      // configured via config.schedules
  readonly subscriptions: SubscriptionBus | null; // configured via config.subscriptions

  getScopeInstances(type: string): ScopeContext[];
  streamScopeInstances(type: string, batchSize?: number): AsyncIterable<ScopeContext[]>;
}
```

### LatticeConfig

```ts
interface LatticeConfig {
  // ... existing fields

  locks?: { handler: LockHandler };
  llm?: LlmRouter;                  // import from @the-lattice-way/llm
  connections?: {
    storage: ConnectionStorage;
    encryption: CredentialEncryption;
  };
  schedules?: ScheduleRunnerConfig;
  subscriptions?: SubscriptionBus;  // import from @the-lattice-way/subscriptions
}
```

### LatticeService getters

```ts
abstract class LatticeService<T> {
  // ...core getters, plus:
  protected get locks(): LockManager;              // always available
  protected get llm(): LlmRouter;                  // throws if not configured
  protected get connections(): ConnectionManager;  // throws if not configured
  protected get subscriptions(): SubscriptionBus;  // throws if not configured
}
```

### Action / Capability definition fields

```ts
interface ActionDefinition {
  // ... existing fields
  gates?: string[];  // Resolved by runtime.gates / registry.gates before execute
}

interface LatticeCapabilityDefinition {
  // ... existing fields
  schedules?: ScheduleDefinition[];
}
```

### Companion packages

| Package                              | Purpose                                             |
| ------------------------------------ | --------------------------------------------------- |
| `@the-lattice-way/llm`           | Provider-agnostic LLM router + middleware           |
| `@the-lattice-way/llm-anthropic` | Anthropic Claude adapter                            |
| `@the-lattice-way/llm-openai`    | OpenAI adapter                                      |
| `@the-lattice-way/llm-bedrock`   | AWS Bedrock adapter                                 |
| `@the-lattice-way/subscriptions` | External-condition pub/sub                          |
| `@the-lattice-way/locks-redis`   | Redis-backed lock handler                           |
| `@the-lattice-way/testing`       | Test utilities (StubLlmAdapter, createTestRegistry) |

The service adapters and composer are documented in [Service Adapters and Composition](#service-adapters-and-composition):

| Package                                       | Purpose                                            |
| --------------------------------------------- | -------------------------------------------------- |
| `@the-lattice-way/service-cli-adapter`    | Expose one app's actions as a CLI                  |
| `@the-lattice-way/service-ai-adapter`     | Expose one app's actions as AI tools               |
| `@the-lattice-way/service-mcp-adapter`    | Expose one app's actions as an MCP server          |
| `@the-lattice-way/service-hono-adapter`   | Expose one app's actions as Hono HTTP routes       |
| `@the-lattice-way/service-composer`       | Compose multiple apps into one surface (namespaced) |

### Prisma models

- `lattice_lock` — distributed locks
- `lattice_llm_call` — LLM call audit
- `lattice_connection` — user credentials (encrypted at rest)
- `lattice_schedule_state` — per-scope schedule enable/last-run
- `lattice_subscription` — external-condition subscriptions

Persistence packages (`lattice-persistence-local`, `-azure-sql`, `-azure-storage`) provide matching storage-handler variants for each.

### Internal notes

- `LatticeService` keeps its event-bus unsubscribe handles in a private `eventUnsubscribes` array, so the `subscriptions` identifier is free for the SubscriptionBus getter. This is internal and does not affect subclass authors.
- `ScopeManager` provides `getInstancesByType` and `streamInstancesByType`. The implementation is in-memory; DB-backed enumeration at very large scale would need a pluggable provider.
- `LatticeRuntime` exposes `gates: GateRegistry` so adapters (Hono, MCP, CLI) that only have a runtime reference can still evaluate gates.

---

## Overview

Lattice is a capability framework for distributed applications. It provides a structured pattern for building self-contained, reusable capabilities that can be composed into applications.

### Core Principles

| Principle            | Description                                                               |
| -------------------- | ------------------------------------------------------------------------- |
| Self-contained       | Capabilities own their logic, UI, data, and events                        |
| Registry-mediated    | All access goes through the registry for RBAC, scope, and feature control |
| Scope-aware          | Settings, features, and data cascade through hierarchical scopes          |
| Graceful degradation | Optional dependencies don't break functionality                           |
| Dual output          | Same codebase produces UI and headless packages                           |

---

## Architecture

### Hierarchy

```
Business Domain
  └── Application
        └── Functional Area (e.g., "Dashboard", "Settings")
              └── Capability (cross-cutting, reusable)
                    └── Feature (atomic, RBAC-controlled)
```

### Component Flow

```
Definition (static metadata, schemas)
       ↓
Service (extends LatticeService, owns state/logic)
       ↓
Registry (orchestrates access, scope, events, data)
       ↓
Consumers (UI via controller, API via Hono, Agents via tools)
```

---

## Package Structure

```
packages/
  ├── @the-lattice-way/core/           # The framework
  │     ├── src/
  │     │     ├── registry/
  │     │     │     ├── registry.ts
  │     │     │     ├── scope-manager.ts
  │     │     │     ├── settings-manager.ts
  │     │     │     ├── event-bus.ts
  │     │     │     └── handler-resolver.ts
  │     │     ├── service/
  │     │     │     └── lattice-service.ts
  │     │     ├── data/
  │     │     │     ├── types.ts
  │     │     │     ├── data-manager.ts
  │     │     │     ├── data-context.ts
  │     │     │     └── handlers/
  │     │     │           └── prisma-handler.ts
  │     │     ├── api/
  │     │     │     └── handlers/
  │     │     │           └── hono-handler.ts
  │     │     ├── react/
  │     │     │     ├── controller.ts
  │     │     │     ├── provider.tsx
  │     │     │     └── hooks.ts
  │     │     ├── types/
  │     │     │     ├── definition.ts
  │     │     │     ├── context.ts
  │     │     │     └── index.ts
  │     │     ├── headless.ts          # Headless entry
  │     │     └── index.ts             # Full entry (UI + core)
  │     └── package.json
  │
  └── @your-app/capabilities/          # App-specific capabilities
        └── accounting-integrations/
              ├── src/
              │     ├── types.ts          ← TypeScript type definitions
              │     ├── service.ts        ← Business logic service class
              │     ├── manifest.ts       ← Capability manifest (canonical)
              │     ├── ui/
              │     │     ├── components/
              │     │     ├── hooks/
              │     │     └── index.ts
              │     ├── headless.ts
              │     └── index.ts
              └── package.json
```

### Package Exports

```json
{
  "name": "@the-lattice-way/core",
  "exports": {
    ".": {
      "import": "./dist/index.mjs",
      "require": "./dist/index.cjs",
      "types": "./dist/index.d.ts"
    },
    "./headless": {
      "import": "./dist/headless.mjs",
      "require": "./dist/headless.cjs",
      "types": "./dist/headless.d.ts"
    }
  },
  "peerDependencies": {
    "react": "^18.0.0"
  },
  "peerDependenciesMeta": {
    "react": { "optional": true }
  }
}
```

---

## Type Definitions

### Capability Definition

```typescript
interface LatticeCapabilityDefinition {
  // Identity
  id: string;
  name: string;
  displayName: string;
  description: string;
  version: string;
  
  // Categorization
  category?: string;
  icon?: string;
  tags?: string[];
  
  // Flags
  isCore?: boolean;
  defaultEnabled?: boolean;
  
  // Dependencies
  dependencies?: DependencyDefinition;
  
  // Settings
  settings?: SettingDefinition[];
  
  // Features
  features: FeatureDefinition[];
  
  // Events
  events?: EventDefinitions;
  
  // AI
  ai?: CapabilityAIDefinition;
  
  // Data
  data?: CapabilityDataSchema;
}
```

### Capability Documentation

On `CapabilityManifest`, the optional `docs` field provides structured user-facing documentation:

```typescript
interface CapabilityDocs {
  summary: string;
  sections?: DocSection[];
  actionDocs?: Record<string, ActionDoc>;
  tips?: ContextualTip[];
  relatedCapabilities?: string[];
}

interface DocSection {
  id: string;
  title: string;
  content: string;
  requires?: AccessRequirement;
}

interface ActionDoc {
  help: string;
  examples?: string[];
  warnings?: string[];
}

interface ContextualTip {
  trigger: string;
  content: string;
}
```

### Dependencies

```typescript
interface DependencyDefinition {
  required?: string[];
  optional?: string[];
}
```

### Settings

```typescript
interface SettingDefinition {
  key: string;
  type: SettingType;
  displayName: string;
  description?: string;
  default: unknown;
  validation?: SettingValidation;
  scope?: SettingScopeConfig;
}

type SettingType = 'string' | 'number' | 'boolean' | 'select' | 'multiselect' | 'json';

interface SettingValidation {
  required?: boolean;
  min?: number;
  max?: number;
  pattern?: string;
  options?: SettingOption[];
  custom?: string;
}

interface SettingOption {
  value: string | number;
  label: string;
}

interface SettingScopeConfig {
  allowOverride?: boolean;
  minScope?: string;
}
```

### Features

```typescript
interface FeatureDefinition {
  id: string;
  name: string;
  displayName: string;
  description?: string;
  defaultEnabled?: boolean;
  permissions: string[];
  settings?: SettingDefinition[];
  ai?: FeatureAIDefinition;
  requires?: FeatureRequirements;
}
```

### AI Tooling

```typescript
interface CapabilityAIDefinition {
  hasTooling: boolean;
  defaultEnabled?: boolean;
  tools?: ToolDefinition[];
}

interface FeatureAIDefinition {
  hasTooling: boolean;
  defaultEnabled?: boolean;
  tools?: ToolDefinition[];
}

interface ToolDefinition {
  id: string;
  name: string;
  description: string;
  parameters?: ToolParameterDefinition[];
  response?: ToolResponseDefinition;
  handler: string;  // Method name, resolved via handler map
  permissions?: ToolPermissions;
}

interface ToolParameterDefinition {
  name: string;
  type: 'string' | 'number' | 'boolean' | 'object' | 'array';
  description: string;
  required?: boolean;
  default?: unknown;
  schema?: Record<string, unknown>;
}

interface ToolResponseDefinition {
  type: 'string' | 'number' | 'boolean' | 'object' | 'array';
  description?: string;
  schema?: Record<string, unknown>;
}

type ToolPermissions =
  | string[]
  | { mode: 'extend'; add: string[] }
  | { mode: 'restrict'; only: string[] };
```

### Events

```typescript
interface EventDefinitions {
  broadcasts?: BroadcastEventDefinition[];
  requests?: RequestEventDefinition[];
}

interface BroadcastEventDefinition {
  id: string;
  description: string;
  payload: EventPayloadSchema;
  scope?: 'required' | 'optional';
}

interface RequestEventDefinition {
  id: string;
  description: string;
  payload: EventPayloadSchema;
  response: EventPayloadSchema;
  scope?: 'required' | 'optional';
  direction?: 'inbound' | 'outbound' | 'both';
  target?: string;
}

interface EventPayloadSchema {
  type: 'object';
  properties: Record<string, PropertySchema>;
  required?: string[];
}
```

### Data Schema

```typescript
interface CapabilityDataSchema {
  version: string;
  models: ModelDefinition[];
  indexes?: IndexDefinition[];
  seeders?: string[];
}

interface ModelDefinition {
  name: string;
  fields: FieldDefinition[];
  relations?: RelationDefinition[];
  scoped?: boolean;  // Auto-adds scopeType, scopeId fields
}

interface FieldDefinition {
  name: string;
  type: FieldType;
  required?: boolean;
  unique?: boolean;
  default?: unknown;
  list?: boolean;
}

type FieldType = 'string' | 'number' | 'boolean' | 'datetime' | 'json' | 'reference';

interface RelationDefinition {
  name: string;
  model: string;
  field: string;
  type: 'one' | 'many';
}

interface IndexDefinition {
  fields: string[];
  unique?: boolean;
}
```

### Context

```typescript
interface ScopeContext {
  type: string;
  id: string;
}

interface ExecutionContext {
  scope: ScopeContext;
  permissions: string[];
  userId: string;
  surface?: string;
  experience?: string;
  isAgentInvocation?: boolean;
}

interface CapabilityEvent<T = unknown> {
  capability: string;
  event: string;
  payload: T;
  scope: ScopeContext;
  timestamp: number;
}

interface ResolvedTool {
  capability: string;
  feature: string | null;
  tool: ToolDefinition;
  handler: HandlerFunction;
}
```

---

## LatticeService

Base class for all capability services.

```typescript
abstract class LatticeService<
  TDefinition extends LatticeCapabilityDefinition = LatticeCapabilityDefinition
> {
  abstract readonly definition: TDefinition;
  abstract readonly handlers: HandlerMap<TDefinition>;

  protected registry: LatticeRegistry;
  protected data: DataContext<TDefinition>;
  protected state: CapabilityState;

  // Lifecycle
  abstract initialize(): Promise<void>;
  abstract cleanup(): Promise<void>;

  // State
  protected setState(partial: Partial<CapabilityState>): void;
  getState(): Readonly<CapabilityState>;
  isReady(): boolean;

  // Context
  protected getContext(): ExecutionContext;
  protected getScope(): ScopeContext;
  protected getPermissions(): string[];
  protected getUserId(): string | undefined;

  // Settings
  getSetting<T>(key: string): T;
  getFeatureSetting<T>(featureId: string, key: string): T;

  // Features
  hasFeature(featureId: string): boolean;
  isFeatureEnabled(featureId: string): boolean;
  canAccessFeature(featureId: string): boolean;
  isFeatureAvailable(featureId: string): FeatureAvailability;
  getFeature(featureId: string): FeatureDefinition | undefined;

  // Events
  protected emit(event: string, payload: unknown): void;
  protected onEvent(subscription: EventSubscription): Unsubscribe;
  protected handleRequest(requestId: string, handler: RequestHandler): void;
  protected request<T>(target: string, request: string, payload: unknown, options?: { fallback?: T; required?: boolean; timeout?: number }): Promise<T>;

  // Dependencies
  protected hasCapability(capabilityId: string): boolean;

  // AI
  getTools(): ToolDefinition[];
  isAiEnabled(): boolean;
  getHandler(name: string): HandlerFunction | undefined;
}
```

### Handler Map Pattern

Definitions stay serializable with string handler references. Services provide typed handler maps.

```typescript
// Definition uses strings
{ handler: 'syncTransactions' }

// Service maps with type safety
readonly handlers: HandlerMap<typeof definition> = {
  'syncTransactions': this.syncTransactions.bind(this),
  'getTransactions': this.getTransactions.bind(this)
};
```

---

## LatticeRegistry

Central orchestrator for all capabilities.

### Configuration

```typescript
interface LatticeConfig {
  /** Data layer configuration */
  data?: DataManagerConfig;
  /** Settings handler for persistent storage */
  settingsHandler?: SettingsHandler;
  /** Capability state handler for persistent storage */
  capabilityStateHandler?: CapabilityStateHandler;
  /** API configuration */
  api?: {
    basePath?: string;
    middleware?: unknown[];
  };
  /** Mount point configuration */
  mounts?: MountPointConfig[];
}
```

### Core API

```typescript
class LatticeRegistry {
  // Lifecycle
  register(service: LatticeService): void;
  initialize(): Promise<void>;
  cleanup(): Promise<void>;

  // Capability access
  hasCapability(id: string): boolean;
  getCapability<T extends LatticeService>(id: string): T;
  getCapabilityOrNull<T extends LatticeService>(id: string): T | null;
  getAllCapabilities(): LatticeService[];
  getAllDefinitions(): LatticeCapabilityDefinition[];

  // Context
  setContext(context: ExecutionContext): void;
  getContext(): ExecutionContext;
  hasContext(): boolean;
  clearContext(): void;

  // Scope
  registerScopeType(type: string, config: ScopeTypeConfig): void;
  registerScopeInstance(scope: ScopeContext, parentScope?: ScopeContext): void;
  getScopeAncestors(scope: ScopeContext): ScopeContext[];
  isScopeDescendant(ancestor: ScopeContext, descendant: ScopeContext): boolean;
  getChildScopeTypes(scopeType: string): string[];

  // Settings (sync - cache only; use the async methods with persistence)
  getSetting<T>(capabilityId: string, key: string, scope?: ScopeContext): T;
  setSetting(params: SetSettingParams): void;

  // Settings (async - supports persistence)
  getSettingAsync<T>(capabilityId: string, key: string, scope?: ScopeContext): Promise<ResolvedSetting<T>>;
  setSettingAsync(params: SetSettingParams): Promise<void>;
  deleteSettingAsync(capabilityId: string, key: string, scope: ScopeContext): Promise<boolean>;
  getAllSettings(capabilityId: string, scope: ScopeContext): Promise<Map<string, ResolvedSetting>>;

  // Features (sync)
  isFeatureEnabled(capabilityId: string, featureId: string, scope?: ScopeContext): boolean;
  canAccessFeature(capabilityId: string, featureId: string, permissions?: string[]): boolean;
  isFeatureAvailable(capabilityId: string, featureId: string, scope?: ScopeContext, permissions?: string[]): FeatureAvailability;
  getFeature(capabilityId: string, featureId: string): FeatureDefinition | undefined;

  // Feature State (async - supports persistence with hierarchy)
  getFeatureEnabledAsync(capabilityId: string, featureId: string, scope: ScopeContext): Promise<{
    isEnabled: boolean;
    disabledByParent?: boolean;
    disabledAtScope?: string;
  }>;
  setFeatureEnabledAsync(capabilityId: string, featureId: string, enabled: boolean, scope: ScopeContext): Promise<void>;
  getFeatureStatesAsync(capabilityId: string, scope: ScopeContext): Promise<Map<string, {
    isEnabled: boolean;
    disabledByParent?: boolean;
    disabledAtScope?: string;
  }>>;

  // Capability State (enabled modes with hierarchy)
  getCapabilityStateAsync(capabilityId: string, scope: ScopeContext): Promise<CapabilityEnabledState & {
    disabledByParent?: boolean;
    disabledAtScope?: string;
    selectiveAtScope?: string;
  }>;
  setCapabilityStateAsync(capabilityId: string, state: Partial<CapabilityEnabledState>, scope: ScopeContext): Promise<void>;
  setCapabilityEnabledAsync(capabilityId: string, enabled: boolean, scope: ScopeContext): Promise<void>;
  setCapabilityAiEnabledAsync(capabilityId: string, enabled: boolean, scope: ScopeContext): Promise<void>;
  setSelectedScopes(capabilityId: string, scope: ScopeContext, selectedScopes: SelectedScope[]): Promise<void>;

  // Events
  events: EventBus;

  // AI Tools
  getAvailableTools(scope?: ScopeContext, permissions?: string[]): ResolvedTool[];
  isAiEnabled(capabilityId: string, featureId: string | null, scope?: ScopeContext): boolean;
  getTools(): Array<{ id: string; name: string; description: string; capabilityId: string; featureId: string | null; parameters: unknown; permissions: unknown }>;
  executeTool(capabilityId: string, toolId: string, params: Record<string, unknown>, context: { userId?: string; tenantId?: string; permissions?: string[] }): Promise<unknown>;

  // Data
  data: DataManager;

  // API
  getApiBasePath(): string;
  getCapabilities(): Array<{ definition: LatticeCapabilityDefinition; getSetting: <T>(key: string) => T }>;
}
```

---

## Scope System

Hierarchical scope with cascading settings and locks.

### Registration

```typescript
// Register scope types with hierarchy
registry.registerScopeType('root', { level: 0 });
registry.registerScopeType('org', { parent: 'root', level: 1 });
registry.registerScopeType('team', { parent: 'org', level: 2 });
registry.registerScopeType('user', { parent: 'team', level: 3 });

// Register scope instances
registry.registerScopeInstance({ type: 'org', id: 'org-123' });
registry.registerScopeInstance(
  { type: 'team', id: 'team-456' },
  { type: 'org', id: 'org-123' }  // parent
);
```

### Settings Resolution

```
Request setting for user scope
       ↓
Check user scope for value → found? return
       ↓
Check team scope for value → found? return
       ↓
Check org scope for value → found? return
       ↓
Return default from definition
```

### Locking

```typescript
registry.setSetting({
  capabilityId: 'api-management',
  key: 'rateLimit',
  scope: { type: 'org', id: 'org-123' },
  value: 1000,
  locked: true  // Children cannot override
});
```

---

## Capability State Management

Capabilities support three enabled modes for granular control over availability.

### Enabled Modes

| Mode        | Description                                                       |
| ----------- | ----------------------------------------------------------------- |
| `enabled`   | Capability is enabled for this scope and all child scopes         |
| `selective` | Capability is enabled ONLY for specifically selected child scopes |
| `disabled`  | Capability is disabled for this scope and all child scopes        |

### Types

```typescript
type CapabilityEnabledMode = 'enabled' | 'selective' | 'disabled';

interface SelectedScope {
  type: string;   // e.g., 'account', 'tenant'
  id: string;
  name?: string;  // Display name for UI
}

interface CapabilityEnabledState {
  isEnabled: boolean;           // Derived from enabledMode (convenience)
  isAiEnabled: boolean;
  enabledMode: CapabilityEnabledMode;
  selectedScopes?: SelectedScope[];
  disabledByParent?: boolean;   // True if disabled at ancestor scope
  disabledAtScope?: string;     // Which ancestor disabled it
  selectiveAtScope?: string;    // Which ancestor has selective mode
}
```

### CapabilityStateHandler Interface

Persistence is handled via a pluggable handler:

```typescript
interface CapabilityStateHandler {
  // Capability state
  getCapabilityState(capabilityId: string, scope: ScopeContext): Promise<CapabilityEnabledState | null>;
  setCapabilityState(capabilityId: string, scope: ScopeContext, state: Partial<CapabilityEnabledState>): Promise<void>;

  // Feature state
  getFeatureState(capabilityId: string, featureId: string, scope: ScopeContext): Promise<boolean | null>;
  setFeatureState(capabilityId: string, featureId: string, scope: ScopeContext, enabled: boolean): Promise<void>;
  getAllFeatureStates(capabilityId: string, scope: ScopeContext): Promise<Map<string, boolean>>;

  // Scope selection (for selective mode)
  getSelectedScopes(capabilityId: string, scope: ScopeContext): Promise<SelectedScope[]>;
  setSelectedScopes(capabilityId: string, scope: ScopeContext, selectedScopes: SelectedScope[]): Promise<void>;
  addSelectedScope(capabilityId: string, scope: ScopeContext, childScope: SelectedScope): Promise<void>;
  removeSelectedScope(capabilityId: string, scope: ScopeContext, childScopeType: string, childScopeId: string): Promise<void>;
}
```

### Built-in Handlers

```typescript
// Prisma-based persistence
import { PrismaCapabilityStateHandler } from '@the-lattice-way/core/headless';

const handler = new PrismaCapabilityStateHandler({
  client: prisma,
  capabilityStateModelName: 'lattice_capability_state',
  featureStateModelName: 'lattice_feature_state',
  scopeSelectionModelName: 'lattice_capability_scope_selection'
});

// In-memory for testing
import { InMemoryCapabilityStateHandler } from '@the-lattice-way/core/headless';

const testHandler = new InMemoryCapabilityStateHandler();
```

### Database Schema (Prisma)

```prisma
model lattice_capability_state {
  id           String   @id @default(uuid())
  capabilityId String
  scopeType    String
  scopeId      String
  enabledMode  String   @default("enabled")  // 'enabled' | 'selective' | 'disabled'
  isEnabled    Boolean  @default(true)       // Derived from enabledMode
  isAiEnabled  Boolean  @default(false)
  createdAt    DateTime @default(now())
  updatedAt    DateTime @updatedAt

  scopeSelections lattice_capability_scope_selection[]

  @@unique([capabilityId, scopeType, scopeId])
}

model lattice_capability_scope_selection {
  id                String   @id @default(uuid())
  capabilityStateId String
  childScopeType    String
  childScopeId      String
  childScopeName    String?
  createdAt         DateTime @default(now())

  capabilityState   lattice_capability_state @relation(fields: [capabilityStateId], references: [id], onDelete: Cascade)

  @@unique([capabilityStateId, childScopeType, childScopeId])
}
```

### Usage Examples

```typescript
// Enable capability for all child scopes
await registry.setCapabilityStateAsync('tenant-management', { enabledMode: 'enabled' }, rootScope);

// Disable capability entirely
await registry.setCapabilityStateAsync('tenant-management', { enabledMode: 'disabled' }, rootScope);

// Enable for specific accounts only (selective mode)
await registry.setCapabilityStateAsync('tenant-management', {
  enabledMode: 'selective',
  selectedScopes: [
    { type: 'account', id: 'acc-123', name: 'Beta Account' },
    { type: 'account', id: 'acc-456', name: 'Test Account' }
  ]
}, rootScope);

// Get capability state with inheritance info
const state = await registry.getCapabilityStateAsync('tenant-management', accountScope);
if (state.disabledByParent) {
  console.log(`Disabled at ${state.disabledAtScope} scope`);
}

// Update selected scopes
await registry.setSelectedScopes('tenant-management', rootScope, [
  { type: 'account', id: 'acc-789', name: 'New Beta Account' }
]);

// Get child scope types for selection UI
const childTypes = registry.getChildScopeTypes('root'); // ['account']
const childTypes2 = registry.getChildScopeTypes('account'); // ['tenant']
```

### Selective Mode Behavior

1. When a capability is set to `selective` at a scope:
   - Only explicitly selected child scopes have the capability enabled
   - Non-selected child scopes see `disabledByParent: true`
   - Child scopes cannot override this (they inherit the selective restriction)
2. Scope selection UI typically shows:
   - Modal with searchable list of child scopes
   - Checkboxes for selection
   - Pills display showing selected scopes with edit capability
3. State inheritance flows down the scope hierarchy:

   ```
   root (selective: [acc-123])
     └── acc-123 (enabled - selected)
     │     └── tenant-A (enabled - inherits from parent)
     └── acc-456 (disabled by parent)
           └── tenant-B (disabled by parent)
   ```

---

## Event Bus

Fire-and-forget broadcasts plus request/response pattern.

### Broadcast

```typescript
// Emit
registry.events.emit({
  capability: 'accounting-integrations',
  event: 'transaction-synced',
  payload: { transactionId: '...', count: 50 }
});

// Subscribe
registry.events.on({
  capability: 'accounting-integrations',
  event: 'transaction-synced',
  handler: async (event) => { /* react */ },
  optional: true  // Don't error if capability missing
});

// Wildcard
registry.events.on({
  capability: '*',
  event: '*',
  handler: async (event) => { /* audit log */ }
});
```

### Request/Response

```typescript
// Request data from another capability
const result = await registry.events.request<{ transactions: Transaction[] }>({
  target: 'accounting-integrations',
  request: 'get-transactions',
  payload: { dateRange: { from: '2024-01-01', to: '2024-01-31' } },
  timeout: 5000
});

// Handle requests
registry.events.handle(
  'accounting-integrations',
  'get-transactions',
  async (payload, context) => {
    return { transactions: await fetchTransactions(payload) };
  }
);
```

---

## Data Layer

Abstracted via handlers. Built-in Prisma support.

### DataHandler Interface

```typescript
interface DataHandler {
  id: string;

  initialize(schemas: CapabilityDataSchema[]): Promise<void>;
  cleanup(): Promise<void>;

  provision(schema: CapabilityDataSchema): Promise<void>;
  migrate(schema: CapabilityDataSchema, version: string): Promise<void>;

  create<T>(params: CreateParams): Promise<T>;
  findOne<T>(params: FindOneParams): Promise<T | null>;
  findMany<T>(params: FindManyParams): Promise<T[]>;
  update<T>(params: UpdateParams): Promise<T>;
  delete(params: DeleteParams): Promise<void>;

  transaction<T>(fn: (tx: TransactionContext) => Promise<T>): Promise<T>;
  raw<T>(query: unknown): Promise<T>;
}
```

### DataContext in Services

```typescript
class AccountingIntegrationsService extends LatticeService<typeof definition> {
  async createConnection(provider: string): Promise<Connection> {
    // Auto-scoped to current context
    return this.data.create<Connection>('Connection', {
      id: crypto.randomUUID(),
      provider,
      status: 'pending',
      createdAt: new Date()
    });
  }

  async getTransactions(connectionId: string): Promise<Transaction[]> {
    return this.data.findMany<Transaction>('Transaction', {
      where: { connectionId },
      orderBy: { transactionDate: 'desc' }
    });
  }
}
```

### Multiple Handlers

```typescript
const registry = new LatticeRegistry({
  data: {
    defaultHandler: 'prisma',
    handlers: [
      new PrismaDataHandler({ tablePrefix: 'lattice_' }),
      new CustomHandler()
    ],
    handlerMapping: {
      'special-capability': 'custom'  // Route to specific handler
    }
  }
});
```

---

## API Layer

Auto-generated Hono routes.

### Configuration

```typescript
const registry = new LatticeRegistry({
  api: {
    basePath: '/api/lattice',
    middleware: [authMiddleware]
  }
});

app.route('/', registry.api);
```

### Generated Routes

```
GET    /api/lattice/tools                     # List available AI tools
POST   /api/lattice/tools/:capability/:toolId # Execute tool

GET    /api/lattice/:capability/data/:model   # List
GET    /api/lattice/:capability/data/:model/:id
POST   /api/lattice/:capability/data/:model
PATCH  /api/lattice/:capability/data/:model/:id
DELETE /api/lattice/:capability/data/:model/:id

POST   /api/lattice/:capability/requests/:requestId  # Event requests
```

---

## React Integration

Controller pattern with self-contained components.

### LatticeController

```typescript
class LatticeController {
  constructor(registry: LatticeRegistry);

  subscribe(listener: () => void): () => void;
  getRegistry(): LatticeRegistry;
  getCapability<T extends LatticeService>(id: string): T | null;
  isFeatureAvailable(capabilityId: string, featureId: string): FeatureAvailability;
  getSetting<T>(capabilityId: string, key: string): T;
  setContext(context: ExecutionContext): void;
}
```

### Provider

```typescript
function LatticeProvider({ 
  controller, 
  children 
}: { 
  controller: LatticeController; 
  children: React.ReactNode;
}): JSX.Element;

function useLatticeController(): LatticeController;
```

### Self-Contained Components

Components handle their own availability checks:

```typescript
// Capability component
export function TransactionWidget({ fallback = null }: { fallback?: React.ReactNode }) {
  const controller = useLatticeController();
  
  const availability = controller.isFeatureAvailable(
    'accounting-integrations',
    'view-balance'
  );

  if (!availability.available) return <>{fallback}</>;

  return <TransactionWidgetInner />;
}

// Usage in functional area - just works
function DashboardPage() {
  return (
    <div>
      <TransactionWidget />
      <QuickReportsPanel fallback={<UpgradePrompt />} />
    </div>
  );
}
```

---

## Example Capability

### Definition

```typescript
// accounting-integrations/definition.ts
import type { LatticeCapabilityDefinition } from '@the-lattice-way/core';

export const definition: LatticeCapabilityDefinition = {
  id: 'accounting-integrations',
  name: 'accountingIntegrations',
  displayName: 'Accounting Integrations',
  description: 'Connect and sync with external accounting systems',
  version: '1.0.0',
  category: 'integrations',
  icon: 'calculator',

  dependencies: {
    optional: ['notifications', 'reporting']
  },

  settings: [
    {
      key: 'syncBatchSize',
      type: 'number',
      displayName: 'Sync Batch Size',
      default: 100,
      validation: { min: 10, max: 1000 }
    }
  ],

  features: [
    {
      id: 'view-balance',
      name: 'viewBalance',
      displayName: 'View Balance',
      permissions: ['accounting:read'],
      settings: [
        {
          key: 'widgetRefreshInterval',
          type: 'number',
          displayName: 'Refresh Interval',
          default: 30000
        }
      ]
    },
    {
      id: 'sync-transactions',
      name: 'syncTransactions',
      displayName: 'Sync Transactions',
      permissions: ['accounting:read', 'accounting:write'],
      ai: {
        hasTooling: true,
        tools: [
          {
            id: 'trigger-sync',
            name: 'Trigger Sync',
            description: 'Manually trigger a transaction sync',
            parameters: [
              { name: 'accountId', type: 'string', required: true, description: 'Account to sync' }
            ],
            handler: 'syncTransactions'
          }
        ]
      }
    }
  ],

  events: {
    broadcasts: [
      {
        id: 'transaction-synced',
        description: 'Fired when transactions are synced',
        payload: {
          type: 'object',
          properties: {
            connectionId: { type: 'string' },
            count: { type: 'number' }
          },
          required: ['connectionId', 'count']
        },
        scope: 'required'
      }
    ],
    requests: [
      {
        id: 'get-transactions',
        description: 'Retrieve transactions for a date range',
        payload: {
          type: 'object',
          properties: {
            accountId: { type: 'string' },
            dateRange: { type: 'object' }
          },
          required: ['accountId', 'dateRange']
        },
        response: {
          type: 'object',
          properties: {
            transactions: { type: 'array' }
          }
        },
        scope: 'required'
      }
    ]
  },

  data: {
    version: '1.0.0',
    models: [
      {
        name: 'Connection',
        scoped: true,
        fields: [
          { name: 'id', type: 'string', required: true, unique: true },
          { name: 'provider', type: 'string', required: true },
          { name: 'credentials', type: 'json', required: true },
          { name: 'status', type: 'string', default: 'pending' },
          { name: 'lastSyncAt', type: 'datetime' },
          { name: 'createdAt', type: 'datetime', required: true },
          { name: 'updatedAt', type: 'datetime', required: true }
        ]
      },
      {
        name: 'Transaction',
        scoped: true,
        fields: [
          { name: 'id', type: 'string', required: true, unique: true },
          { name: 'connectionId', type: 'reference', required: true },
          { name: 'externalId', type: 'string', required: true },
          { name: 'amount', type: 'number', required: true },
          { name: 'currency', type: 'string', required: true },
          { name: 'description', type: 'string' },
          { name: 'transactionDate', type: 'datetime', required: true },
          { name: 'syncedAt', type: 'datetime', required: true }
        ],
        relations: [
          { name: 'connection', model: 'Connection', field: 'connectionId', type: 'one' }
        ]
      }
    ],
    indexes: [
      { fields: ['connectionId', 'externalId'], unique: true }
    ]
  },

  ai: {
    hasTooling: true,
    tools: [
      {
        id: 'get-connection-status',
        name: 'Get Connection Status',
        description: 'Check status of accounting integration',
        handler: 'getConnectionStatus'
      }
    ]
  }
};
```

### Service

```typescript
// accounting-integrations/service.ts
import { LatticeService, HandlerMap, ExecutionContext } from '@the-lattice-way/core';
import { definition } from './definition';

export class AccountingIntegrationsService extends LatticeService<typeof definition> {
  readonly definition = definition;

  readonly handlers: HandlerMap<typeof definition> = {
    'getConnectionStatus': this.getConnectionStatus.bind(this),
    'syncTransactions': this.syncTransactions.bind(this),
    'get-transactions': this.getTransactions.bind(this)
  };

  async initialize(): Promise<void> {
    this.setState({ status: 'ready' });
  }

  async cleanup(): Promise<void> {
    this.setState({ status: 'disposed' });
  }

  async getConnectionStatus(): Promise<{ connected: boolean; provider: string | null }> {
    const connection = await this.data.findOne('Connection', { status: 'active' });
    return {
      connected: !!connection,
      provider: connection?.provider ?? null
    };
  }

  async syncTransactions(
    payload: { accountId: string },
    context: ExecutionContext
  ): Promise<{ syncedCount: number; status: string }> {
    const connection = await this.data.findOne('Connection', { id: payload.accountId });
    if (!connection) throw new Error('Connection not found');

    const batchSize = this.getSetting<number>('syncBatchSize');
    
    // Sync logic here...
    const syncedCount = 50;

    this.emit('transaction-synced', {
      connectionId: payload.accountId,
      count: syncedCount
    });

    return { syncedCount, status: 'complete' };
  }

  async getTransactions(
    payload: { accountId: string; dateRange: { from: string; to: string } },
    context: ExecutionContext
  ): Promise<{ transactions: unknown[] }> {
    const transactions = await this.data.findMany('Transaction', {
      where: { connectionId: payload.accountId },
      orderBy: { transactionDate: 'desc' }
    });
    return { transactions };
  }
}
```

### Package Exports

```typescript
// accounting-integrations/headless.ts
export * from './core';

// accounting-integrations/index.ts
export * from './core';
export * from './ui';
```

---

## Application Bootstrap

```typescript
import { Hono } from 'hono';
import { LatticeRegistry, PrismaDataHandler, LatticeController } from '@the-lattice-way/core';
import { AccountingIntegrationsService } from '@your-app/capabilities/accounting-integrations/headless';

// Create registry
const registry = new LatticeRegistry({
  data: {
    defaultHandler: 'prisma',
    handlers: [new PrismaDataHandler({ tablePrefix: 'lattice_' })]
  },
  api: { basePath: '/api/lattice' }
});

// Register scope hierarchy
registry.registerScopeType('root', { level: 0 });
registry.registerScopeType('org', { parent: 'root', level: 1 });
registry.registerScopeType('team', { parent: 'org', level: 2 });
registry.registerScopeType('user', { parent: 'team', level: 3 });

// Register capabilities
registry.register(new AccountingIntegrationsService());

// Initialize
await registry.initialize();

// Create Hono app
const app = new Hono();

// Auth middleware sets context
app.use('/api/*', async (c, next) => {
  const user = await authenticate(c);
  registry.setContext({
    scope: { type: 'org', id: user.orgId },
    permissions: user.permissions,
    userId: user.id
  });
  await next();
});

// Mount Lattice API
app.route('/', registry.api);

export default app;
```

### React App

```typescript
import { LatticeController, LatticeProvider } from '@the-lattice-way/core';
import { TransactionWidget } from '@your-app/capabilities/accounting-integrations';

const controller = new LatticeController(registry);

function App() {
  return (
    <LatticeProvider controller={controller}>
      <Dashboard />
    </LatticeProvider>
  );
}

function Dashboard() {
  return (
    <div>
      <TransactionWidget fallback={<UpgradePrompt />} />
    </div>
  );
}
```

---

## Key Decisions Summary

| Decision                        | Rationale                                             |
| ------------------------------- | ----------------------------------------------------- |
| Registry-mediated access        | Centralized RBAC, scope, feature control              |
| Cascading scope settings        | Flexible org → team → user overrides with locks       |
| Three-state capability modes    | Enabled/selective/disabled for beta testing & rollout |
| Event bus (broadcast + request) | Decoupled cross-capability communication              |
| Handler map pattern             | Serializable definitions + type-safe service binding  |
| DataHandler abstraction         | Swap storage backends, support multiple per app       |
| Dual package builds             | Same code serves UI and headless consumers            |
| Self-contained components       | Drop in and they work, handle own availability        |
| AI tooling as first-class       | Tools governed by same scope/RBAC as features         |

---

## Pages

Pages are first-class constructs that orchestrate capability compositions. They define how capabilities are arranged, configured, and accessed within specific routes or views.

### Page Definition

```typescript
interface PageDefinition {
  id: string;
  name: string;
  version: string;
  route?: string;
  access?: AccessRequirement;
  capabilities: PageCapabilityEntry[];
  settings?: PageSettingsSchema;
  variants?: PageVariant[];
  deployment?: PageDeployment;
  mounts?: PageMountRestriction;
}

interface PageCapabilityEntry {
  capabilityId: string;
  version?: string;
  region?: string;
  access?: AccessRequirement;
  features?: Record<string, boolean>;
  settings?: Record<string, unknown>;
  required?: boolean;
  priority?: number;
}
```

### definePage API

```typescript
import { definePage } from '@the-lattice-way/core';

export const dashboardPage = definePage({
  id: 'dashboard',
  name: 'Dashboard',
  version: '1.0.0',
  route: '/dashboard',

  access: {
    scopes: ['user', 'tenant-admin', 'account-admin', 'system-admin'],
  },

  capabilities: [
    {
      capabilityId: '@myorg/analytics',
      region: 'main',
      required: true,
      features: { 'advanced-charts': true },
    },
    {
      capabilityId: '@myorg/notifications',
      region: 'sidebar',
      required: false,
      priority: 1,
    },
  ],

  settings: {
    refreshInterval: 30000,
    layout: 'grid',
  },

  variants: [
    {
      id: 'beta',
      name: 'Beta Dashboard',
      rollout: { percentage: 10 },
      capabilities: [
        { capabilityId: '@myorg/new-analytics', region: 'main' },
      ],
    },
  ],
});
```

### Page Resolution

Pages are resolved through the PageResolver which:
1. Checks page-level access (if defined)
2. Checks mount restrictions (surfaces/experiences)
3. Selects variant (rollout → A/B → default)
4. Resolves each capability with layered access
5. Merges viewer/props with precedence
6. Returns effective composition (excluding inaccessible)

```typescript
const resolved = await runtime.resolvePage('dashboard', {
  userScope: 'tenant-admin',
  userId: 'user-123',
  attributes: { plan: 'enterprise' },
});

// Access resolved capabilities
resolved.capabilities.forEach(cap => {
  console.log(cap.capabilityId, cap.region, cap.isAccessible);
});
```

### Resolving Pages in React

Page hooks are not part of `@the-lattice-way/react`. Use `useLatticeContext()` to obtain the runtime and call `runtime.resolvePage()` directly:

```typescript
import { useMemo } from 'react';
import { useLatticeContext } from '@the-lattice-way/react';
import type { ResolvedPage } from '@the-lattice-way/core';

function DashboardPage() {
  const { runtime, userContext } = useLatticeContext();
  const page = useMemo<ResolvedPage | null>(
    () => runtime.resolvePage('dashboard', userContext),
    [runtime, userContext]
  );

  if (!page) return <Error message="Page unavailable" />;
  const settings = page.settings as DashboardSettings | undefined;

  return (
    <PageLayout settings={settings}>
      {page.composition.map((cap) => (
        <CapabilityRenderer
          key={cap.capabilityId}
          capability={cap}
          region={cap.region}
        />
      ))}
    </PageLayout>
  );
}
```

---

## CLI Tool (@the-lattice-way/cli)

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

### Registry commands

These inspect and operate the framework primitives on your application's registry. They need the registry, so your CLI entrypoint calls `setLatticeRegistryResolver()` (exported by `@the-lattice-way/cli`) before parsing:

```bash
lattice registry llm adapters                   # registered LLM adapters
lattice registry schedules list
lattice registry schedules fire daily-scan      # fire a schedule across all its scopes
lattice registry connections list user-42 broker
lattice registry subs list                      # active subscriptions
lattice registry gates list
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

The `config` and `capability` commands work on a local data directory only. They do not connect to a running Lattice service.

---

## Service Adapters and Composition

A Lattice application's capability actions are surfaced through **service adapters**. Each adapter wraps a single app — supplied as `{ registry, executor, runtime }` (a `ServiceRegistry`, a `ServiceExecutor`, and a `LatticeRuntime`) — and renders that app's actions in one surface's native shape. There is one adapter package per surface:

| Surface | Package | Factory | Returns |
| ------- | ------- | ------- | ------- |
| CLI | `@the-lattice-way/service-cli-adapter` | `createLatticeCli(config)` | `LatticeCli` |
| AI tools | `@the-lattice-way/service-ai-adapter` | `createLatticeTools(config)` | `LatticeTools` |
| MCP | `@the-lattice-way/service-mcp-adapter` | `createLatticeMcpServer(config)` | `LatticeMcpServer` |
| HTTP | `@the-lattice-way/service-hono-adapter` | `createLatticeRoutes(config)` | `Hono` |

```typescript
import { createLatticeCli } from '@the-lattice-way/service-cli-adapter';

const cli = createLatticeCli({ registry, executor, runtime });
```

### Multi-app composition (@the-lattice-way/service-composer)

The composer is the multi-app analogue of the single-app adapters: it federates **several apps into a single surface**, each mounted under its own namespace. It never merges registries — every app keeps its own `registry`, `executor`, and `runtime` and may live behind a different backend. There is one suite factory per surface, each accepting `apps: LatticeMountedApp[]`:

| Surface | Suite factory |
| ------- | ------------- |
| CLI | `createLatticeCliSuite(config)` |
| AI tools | `createLatticeToolSuite(config)` |
| MCP | `createLatticeMcpSuite(config)` |
| HTTP | `createLatticeRouteSuite(config)` |

```typescript
interface LatticeMountedApp {
  namespace: string;          // unique, identifier-safe (/^[a-zA-Z][a-zA-Z0-9-]*$/)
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
```

The namespace lives on the mount, never on the action id, and is woven into each surface's naming:

| Surface | Naming | Example |
| ------- | ------ | ------- |
| CLI | `namespace:command` | `books:config:get` |
| MCP | `namespace_action` | `books_config_get` |
| AI | `namespace_action` | `books_config_get` |
| HTTP | `/<basePath>/<namespace>/...` | `/api/lattice/books/config/get` |

Namespaces are validated by `assertValidNamespaces(apps)`: each must be non-empty, match `/^[a-zA-Z][a-zA-Z0-9-]*$/`, and be unique within the suite. The HTTP suite defaults `basePath` to `/api/lattice` and adds a `GET <basePath>/namespaces` route listing the mounted namespaces.

A single app is simply a suite of one; the single-app adapters are unchanged and remain the direct path. The composer depends on `lattice-core` plus the four service adapters.

---

## Future Considerations

| Topic                  | Notes                                    |
| ---------------------- | ---------------------------------------- |
| Testing patterns       | Mock registry, isolated capability tests |
| Middleware hooks       | Pre/post event interception              |
| Data migrations        | Versioned schema evolution               |
| Multi-tenancy          | Data isolation strategies                |
| Capability marketplace | Discovery, installation, updates         |