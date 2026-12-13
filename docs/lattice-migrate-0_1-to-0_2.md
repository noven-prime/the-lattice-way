# Lattice v0.1.0 → v0.2.0 Migration Guide

> **Historical:** this guide covers internal releases made before the first public npm release, `0.1.0`. Those versions were never on npm under the `@the-lattice-way` names, so new users can skip it.

> **Owner:** Noven Prime LLC · April 2026  
>
> **Companion:** [Lattice Specification v0.2.0](./lattice-spec.md)

v0.2.0 is a clean breaking release. No compatibility shims are shipped. Since no projects using Lattice are released, treat this as a clean-cut upgrade rather than a migration. Estimated time per project: **2–4 hours**.

---

## What Changed

| Change                             | v0.1.0 — remove                            | v0.2.0 — replace with                                            |
| ---------------------------------- | ------------------------------------------ | ---------------------------------------------------------------- |
| `isFeatureAvailable()` return type | `boolean`                                  | `FeatureAvailability` — `{ available, reason?, missing? }`       |
| Capability directory               | `core/definition.ts` + `core/service.ts`   | `manifest.ts` at capability root — no `core/` folder             |
| `request()` options                | `request(target, id, payload)`             | `request(target, id, payload, { fallback \                       | required })` |
| Role management                    | Application code in `cap-auth` (in-memory) | `registry.roles` — framework-managed `LatticeRole` + assignments |
| `ExecutionContext`                 | `scope`, `permissions`, `userId`           | + `surface`, `experience`, `isAgentInvocation`                   |

---

## 1. `isFeatureAvailable()` Return Type

> **BREAKING:** Return type changes from `boolean` to `FeatureAvailability`. All callsites need updating.

### Update component callsites

**Before:**
```typescript
const available = controller.isFeatureAvailable('screener', 'news-catalysts');
if (!available) return null;
```

**After:**
```typescript
const { available, reason, missing } =
  controller.isFeatureAvailable('screener', 'news-catalysts');

if (!available) {
  if (reason === 'requires-capability')
    return <FeatureUnavailable message={`Requires: ${missing}`} />;
  return null;
}
```

### Update `useFeature` hook usages

```typescript
// Before
const available = useFeature('cap', 'feat');

// After
const { available, reason, missing } = useFeature('cap', 'feat');
```

### Add `requires` to features that depend on other capabilities

Any feature that currently calls `hasCapability()` inside service code should declare the dependency in the manifest instead. The framework will disable the feature automatically when the dependency is absent.

```typescript
// manifest.ts feature definition
{
  id: 'news-catalysts',
  displayName: 'News Catalyst Detection',
  permissions: ['screener:read'],
  requires: {
    capabilities: ['market-intel'],
  },
}
```

---

## 2. Capability Directory Structure

> **BREAKING:** The `core/` subdirectory is removed. `definition.ts` is deleted. `manifest.ts` moves to the capability root.

### Old structure — what to remove and move

```
my-capability/
├── core/
│   ├── definition.ts   ← DELETE (content moves into manifest.ts)
│   ├── service.ts      ← MOVE to root
│   └── types.ts        ← MOVE to root
├── ui/
├── index.ts
└── headless.ts
```

### New structure

```
my-capability/
├── manifest.ts     ← NEW (merges definition.ts + action definitions)
├── service.ts      ← same file, moved to root
├── types.ts        ← same file, moved to root
├── ui/
├── index.ts        ← update import paths
└── headless.ts     ← update import paths
```

### Create `manifest.ts` from `definition.ts`

```typescript
// manifest.ts
import { defineCapabilityManifest, defineActions, action } from '@the-lattice-way/core';
import type { MyParams, MyResult } from './types';

const actions = defineActions({
  doThing: action()
    .params<MyParams>({ symbol: { type: 'string' } })
    .result<MyResult>({ data: { type: 'object' } })
    .access({ scopes: ['user'] })
    .ai({ enabled: true, readOnly: true, description: 'Does the thing' })
    .execute(async (params, context) => {
      // implementation
    }),
});

export const manifest = defineCapabilityManifest({
  // Copy id, name, version, description from old definition.ts
  id: 'my-capability',
  name: 'My Capability',
  version: '1.0.0',
  actions,
  features: [
    // copy features array from old definition.ts
  ],
  events: {
    // copy events block from old definition.ts
  },
});
```

### Update `index.ts` and `headless.ts`

```typescript
// index.ts — before
export { definition } from './core/definition';
export { MyService } from './core/service';

// index.ts — after
export { manifest } from './manifest';
export { MyService } from './service';
```

### Update `runtime.ts` in each application

```typescript
// Before
import { definition } from '@alidade/cap-screener/core/definition';
registry.register(new ScreenerService(definition, deps));

// After
import { manifest } from '@alidade/cap-screener';
runtime.registerCapability(manifest);
```

---

## 3. `LatticeService.request()`

> **BREAKING:** `options` is now required. Every call needs either `fallback` or `required: true`. Bare calls throw in development.

Search for `this.request(` across all service files and update each one.

### Pattern A: Optional enrichment (most common)

The target capability may or may not be present. Provide a fallback.

```typescript
// Before
const news = await this.request('market-intel', 'get-news', { symbol });

// After
const news = await this.request(
  'market-intel', 'get-news', { symbol },
  { fallback: [] }
);
```

### Pattern B: Required dependency

If the capability must be present, use `required: true`. If this is always expected at runtime, consider migrating to constructor injection instead.

```typescript
// After
const config = await this.request(
  'risk-engine', 'get-config', {},
  { required: true }
);
```

### Declare in manifest `events` block

Every `request()` call must have a matching entry in `events.requests`.

```typescript
events: {
  requests: [
    {
      id: 'get-news',
      direction: 'outbound',
      target: 'market-intel',
      description: 'Fetch news for a symbol',
      payload: {
        type: 'object',
        properties: { symbol: { type: 'string' } },
        required: ['symbol'],
      },
      response: {
        type: 'object',
        properties: { items: { type: 'array' } },
      },
    },
  ],
}
```

---

## 4. Authentication and Roles

> **BREAKING:** `cap-auth` in-memory role logic is replaced by `registry.roles`. Role-to-permission mapping moves entirely into the framework.

### What stays in `cap-auth`

- `register()` — create user accounts
- `authenticate()` — validate credentials, return token
- `getUserByToken()` — decode token to user record

### What to remove from `cap-auth`

- Any role-to-permission mapping arrays or objects
- Any logic that directly attaches permissions to `ExecutionContext` from `user.role`
- Any in-memory user store used for anything beyond dev/demo

### Seed built-in roles at startup

```typescript
// apps/alidade/src/bootstrap.ts
await registry.roles.seedBuiltInRoles([
  {
    id: 'trader',
    name: 'Trader',
    isBuiltIn: true,
    scopeType: 'user',
    permissions: [
      'trading:read', 'trading:order',
      'portfolio:read',
      'screener:read',
      'campaigns:read', 'campaigns:manage',
      'day-trading:read', 'day-trading:manage',
    ],
  },
  {
    id: 'analyst',
    name: 'Analyst',
    isBuiltIn: true,
    scopeType: 'tenant',
    permissions: [
      'trading:read', 'portfolio:read',
      'research:read', 'research:write',
      'strategies:read', 'strategies:write',
    ],
  },
  {
    id: 'read-only',
    name: 'Read-Only',
    isBuiltIn: true,
    scopeType: 'user',
    permissions: ['trading:read', 'portfolio:read', 'screener:read'],
  },
  {
    id: 'platform-admin',
    name: 'Platform Admin',
    isBuiltIn: true,
    scopeType: 'root',
    permissions: ['*'],
  },
]);
```

### Assign roles when creating users

```typescript
// In cap-auth register() or inviteUser() — after creating user record
await registry.roles.assignRole({
  userId: newUser.id,
  roleId: 'trader',
  scopeId: context.scope.id,
  scopeType: context.scope.type,
  grantedBy: context.userId ?? 'system',
});
```

### Update auth middleware to resolve permissions via `registry.roles`

```typescript
// Before
const context: ExecutionContext = {
  userId: user.id,
  scope: { type: 'user', id: user.id },
  permissions: ROLE_PERMISSIONS[user.role],  // ← delete this
};

// After
const permissions = await registry.roles.resolvePermissions(
  user.id,
  { type: 'user', id: user.id }
);

const context: ExecutionContext = {
  userId: user.id,
  scope: { type: 'user', id: user.id },
  permissions,
  surface: req.headers['x-lattice-surface'] ?? 'web',
  experience: req.headers['x-lattice-experience'] ?? 'trader',
};
```

### Run Prisma migration

```bash
# Adds two new models:
# lattice_role
# lattice_user_role_assignment
npx prisma migrate dev --name lattice-v0-2-0-roles
```

---

## 5. ExecutionContext — `surface` and `experience`

> **ACTION REQUIRED:** `surface` and `experience` are new fields. Mount point resolution requires them. Set them in auth middleware.

The two new fields are set in the same place you already build `ExecutionContext`. The updated middleware example in section 4 above already shows them. No capability service code needs to change unless it wants to vary behavior by surface.

### Define surfaces and experiences in `lattice.config.ts`

Create this file if you do not have one. It is required for mount point resolution.

```typescript
// lattice.config.ts
import { defineLatticeConfig } from '@the-lattice-way/core';

export default defineLatticeConfig({
  app: { name: 'alidade', version: '1.0.0' },
  scopes: { hierarchy: ['root', 'account', 'tenant', 'user'] },
  surfaces: {
    web:   { id: 'web',   name: 'Trader Portal'    },
    api:   { id: 'api',   name: 'Headless API'     },
    admin: { id: 'admin', name: 'Ops Console'      },
    agent: { id: 'agent', name: 'AI Agent Runtime' },
  },
  experiences: {
    trader:  { id: 'trader',  name: 'Trader',   defaultScope: 'user'   },
    analyst: { id: 'analyst', name: 'Analyst',  defaultScope: 'tenant' },
    admin:   { id: 'admin',   name: 'Admin',    defaultScope: 'root'   },
    agent:   { id: 'agent',   name: 'AI Agent', defaultScope: 'user'   },
  },
});
```

### Optional: vary behavior by surface in service code

```typescript
async generateJournal(params, context) {
  // Skip expensive LLM call on API surface — polling clients don't need it
  if (context.surface === 'api') {
    return { journal: null, skipped: true };
  }
  // full generation for web surface
}
```

---

## Migration Checklist

### Per capability

- [ ] Create `manifest.ts` in capability root — merge content from `core/definition.ts`
- [ ] Move `service.ts` and `types.ts` from `core/` to root
- [ ] Delete the `core/` subdirectory
- [ ] Update import paths in `index.ts` and `headless.ts`
- [ ] Add `requires` to any feature that currently guards with `hasCapability()` in service code
- [ ] Declare any `request()` calls in `manifest` `events.requests` with `direction: 'outbound'`

### Per service (capabilities using `request()`)

- [ ] Add `fallback` or `required: true` to every `this.request()` call
- [ ] Evaluate whether the dependency should be constructor injection instead

### Per application (`runtime.ts` + middleware)

- [ ] Update capability imports to use manifest pattern
- [ ] Create `lattice.config.ts` with surfaces and experiences defined
- [ ] Update auth middleware to call `registry.roles.resolvePermissions()`
- [ ] Add `surface` and `experience` to `ExecutionContext` construction
- [ ] Seed built-in roles at app startup in `bootstrap.ts`
- [ ] Run `prisma migrate dev` to add the two new role models

### Validation

- [ ] Confirm all `isFeatureAvailable()` callsites compile — return type changed
- [ ] Run `lattice validate` on each capability
- [ ] Verify role assignments exist for any existing dev/test users
- [ ] Confirm agent surface capabilities are appropriately restricted in mounts config

---

*Lattice v0.1.0 → v0.2.0 Migration Guide · Noven Prime LLC · April 2026*