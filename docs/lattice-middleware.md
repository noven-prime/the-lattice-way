# Lattice Middleware Architecture Specification

> **v0.3.0+ note (current release: v0.1.0):** as of v0.3.0 the `@the-lattice-way/persistence-*` packages gain storage-handler variants for each new primitive — locks, LLM call audit, connections (encrypted), schedule state, and subscriptions. See [lattice-migrate-0_2-to-0_3.md](./lattice-migrate-0_2-to-0_3.md) for the full inventory. The core `PersistenceProvider` interface is unchanged; the new handlers are additive and each has its own interface (`LockHandler`, `ConnectionStorage`, etc.).
>
> v0.3.0 also introduced LLM middleware as a first-class concept inside `@the-lattice-way/llm` — this is distinct from the API/data middleware tiers described below, and operates on LLM calls (`retry`, `cache`, `audit-pre/post`, `observability`, `budget`, `prompt-caching`, `tier-gate`).
>
> **Service surfaces (v0.1.0):** the single-app service adapters are `@the-lattice-way/service-cli-adapter`, `-ai-adapter`, `-mcp-adapter`, and `-hono-adapter`. `@the-lattice-way/service-composer` composes multiple apps into one surface, each under a namespace, via the suite factories `createLatticeCliSuite` / `createLatticeToolSuite` / `createLatticeMcpSuite` / `createLatticeRouteSuite` over `LatticeMountedApp = { namespace, registry, executor, runtime, getUserContext?, filter? }`.

## Overview

Lattice middleware operates at two tiers that work together to provide a complete runtime configuration management system:

1. **API Middleware** (`@lattice/middleware-api`) - Framework adapters that expose secure REST endpoints for managing Lattice configuration
2. **Data Middleware** (`@lattice/persistence-*`) - Storage providers that handle data persistence and schema management

---

## Provider Interchangeability

**All persistence providers implement the same `PersistenceProvider` interface.** This means you can develop locally with `@lattice/persistence-local` and deploy to production with `@lattice/persistence-azure-sql` without changing any application code.

```typescript
// The SAME application code works with ANY provider
import { LatticeRuntime } from '@lattice/core';
import type { PersistenceProvider } from '@lattice/core';

async function bootstrap(persistence: PersistenceProvider) {
  await persistence.initialize();
  await persistence.setup();
  
  const runtime = new LatticeRuntime({ config, persistence });
  await runtime.initialize();
  
  // All your app code works identically regardless of provider
  return runtime;
}
```

### Environment-Based Provider Factory

```typescript
// config/persistence.ts

import type { PersistenceProvider } from '@lattice/core';
import { LocalPersistenceProvider } from '@lattice/persistence-local';
import { AzureSqlProvider } from '@lattice/persistence-azure-sql';
import { AzureStorageProvider } from '@lattice/persistence-azure-storage';

export function createPersistenceProvider(): PersistenceProvider {
  const env = process.env.NODE_ENV ?? 'development';
  
  switch (env) {
    case 'development':
      console.log('📁 Using local file persistence (./.lattice)');
      return new LocalPersistenceProvider({
        dataDir: './.lattice',
        watchForChanges: true,
        prettyPrint: true,
      });
    
    case 'test':
      console.log('🧪 Using in-memory persistence');
      return new LocalPersistenceProvider(); // Memory-only
    
    case 'production':
    case 'staging':
      if (process.env.DATABASE_URL) {
        console.log('🗄️ Using Azure SQL persistence');
        return new AzureSqlProvider({
          connectionString: process.env.DATABASE_URL,
          cacheEnabled: true,
          cacheTtl: 300,
        });
      }
      
      if (process.env.AZURE_STORAGE_CONNECTION) {
        console.log('☁️ Using Azure Storage persistence');
        return new AzureStorageProvider({
          connectionString: process.env.AZURE_STORAGE_CONNECTION,
        });
      }
      
      throw new Error(
        'Production requires DATABASE_URL or AZURE_STORAGE_CONNECTION'
      );
    
    default:
      return new LocalPersistenceProvider({ dataDir: './.lattice' });
  }
}
```

### Usage in Application

```typescript
// src/index.ts

import { LatticeRuntime } from '@lattice/core';
import { createLatticeRoutes } from '@lattice/middleware-api/hono';
import { createPersistenceProvider } from './config/persistence';
import latticeConfig from './lattice.config';

async function main() {
  // Provider is selected based on NODE_ENV - code is identical
  const persistence = createPersistenceProvider();
  
  await persistence.initialize();
  await persistence.setup();
  
  const runtime = new LatticeRuntime({ config: latticeConfig, persistence });
  await runtime.initialize();
  
  // Rest of your app...
}
```

### The Unified Interface

Every provider implements these exact methods:

```typescript
interface PersistenceProvider {
  // Identity
  readonly id: string;
  
  // Lifecycle
  initialize(): Promise<void>;
  isReady(): boolean;
  setup(): Promise<SetupResult>;
  migrate(): Promise<MigrationResult>;
  destroy(): Promise<void>;
  
  // Configuration CRUD (required)
  getConfig<T>(params: GetConfigParams): Promise<ConfigValue<T> | null>;
  setConfig<T>(params: SetConfigParams<T>): Promise<void>;
  deleteConfig(params: DeleteConfigParams): Promise<void>;
  listConfigs(params: ListConfigsParams): Promise<ConfigListItem[]>;
  
  // Real-time updates (required)
  subscribe(callback: (change: ConfigChange) => void): () => void;
  
  // Audit & Analytics (optional but all built-in providers support)
  createAuditLog?(entry: AuditLogEntry): Promise<void>;
  getAuditLog?(params: GetAuditLogParams): Promise<AuditLogResult>;
  recordAiToolUsage?(usage: AiToolUsage): Promise<void>;
  getAiToolStats?(params: GetAiToolStatsParams): Promise<AiToolStats>;
}
```

**This means:**
- ✅ Develop locally with file-based persistence
- ✅ Run tests with in-memory persistence  
- ✅ Deploy to staging/production with Azure SQL or Storage
- ✅ Zero code changes between environments
- ✅ Same API middleware works with all providers

---

---

## Architecture

```
┌─────────────────────────────────────────────────────────────────────────────┐
│  Your Application                                                           │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                             │
│  ┌─────────────────────────────────────────────────────────────────────┐   │
│  │  API Framework (Hono / Express / Fastify / etc.)                    │   │
│  │                                                                     │   │
│  │  app.route('/api/lattice', latticeRoutes)  ◄── Plug-in Lattice API │   │
│  └─────────────────────────────────────────────────────────────────────┘   │
│                                      │                                      │
│                                      ▼                                      │
│  ┌─────────────────────────────────────────────────────────────────────┐   │
│  │  @lattice/middleware-api                                            │   │
│  │  ├── Route handlers (CRUD for all config entities)                  │   │
│  │  ├── Auth middleware integration                                    │   │
│  │  ├── Access control enforcement                                     │   │
│  │  └── OpenAPI / tRPC schema generation                               │   │
│  └─────────────────────────────────────────────────────────────────────┘   │
│                                      │                                      │
│                                      ▼                                      │
│  ┌─────────────────────────────────────────────────────────────────────┐   │
│  │  @lattice/core                                                      │   │
│  │  ├── ConfigResolver                                                 │   │
│  │  ├── AccessEngine                                                   │   │
│  │  └── PersistenceProvider interface                                  │   │
│  └─────────────────────────────────────────────────────────────────────┘   │
│                                      │                                      │
│          ┌───────────────────────────┼───────────────────────┐              │
│          ▼                           ▼                       ▼              │
│  ┌─────────────────────┐  ┌─────────────────────┐  ┌─────────────────────┐  │
│  │ @lattice/persistence│  │ @lattice/persistence│  │ @lattice/persistence│  │
│  │ -local              │  │ -azure-storage      │  │ -azure-sql          │  │
│  │                     │  │                     │  │                     │  │
│  │ • In-memory store   │  │ • Blob config store │  │ • Prisma schema     │  │
│  │ • Optional file     │  │ • Table query index │  │ • Migrations        │  │
│  │   persistence       │  │ • Setup CLI         │  │ • Setup CLI         │  │
│  │ • File watching     │  │                     │  │                     │  │
│  │ • Dev CLI utils     │  │                     │  │                     │  │
│  │                     │  │                     │  │                     │  │
│  │ Best for:           │  │ Best for:           │  │ Best for:           │  │
│  │ Development/Testing │  │ Serverless/Edge     │  │ Enterprise          │  │
│  └─────────────────────┘  └─────────────────────┘  └─────────────────────┘  │
│                                                                             │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## Table of Contents

1. [API Middleware](#api-middleware)
   - [Core Service Layer](#core-service-layer)
   - [Framework Adapters](#framework-adapters)
   - [Authentication & Authorization](#authentication--authorization)
   - [Route Specifications](#route-specifications)
   - [OpenAPI Generation](#openapi-generation)
2. [Data Middleware](#data-middleware)
   - [Persistence Provider Interface](#persistence-provider-interface)
   - [Azure Storage Provider](#azure-storage-provider)
   - [Azure SQL Provider (Prisma)](#azure-sql-provider-prisma)
   - [Setup & Migration CLI](#setup--migration-cli)
3. [Integration Patterns](#integration-patterns)
4. [Configuration](#configuration)

---

## API Middleware

### Package Structure

```
@lattice/middleware-api/
├── package.json
├── src/
│   ├── index.ts                    → Main exports
│   ├── core/
│   │   ├── LatticeApiService.ts    → Framework-agnostic service layer
│   │   ├── handlers/
│   │   │   ├── config.ts           → Configuration CRUD
│   │   │   ├── capabilities.ts     → Capability management
│   │   │   ├── surfaces.ts         → Surface management
│   │   │   ├── experiences.ts      → Experience management
│   │   │   ├── ai-tools.ts         → AI tool configuration
│   │   │   ├── scopes.ts           → Scope management
│   │   │   ├── variants.ts         → Blue/green variants
│   │   │   ├── audit.ts            → Audit log queries
│   │   │   └── health.ts           → Health checks
│   │   ├── schemas/
│   │   │   ├── requests.ts         → Request validation schemas (Zod)
│   │   │   ├── responses.ts        → Response schemas
│   │   │   └── openapi.ts          → OpenAPI spec generator
│   │   └── middleware/
│   │       ├── auth.ts             → Auth middleware interface
│   │       ├── access.ts           → Access control middleware
│   │       └── audit.ts            → Audit logging middleware
│   ├── adapters/
│   │   ├── hono/
│   │   │   ├── index.ts
│   │   │   ├── routes.ts
│   │   │   └── middleware.ts
│   │   ├── express/
│   │   │   ├── index.ts
│   │   │   ├── routes.ts
│   │   │   └── middleware.ts
│   │   └── fastify/
│   │       ├── index.ts
│   │       ├── routes.ts
│   │       └── plugin.ts
│   └── types.ts
└── README.md
```

### Core Service Layer

The service layer is framework-agnostic and handles all business logic:

```typescript
// @lattice/middleware-api/src/core/LatticeApiService.ts

import { 
  LatticeRuntime, 
  AccessEngine, 
  ConfigResolver,
  PersistenceProvider,
  AiToolRegistry,
} from '@lattice/core';

export interface LatticeApiServiceConfig {
  runtime: LatticeRuntime;
  
  /**
   * Authentication configuration
   */
  auth: {
    /**
     * Extract user context from request
     */
    extractContext: (request: unknown) => Promise<ApiUserContext>;
    
    /**
     * Verify request is authenticated
     */
    verify: (request: unknown) => Promise<boolean>;
  };
  
  /**
   * Required scope to access admin API
   */
  adminScope: string;
  
  /**
   * Enable audit logging
   */
  auditEnabled?: boolean;
}

export interface ApiUserContext {
  userId: string;
  tenantId?: string;
  scope: string;
  attributes: Record<string, unknown>;
}

export interface ApiRequest<TBody = unknown, TParams = unknown, TQuery = unknown> {
  body: TBody;
  params: TParams;
  query: TQuery;
  userContext: ApiUserContext;
  requestId: string;
}

export interface ApiResponse<T = unknown> {
  status: number;
  data?: T;
  error?: {
    code: string;
    message: string;
    details?: unknown;
  };
  meta?: {
    page?: number;
    pageSize?: number;
    total?: number;
  };
}

export class LatticeApiService {
  private runtime: LatticeRuntime;
  private accessEngine: AccessEngine;
  private configResolver: ConfigResolver;
  private persistence: PersistenceProvider;
  private aiToolRegistry: AiToolRegistry;
  private config: LatticeApiServiceConfig;
  
  constructor(config: LatticeApiServiceConfig) {
    this.config = config;
    this.runtime = config.runtime;
    this.accessEngine = config.runtime.getAccessEngine();
    this.configResolver = config.runtime.getConfigResolver();
    this.persistence = config.runtime.getPersistence();
    this.aiToolRegistry = config.runtime.getAiToolRegistry();
  }
  
  // ─────────────────────────────────────────────────────────────────────────
  // Configuration CRUD
  // ─────────────────────────────────────────────────────────────────────────
  
  /**
   * Get configuration for an entity
   */
  async getConfig(
    request: ApiRequest<
      never,
      { entityType: string; entityId: string },
      { scope?: 'global' | 'tenant' | 'user' }
    >
  ): Promise<ApiResponse> {
    const { entityType, entityId } = request.params;
    const { scope: scopeLevel } = request.query;
    
    // Check admin access
    const accessResult = this.checkAdminAccess(request.userContext);
    if (!accessResult.allowed) {
      return this.forbidden(accessResult.details);
    }
    
    const scopeParam = this.buildScopeParam(request.userContext, scopeLevel);
    
    const config = await this.persistence.getConfig({
      entityType: entityType as any,
      entityId,
      scope: scopeParam,
    });
    
    if (!config) {
      return { status: 404, error: { code: 'NOT_FOUND', message: 'Configuration not found' } };
    }
    
    return { status: 200, data: config };
  }
  
  /**
   * Set configuration for an entity
   */
  async setConfig(
    request: ApiRequest<
      { value: unknown; reason?: string },
      { entityType: string; entityId: string },
      { scope?: 'global' | 'tenant' | 'user' }
    >
  ): Promise<ApiResponse> {
    const { entityType, entityId } = request.params;
    const { value, reason } = request.body;
    const { scope: scopeLevel } = request.query;
    
    // Check admin access
    const accessResult = this.checkAdminAccess(request.userContext);
    if (!accessResult.allowed) {
      return this.forbidden(accessResult.details);
    }
    
    // Additional check: tenant-admins can only modify tenant-scoped config
    if (scopeLevel === 'global' && request.userContext.scope !== 'system-admin') {
      return this.forbidden('Only system-admin can modify global configuration');
    }
    
    const scopeParam = this.buildScopeParam(request.userContext, scopeLevel);
    
    await this.persistence.setConfig({
      entityType: entityType as any,
      entityId,
      value,
      scope: scopeParam,
      metadata: {
        modifiedBy: request.userContext.userId,
        reason,
      },
    });
    
    // Audit log
    if (this.config.auditEnabled) {
      await this.auditLog({
        action: 'config.set',
        entityType,
        entityId,
        userId: request.userContext.userId,
        tenantId: request.userContext.tenantId,
        details: { value, reason, scope: scopeParam },
        requestId: request.requestId,
      });
    }
    
    return { status: 200, data: { success: true } };
  }
  
  /**
   * Delete configuration for an entity
   */
  async deleteConfig(
    request: ApiRequest<
      never,
      { entityType: string; entityId: string },
      { scope?: 'global' | 'tenant' | 'user' }
    >
  ): Promise<ApiResponse> {
    const { entityType, entityId } = request.params;
    const { scope: scopeLevel } = request.query;
    
    const accessResult = this.checkAdminAccess(request.userContext);
    if (!accessResult.allowed) {
      return this.forbidden(accessResult.details);
    }
    
    const scopeParam = this.buildScopeParam(request.userContext, scopeLevel);
    
    await this.persistence.deleteConfig({
      entityType: entityType as any,
      entityId,
      scope: scopeParam,
    });
    
    return { status: 200, data: { success: true } };
  }
  
  /**
   * List all configurations
   */
  async listConfigs(
    request: ApiRequest<
      never,
      never,
      { 
        entityType?: string; 
        scope?: 'global' | 'tenant' | 'user';
        page?: number;
        pageSize?: number;
      }
    >
  ): Promise<ApiResponse> {
    const { entityType, scope: scopeLevel, page = 1, pageSize = 50 } = request.query;
    
    const accessResult = this.checkAdminAccess(request.userContext);
    if (!accessResult.allowed) {
      return this.forbidden(accessResult.details);
    }
    
    const scopeParam = this.buildScopeParam(request.userContext, scopeLevel);
    
    const configs = await this.persistence.listConfigs({
      entityType: entityType as any,
      scope: scopeParam,
    });
    
    // Pagination
    const total = configs.length;
    const start = (page - 1) * pageSize;
    const paginatedConfigs = configs.slice(start, start + pageSize);
    
    return {
      status: 200,
      data: paginatedConfigs,
      meta: { page, pageSize, total },
    };
  }
  
  // ─────────────────────────────────────────────────────────────────────────
  // Capability Management
  // ─────────────────────────────────────────────────────────────────────────
  
  /**
   * List all registered capabilities with their current configuration
   */
  async listCapabilities(
    request: ApiRequest<never, never, { includeDisabled?: boolean }>
  ): Promise<ApiResponse> {
    const accessResult = this.checkAdminAccess(request.userContext);
    if (!accessResult.allowed) {
      return this.forbidden(accessResult.details);
    }
    
    const capabilities = await this.runtime.getRegisteredCapabilities();
    const enriched = await Promise.all(
      capabilities.map(async (cap) => {
        const config = await this.configResolver.resolve({
          entityType: 'capability',
          entityId: cap.id,
          context: {
            userScope: request.userContext.scope,
            attributes: {
              user: { id: request.userContext.userId },
              tenant: { id: request.userContext.tenantId },
              session: {},
              custom: request.userContext.attributes,
            },
          },
        });
        
        return {
          ...cap,
          effectiveConfig: config.value,
          configSource: config.source,
        };
      })
    );
    
    return { status: 200, data: enriched };
  }
  
  /**
   * Get capability details
   */
  async getCapability(
    request: ApiRequest<never, { capabilityId: string }>
  ): Promise<ApiResponse> {
    const { capabilityId } = request.params;
    
    const accessResult = this.checkAdminAccess(request.userContext);
    if (!accessResult.allowed) {
      return this.forbidden(accessResult.details);
    }
    
    const capability = await this.runtime.getCapability(capabilityId);
    if (!capability) {
      return { status: 404, error: { code: 'NOT_FOUND', message: 'Capability not found' } };
    }
    
    const config = await this.configResolver.resolve({
      entityType: 'capability',
      entityId: capabilityId,
      context: this.toAccessContext(request.userContext),
    });
    
    const features = await Promise.all(
      (capability.features ?? []).map(async (feature) => {
        const featureConfig = await this.configResolver.resolve({
          entityType: 'feature',
          entityId: `${capabilityId}/${feature.id}`,
          context: this.toAccessContext(request.userContext),
        });
        return { ...feature, effectiveConfig: featureConfig.value };
      })
    );
    
    return {
      status: 200,
      data: {
        ...capability,
        features,
        effectiveConfig: config.value,
        configSource: config.source,
      },
    };
  }
  
  /**
   * Enable/disable a capability
   */
  async setCapabilityEnabled(
    request: ApiRequest<
      { enabled: boolean; reason?: string },
      { capabilityId: string },
      { scope?: 'global' | 'tenant' | 'user' }
    >
  ): Promise<ApiResponse> {
    const { capabilityId } = request.params;
    const { enabled, reason } = request.body;
    const { scope: scopeLevel } = request.query;
    
    const accessResult = this.checkAdminAccess(request.userContext);
    if (!accessResult.allowed) {
      return this.forbidden(accessResult.details);
    }
    
    const scopeParam = this.buildScopeParam(request.userContext, scopeLevel);
    
    // Get current config and merge
    const current = await this.persistence.getConfig({
      entityType: 'capability',
      entityId: capabilityId,
      scope: scopeParam,
    });
    
    await this.persistence.setConfig({
      entityType: 'capability',
      entityId: capabilityId,
      value: { ...(current?.value ?? {}), enabled },
      scope: scopeParam,
      metadata: {
        modifiedBy: request.userContext.userId,
        reason,
      },
    });
    
    return { status: 200, data: { success: true, enabled } };
  }
  
  // ─────────────────────────────────────────────────────────────────────────
  // AI Tools Management
  // ─────────────────────────────────────────────────────────────────────────
  
  /**
   * List all available AI tools
   */
  async listAiTools(
    request: ApiRequest<never, never, { includeDisabled?: boolean }>
  ): Promise<ApiResponse> {
    const accessResult = this.checkAdminAccess(request.userContext);
    if (!accessResult.allowed) {
      return this.forbidden(accessResult.details);
    }
    
    // Get all tools (including disabled for admin view)
    const tools = await this.aiToolRegistry.getAllTools(request.query.includeDisabled ?? true);
    
    const enriched = await Promise.all(
      tools.map(async (tool) => {
        const config = await this.configResolver.resolve({
          entityType: 'ai-tool',
          entityId: tool.name,
          context: this.toAccessContext(request.userContext),
        });
        
        return {
          name: tool.name,
          description: tool.description,
          setId: tool.metadata.setId,
          capabilityId: tool.metadata.capabilityId,
          actionId: tool.metadata.actionId,
          readOnly: tool.metadata.readOnly,
          requiresConfirmation: tool.metadata.requiresConfirmation,
          effectiveConfig: config.value,
          enabled: config.value?.enabled ?? true,
        };
      })
    );
    
    return { status: 200, data: enriched };
  }
  
  /**
   * Enable/disable an AI tool
   */
  async setAiToolEnabled(
    request: ApiRequest<
      { enabled: boolean; reason?: string },
      { toolName: string },
      { scope?: 'global' | 'tenant' | 'user' }
    >
  ): Promise<ApiResponse> {
    const { toolName } = request.params;
    const { enabled, reason } = request.body;
    const { scope: scopeLevel } = request.query;
    
    const accessResult = this.checkAdminAccess(request.userContext);
    if (!accessResult.allowed) {
      return this.forbidden(accessResult.details);
    }
    
    const scopeParam = this.buildScopeParam(request.userContext, scopeLevel);
    
    await this.persistence.setConfig({
      entityType: 'ai-tool',
      entityId: toolName,
      value: { enabled },
      scope: scopeParam,
      metadata: {
        modifiedBy: request.userContext.userId,
        reason,
      },
    });
    
    return { status: 200, data: { success: true, enabled } };
  }
  
  /**
   * Get AI tool usage statistics
   */
  async getAiToolStats(
    request: ApiRequest<
      never,
      { toolName?: string },
      { from?: string; to?: string; groupBy?: 'day' | 'week' | 'month' }
    >
  ): Promise<ApiResponse> {
    const accessResult = this.checkAdminAccess(request.userContext);
    if (!accessResult.allowed) {
      return this.forbidden(accessResult.details);
    }
    
    const stats = await this.persistence.getAiToolStats?.({
      toolName: request.params.toolName,
      tenantId: request.userContext.tenantId,
      from: request.query.from ? new Date(request.query.from) : undefined,
      to: request.query.to ? new Date(request.query.to) : undefined,
      groupBy: request.query.groupBy ?? 'day',
    });
    
    return { status: 200, data: stats };
  }
  
  // ─────────────────────────────────────────────────────────────────────────
  // Surface & Experience Management
  // ─────────────────────────────────────────────────────────────────────────
  
  /**
   * List all surfaces
   */
  async listSurfaces(request: ApiRequest): Promise<ApiResponse> {
    const accessResult = this.checkAdminAccess(request.userContext);
    if (!accessResult.allowed) {
      return this.forbidden(accessResult.details);
    }
    
    const surfaces = await this.runtime.getRegisteredSurfaces();
    return { status: 200, data: surfaces };
  }
  
  /**
   * List all experiences
   */
  async listExperiences(request: ApiRequest): Promise<ApiResponse> {
    const accessResult = this.checkAdminAccess(request.userContext);
    if (!accessResult.allowed) {
      return this.forbidden(accessResult.details);
    }
    
    const experiences = await this.runtime.getRegisteredExperiences();
    return { status: 200, data: experiences };
  }
  
  // ─────────────────────────────────────────────────────────────────────────
  // Variants (Blue/Green)
  // ─────────────────────────────────────────────────────────────────────────
  
  /**
   * Get current active variant
   */
  async getActiveVariant(
    request: ApiRequest<never, never, { scope?: 'global' | 'tenant' | 'user' }>
  ): Promise<ApiResponse> {
    const accessResult = this.checkAdminAccess(request.userContext);
    if (!accessResult.allowed) {
      return this.forbidden(accessResult.details);
    }
    
    const scopeParam = this.buildScopeParam(request.userContext, request.query.scope);
    
    const config = await this.persistence.getConfig({
      entityType: 'variant',
      entityId: 'active',
      scope: scopeParam,
    });
    
    const activeVariant = config?.value?.variant ?? this.runtime.config.variants?.default ?? 'default';
    
    return {
      status: 200,
      data: {
        active: activeVariant,
        available: Object.keys(this.runtime.config.variants?.definitions ?? { default: {} }),
      },
    };
  }
  
  /**
   * Set active variant
   */
  async setActiveVariant(
    request: ApiRequest<
      { variant: string; reason?: string },
      never,
      { scope?: 'global' | 'tenant' | 'user' }
    >
  ): Promise<ApiResponse> {
    const { variant, reason } = request.body;
    const { scope: scopeLevel } = request.query;
    
    const accessResult = this.checkAdminAccess(request.userContext);
    if (!accessResult.allowed) {
      return this.forbidden(accessResult.details);
    }
    
    // Validate variant exists
    const availableVariants = Object.keys(this.runtime.config.variants?.definitions ?? {});
    if (!availableVariants.includes(variant)) {
      return {
        status: 400,
        error: {
          code: 'INVALID_VARIANT',
          message: `Variant '${variant}' not found. Available: ${availableVariants.join(', ')}`,
        },
      };
    }
    
    const scopeParam = this.buildScopeParam(request.userContext, scopeLevel);
    
    await this.persistence.setConfig({
      entityType: 'variant',
      entityId: 'active',
      value: { variant },
      scope: scopeParam,
      metadata: {
        modifiedBy: request.userContext.userId,
        reason,
      },
    });
    
    return { status: 200, data: { success: true, active: variant } };
  }
  
  // ─────────────────────────────────────────────────────────────────────────
  // Audit Log
  // ─────────────────────────────────────────────────────────────────────────
  
  /**
   * Get audit log entries
   */
  async getAuditLog(
    request: ApiRequest<
      never,
      never,
      {
        entityType?: string;
        entityId?: string;
        userId?: string;
        from?: string;
        to?: string;
        page?: number;
        pageSize?: number;
      }
    >
  ): Promise<ApiResponse> {
    const accessResult = this.checkAdminAccess(request.userContext);
    if (!accessResult.allowed) {
      return this.forbidden(accessResult.details);
    }
    
    // Only system-admin can see all tenants' audit logs
    const tenantId = request.userContext.scope === 'system-admin' 
      ? undefined 
      : request.userContext.tenantId;
    
    const logs = await this.persistence.getAuditLog?.({
      entityType: request.query.entityType,
      entityId: request.query.entityId,
      userId: request.query.userId,
      tenantId,
      from: request.query.from ? new Date(request.query.from) : undefined,
      to: request.query.to ? new Date(request.query.to) : undefined,
      page: request.query.page ?? 1,
      pageSize: request.query.pageSize ?? 50,
    });
    
    return {
      status: 200,
      data: logs?.entries ?? [],
      meta: {
        page: logs?.page ?? 1,
        pageSize: logs?.pageSize ?? 50,
        total: logs?.total ?? 0,
      },
    };
  }
  
  // ─────────────────────────────────────────────────────────────────────────
  // Health & Status
  // ─────────────────────────────────────────────────────────────────────────
  
  /**
   * Health check endpoint
   */
  async healthCheck(): Promise<ApiResponse> {
    const checks: Record<string, { status: 'ok' | 'error'; latency?: number; error?: string }> = {};
    
    // Check persistence
    const persistenceStart = Date.now();
    try {
      await this.persistence.listConfigs({ entityType: 'health-check' });
      checks.persistence = { status: 'ok', latency: Date.now() - persistenceStart };
    } catch (error) {
      checks.persistence = { status: 'error', error: String(error) };
    }
    
    // Check runtime
    checks.runtime = { status: this.runtime.isReady() ? 'ok' : 'error' };
    
    const overallStatus = Object.values(checks).every(c => c.status === 'ok') ? 'healthy' : 'degraded';
    
    return {
      status: overallStatus === 'healthy' ? 200 : 503,
      data: {
        status: overallStatus,
        checks,
        version: this.runtime.config.app?.version ?? 'unknown',
        timestamp: new Date().toISOString(),
      },
    };
  }
  
  /**
   * Get Lattice status overview
   */
  async getStatus(request: ApiRequest): Promise<ApiResponse> {
    const accessResult = this.checkAdminAccess(request.userContext);
    if (!accessResult.allowed) {
      return this.forbidden(accessResult.details);
    }
    
    const [capabilities, surfaces, experiences, aiTools] = await Promise.all([
      this.runtime.getRegisteredCapabilities(),
      this.runtime.getRegisteredSurfaces(),
      this.runtime.getRegisteredExperiences(),
      this.aiToolRegistry.getAllTools(true),
    ]);
    
    return {
      status: 200,
      data: {
        app: this.runtime.config.app,
        counts: {
          capabilities: capabilities.length,
          surfaces: surfaces.length,
          experiences: experiences.length,
          aiTools: aiTools.length,
          enabledAiTools: aiTools.filter(t => t.metadata.enabled !== false).length,
        },
        activeVariant: this.runtime.getActiveVariant(),
        persistenceProvider: this.persistence.id,
      },
    };
  }
  
  // ─────────────────────────────────────────────────────────────────────────
  // Helper Methods
  // ─────────────────────────────────────────────────────────────────────────
  
  private checkAdminAccess(userContext: ApiUserContext): { allowed: boolean; details?: string } {
    return this.accessEngine.checkAccess(
      {
        userScope: userContext.scope,
        attributes: {
          user: { id: userContext.userId, ...userContext.attributes },
          tenant: { id: userContext.tenantId },
          session: {},
          custom: {},
        },
      },
      { scopes: [this.config.adminScope] }
    );
  }
  
  private buildScopeParam(
    userContext: ApiUserContext,
    scopeLevel?: 'global' | 'tenant' | 'user'
  ): { global?: boolean; tenantId?: string; userId?: string } {
    switch (scopeLevel) {
      case 'global':
        return { global: true };
      case 'user':
        return { tenantId: userContext.tenantId, userId: userContext.userId };
      case 'tenant':
      default:
        return { tenantId: userContext.tenantId };
    }
  }
  
  private toAccessContext(userContext: ApiUserContext) {
    return {
      userScope: userContext.scope,
      attributes: {
        user: { id: userContext.userId, ...userContext.attributes },
        tenant: { id: userContext.tenantId },
        session: {},
        custom: {},
      },
    };
  }
  
  private forbidden(details?: string): ApiResponse {
    return {
      status: 403,
      error: {
        code: 'FORBIDDEN',
        message: 'Access denied',
        details,
      },
    };
  }
  
  private async auditLog(entry: {
    action: string;
    entityType: string;
    entityId: string;
    userId: string;
    tenantId?: string;
    details: unknown;
    requestId: string;
  }): Promise<void> {
    await this.persistence.createAuditLog?.(entry);
  }
}
```

### Framework Adapters

#### Hono Adapter

```typescript
// @lattice/middleware-api/src/adapters/hono/index.ts

import { Hono } from 'hono';
import { z } from 'zod';
import { zValidator } from '@hono/zod-validator';
import { LatticeApiService, LatticeApiServiceConfig } from '../../core/LatticeApiService';
import { createAuthMiddleware, AuthConfig } from './middleware';

export interface CreateLatticeRoutesOptions {
  /**
   * Lattice API service config
   */
  service: LatticeApiServiceConfig;
  
  /**
   * Route prefix (default: '')
   */
  prefix?: string;
  
  /**
   * Authentication configuration
   */
  auth: AuthConfig;
  
  /**
   * Enable OpenAPI documentation at /openapi.json
   */
  openapi?: boolean;
}

export function createLatticeRoutes(options: CreateLatticeRoutesOptions): Hono {
  const app = new Hono();
  const service = new LatticeApiService(options.service);
  const authMiddleware = createAuthMiddleware(options.auth);
  
  // Apply auth to all routes
  app.use('*', authMiddleware);
  
  // ─────────────────────────────────────────────────────────────────────────
  // Health & Status (no auth required for health)
  // ─────────────────────────────────────────────────────────────────────────
  
  app.get('/health', async (c) => {
    const result = await service.healthCheck();
    return c.json(result.data, result.status as any);
  });
  
  app.get('/status', async (c) => {
    const userContext = c.get('latticeUserContext');
    const result = await service.getStatus({
      body: undefined,
      params: {},
      query: {},
      userContext,
      requestId: c.get('requestId') ?? crypto.randomUUID(),
    });
    return c.json(result.data, result.status as any);
  });
  
  // ─────────────────────────────────────────────────────────────────────────
  // Configuration CRUD
  // ─────────────────────────────────────────────────────────────────────────
  
  const configParamsSchema = z.object({
    entityType: z.enum(['surface', 'experience', 'capability', 'feature', 'ai-tool', 'variant']),
    entityId: z.string().min(1),
  });
  
  const configQuerySchema = z.object({
    scope: z.enum(['global', 'tenant', 'user']).optional(),
  });
  
  const setConfigBodySchema = z.object({
    value: z.unknown(),
    reason: z.string().optional(),
  });
  
  app.get(
    '/config/:entityType/:entityId',
    zValidator('param', configParamsSchema),
    zValidator('query', configQuerySchema),
    async (c) => {
      const userContext = c.get('latticeUserContext');
      const result = await service.getConfig({
        body: undefined as never,
        params: c.req.valid('param'),
        query: c.req.valid('query'),
        userContext,
        requestId: c.get('requestId') ?? crypto.randomUUID(),
      });
      return c.json(result.data ?? result.error, result.status as any);
    }
  );
  
  app.put(
    '/config/:entityType/:entityId',
    zValidator('param', configParamsSchema),
    zValidator('query', configQuerySchema),
    zValidator('json', setConfigBodySchema),
    async (c) => {
      const userContext = c.get('latticeUserContext');
      const result = await service.setConfig({
        body: c.req.valid('json'),
        params: c.req.valid('param'),
        query: c.req.valid('query'),
        userContext,
        requestId: c.get('requestId') ?? crypto.randomUUID(),
      });
      return c.json(result.data ?? result.error, result.status as any);
    }
  );
  
  app.delete(
    '/config/:entityType/:entityId',
    zValidator('param', configParamsSchema),
    zValidator('query', configQuerySchema),
    async (c) => {
      const userContext = c.get('latticeUserContext');
      const result = await service.deleteConfig({
        body: undefined as never,
        params: c.req.valid('param'),
        query: c.req.valid('query'),
        userContext,
        requestId: c.get('requestId') ?? crypto.randomUUID(),
      });
      return c.json(result.data ?? result.error, result.status as any);
    }
  );
  
  app.get('/config', async (c) => {
    const userContext = c.get('latticeUserContext');
    const query = c.req.query();
    const result = await service.listConfigs({
      body: undefined as never,
      params: {},
      query: {
        entityType: query.entityType,
        scope: query.scope as any,
        page: query.page ? parseInt(query.page) : undefined,
        pageSize: query.pageSize ? parseInt(query.pageSize) : undefined,
      },
      userContext,
      requestId: c.get('requestId') ?? crypto.randomUUID(),
    });
    return c.json(result.data ?? result.error, result.status as any);
  });
  
  // ─────────────────────────────────────────────────────────────────────────
  // Capabilities
  // ─────────────────────────────────────────────────────────────────────────
  
  app.get('/capabilities', async (c) => {
    const userContext = c.get('latticeUserContext');
    const query = c.req.query();
    const result = await service.listCapabilities({
      body: undefined as never,
      params: {},
      query: { includeDisabled: query.includeDisabled === 'true' },
      userContext,
      requestId: c.get('requestId') ?? crypto.randomUUID(),
    });
    return c.json(result.data ?? result.error, result.status as any);
  });
  
  app.get('/capabilities/:capabilityId', async (c) => {
    const userContext = c.get('latticeUserContext');
    const result = await service.getCapability({
      body: undefined as never,
      params: { capabilityId: c.req.param('capabilityId') },
      query: {},
      userContext,
      requestId: c.get('requestId') ?? crypto.randomUUID(),
    });
    return c.json(result.data ?? result.error, result.status as any);
  });
  
  app.patch(
    '/capabilities/:capabilityId/enabled',
    zValidator('json', z.object({ enabled: z.boolean(), reason: z.string().optional() })),
    zValidator('query', configQuerySchema),
    async (c) => {
      const userContext = c.get('latticeUserContext');
      const result = await service.setCapabilityEnabled({
        body: c.req.valid('json'),
        params: { capabilityId: c.req.param('capabilityId') },
        query: c.req.valid('query'),
        userContext,
        requestId: c.get('requestId') ?? crypto.randomUUID(),
      });
      return c.json(result.data ?? result.error, result.status as any);
    }
  );
  
  // ─────────────────────────────────────────────────────────────────────────
  // AI Tools
  // ─────────────────────────────────────────────────────────────────────────
  
  app.get('/ai-tools', async (c) => {
    const userContext = c.get('latticeUserContext');
    const query = c.req.query();
    const result = await service.listAiTools({
      body: undefined as never,
      params: {},
      query: { includeDisabled: query.includeDisabled === 'true' },
      userContext,
      requestId: c.get('requestId') ?? crypto.randomUUID(),
    });
    return c.json(result.data ?? result.error, result.status as any);
  });
  
  app.patch(
    '/ai-tools/:toolName/enabled',
    zValidator('json', z.object({ enabled: z.boolean(), reason: z.string().optional() })),
    zValidator('query', configQuerySchema),
    async (c) => {
      const userContext = c.get('latticeUserContext');
      const result = await service.setAiToolEnabled({
        body: c.req.valid('json'),
        params: { toolName: c.req.param('toolName') },
        query: c.req.valid('query'),
        userContext,
        requestId: c.get('requestId') ?? crypto.randomUUID(),
      });
      return c.json(result.data ?? result.error, result.status as any);
    }
  );
  
  app.get('/ai-tools/stats', async (c) => {
    const userContext = c.get('latticeUserContext');
    const query = c.req.query();
    const result = await service.getAiToolStats({
      body: undefined as never,
      params: { toolName: query.toolName },
      query: {
        from: query.from,
        to: query.to,
        groupBy: query.groupBy as any,
      },
      userContext,
      requestId: c.get('requestId') ?? crypto.randomUUID(),
    });
    return c.json(result.data ?? result.error, result.status as any);
  });
  
  // ─────────────────────────────────────────────────────────────────────────
  // Surfaces & Experiences
  // ─────────────────────────────────────────────────────────────────────────
  
  app.get('/surfaces', async (c) => {
    const userContext = c.get('latticeUserContext');
    const result = await service.listSurfaces({
      body: undefined as never,
      params: {},
      query: {},
      userContext,
      requestId: c.get('requestId') ?? crypto.randomUUID(),
    });
    return c.json(result.data ?? result.error, result.status as any);
  });
  
  app.get('/experiences', async (c) => {
    const userContext = c.get('latticeUserContext');
    const result = await service.listExperiences({
      body: undefined as never,
      params: {},
      query: {},
      userContext,
      requestId: c.get('requestId') ?? crypto.randomUUID(),
    });
    return c.json(result.data ?? result.error, result.status as any);
  });
  
  // ─────────────────────────────────────────────────────────────────────────
  // Variants
  // ─────────────────────────────────────────────────────────────────────────
  
  app.get('/variants/active', async (c) => {
    const userContext = c.get('latticeUserContext');
    const query = c.req.query();
    const result = await service.getActiveVariant({
      body: undefined as never,
      params: {},
      query: { scope: query.scope as any },
      userContext,
      requestId: c.get('requestId') ?? crypto.randomUUID(),
    });
    return c.json(result.data ?? result.error, result.status as any);
  });
  
  app.put(
    '/variants/active',
    zValidator('json', z.object({ variant: z.string(), reason: z.string().optional() })),
    zValidator('query', configQuerySchema),
    async (c) => {
      const userContext = c.get('latticeUserContext');
      const result = await service.setActiveVariant({
        body: c.req.valid('json'),
        params: {},
        query: c.req.valid('query'),
        userContext,
        requestId: c.get('requestId') ?? crypto.randomUUID(),
      });
      return c.json(result.data ?? result.error, result.status as any);
    }
  );
  
  // ─────────────────────────────────────────────────────────────────────────
  // Audit Log
  // ─────────────────────────────────────────────────────────────────────────
  
  app.get('/audit', async (c) => {
    const userContext = c.get('latticeUserContext');
    const query = c.req.query();
    const result = await service.getAuditLog({
      body: undefined as never,
      params: {},
      query: {
        entityType: query.entityType,
        entityId: query.entityId,
        userId: query.userId,
        from: query.from,
        to: query.to,
        page: query.page ? parseInt(query.page) : undefined,
        pageSize: query.pageSize ? parseInt(query.pageSize) : undefined,
      },
      userContext,
      requestId: c.get('requestId') ?? crypto.randomUUID(),
    });
    return c.json(result.data ?? result.error, result.status as any);
  });
  
  // ─────────────────────────────────────────────────────────────────────────
  // OpenAPI
  // ─────────────────────────────────────────────────────────────────────────
  
  if (options.openapi) {
    app.get('/openapi.json', (c) => {
      return c.json(generateOpenApiSpec(options.prefix));
    });
  }
  
  return app;
}

// ─────────────────────────────────────────────────────────────────────────────
// Auth Middleware
// ─────────────────────────────────────────────────────────────────────────────

// @lattice/middleware-api/src/adapters/hono/middleware.ts

import { Context, Next } from 'hono';
import { ApiUserContext } from '../../core/LatticeApiService';

export interface AuthConfig {
  /**
   * Extract user context from request
   */
  extractContext: (c: Context) => Promise<ApiUserContext>;
  
  /**
   * Verify request is authenticated (return false to reject)
   */
  verify: (c: Context) => Promise<boolean>;
  
  /**
   * Paths that don't require authentication
   */
  publicPaths?: string[];
}

declare module 'hono' {
  interface ContextVariableMap {
    latticeUserContext: ApiUserContext;
    requestId: string;
  }
}

export function createAuthMiddleware(config: AuthConfig) {
  return async (c: Context, next: Next) => {
    // Set request ID
    c.set('requestId', c.req.header('x-request-id') ?? crypto.randomUUID());
    
    // Check if path is public
    const path = c.req.path;
    if (config.publicPaths?.some(p => path.startsWith(p) || path === p)) {
      return next();
    }
    
    // Verify authentication
    const isAuthenticated = await config.verify(c);
    if (!isAuthenticated) {
      return c.json({ error: { code: 'UNAUTHORIZED', message: 'Authentication required' } }, 401);
    }
    
    // Extract user context
    const userContext = await config.extractContext(c);
    c.set('latticeUserContext', userContext);
    
    return next();
  };
}
```

### Usage Example with Hono

```typescript
// my-app/src/api/index.ts

import { Hono } from 'hono';
import { LatticeRuntime } from '@lattice/core';
import { createLatticeRoutes } from '@lattice/middleware-api/hono';
import { AzureSqlProvider } from '@lattice/persistence-azure-sql';
import { verifyJwt, extractUserFromJwt } from './auth';
import latticeConfig from '../lattice.config';

const app = new Hono();

// Initialize Lattice runtime
const persistence = new AzureSqlProvider({
  connectionString: process.env.DATABASE_URL!,
});

const runtime = new LatticeRuntime({
  config: latticeConfig,
  persistence,
});

await runtime.initialize();

// Create Lattice API routes
const latticeRoutes = createLatticeRoutes({
  service: {
    runtime,
    auth: {
      extractContext: async (c) => extractUserFromJwt(c.req.header('Authorization')),
      verify: async (c) => verifyJwt(c.req.header('Authorization')),
    },
    adminScope: 'tenant-admin',  // Minimum scope required
    auditEnabled: true,
  },
  auth: {
    verify: async (c) => verifyJwt(c.req.header('Authorization')),
    extractContext: async (c) => extractUserFromJwt(c.req.header('Authorization')),
    publicPaths: ['/health'],
  },
  prefix: '/api/lattice',
  openapi: true,
});

// Mount Lattice routes
app.route('/api/lattice', latticeRoutes);

// Your other routes
app.get('/', (c) => c.text('Hello!'));

export default app;
```

---

## Data Middleware

### Persistence Provider Interface

```typescript
// @lattice/core/src/persistence/types.ts

export interface PersistenceProvider {
  /**
   * Provider identifier
   */
  id: string;
  
  /**
   * Initialize the provider
   */
  initialize(config: Record<string, unknown>): Promise<void>;
  
  /**
   * Check if provider is ready
   */
  isReady(): boolean;
  
  /**
   * Setup required data structures (tables, containers, etc.)
   * Should be idempotent
   */
  setup(): Promise<SetupResult>;
  
  /**
   * Run migrations if needed
   */
  migrate(): Promise<MigrationResult>;
  
  // ─────────────────────────────────────────────────────────────────────────
  // Configuration CRUD
  // ─────────────────────────────────────────────────────────────────────────
  
  getConfig<T>(params: GetConfigParams): Promise<ConfigValue<T> | null>;
  
  setConfig<T>(params: SetConfigParams<T>): Promise<void>;
  
  deleteConfig(params: DeleteConfigParams): Promise<void>;
  
  listConfigs(params: ListConfigsParams): Promise<ConfigListItem[]>;
  
  // ─────────────────────────────────────────────────────────────────────────
  // Subscriptions (for real-time updates)
  // ─────────────────────────────────────────────────────────────────────────
  
  subscribe(callback: (change: ConfigChange) => void): () => void;
  
  // ─────────────────────────────────────────────────────────────────────────
  // Audit Log (optional)
  // ─────────────────────────────────────────────────────────────────────────
  
  createAuditLog?(entry: AuditLogEntry): Promise<void>;
  
  getAuditLog?(params: GetAuditLogParams): Promise<AuditLogResult>;
  
  // ─────────────────────────────────────────────────────────────────────────
  // AI Tool Usage (optional)
  // ─────────────────────────────────────────────────────────────────────────
  
  recordAiToolUsage?(usage: AiToolUsage): Promise<void>;
  
  getAiToolStats?(params: GetAiToolStatsParams): Promise<AiToolStats>;
  
  // ─────────────────────────────────────────────────────────────────────────
  // Cleanup
  // ─────────────────────────────────────────────────────────────────────────
  
  destroy(): Promise<void>;
}

export interface GetConfigParams {
  entityType: 'surface' | 'experience' | 'capability' | 'feature' | 'ai-tool' | 'variant' | 'scope';
  entityId: string;
  scope?: ConfigScope;
}

export interface SetConfigParams<T> {
  entityType: string;
  entityId: string;
  value: T;
  scope: ConfigScope;
  metadata?: {
    modifiedBy: string;
    reason?: string;
  };
}

export interface DeleteConfigParams {
  entityType: string;
  entityId: string;
  scope: ConfigScope;
}

export interface ListConfigsParams {
  entityType?: string;
  scope?: ConfigScope;
}

export interface ConfigScope {
  global?: boolean;
  tenantId?: string;
  userId?: string;
}

export interface ConfigValue<T> {
  value: T;
  scope: ConfigScope;
  source: 'file' | 'persisted';
  metadata?: {
    modifiedBy?: string;
    modifiedAt?: Date;
    reason?: string;
  };
}

export interface ConfigListItem {
  entityType: string;
  entityId: string;
  value: unknown;
  scope: ConfigScope;
  modifiedAt?: Date;
}

export interface ConfigChange {
  entityType: string;
  entityId: string;
  scope: ConfigScope;
  previousValue: unknown;
  newValue: unknown;
  timestamp: Date;
}

export interface SetupResult {
  success: boolean;
  created: string[];
  errors: Array<{ resource: string; error: string }>;
}

export interface MigrationResult {
  success: boolean;
  migrationsRun: string[];
  errors: Array<{ migration: string; error: string }>;
}

export interface AuditLogEntry {
  action: string;
  entityType: string;
  entityId: string;
  userId: string;
  tenantId?: string;
  details: unknown;
  requestId: string;
  timestamp?: Date;
}

export interface GetAuditLogParams {
  entityType?: string;
  entityId?: string;
  userId?: string;
  tenantId?: string;
  from?: Date;
  to?: Date;
  page?: number;
  pageSize?: number;
}

export interface AuditLogResult {
  entries: AuditLogEntry[];
  page: number;
  pageSize: number;
  total: number;
}

export interface AiToolUsage {
  toolName: string;
  setId: string;
  capabilityId: string;
  actionId: string;
  userId: string;
  tenantId?: string;
  params: unknown;
  result?: unknown;
  error?: string;
  duration: number;
  isAiInvocation: boolean;
}

export interface GetAiToolStatsParams {
  toolName?: string;
  tenantId?: string;
  from?: Date;
  to?: Date;
  groupBy: 'day' | 'week' | 'month';
}

export interface AiToolStats {
  totalCalls: number;
  successRate: number;
  averageDuration: number;
  byTool: Array<{
    toolName: string;
    calls: number;
    errors: number;
    avgDuration: number;
  }>;
  timeSeries: Array<{
    period: string;
    calls: number;
    errors: number;
  }>;
}
```

### Local Persistence Provider (Development)

```typescript
// @lattice/persistence-local/src/index.ts

import * as fs from 'fs/promises';
import * as path from 'path';
import { watch, FSWatcher } from 'fs';
import {
  PersistenceProvider,
  GetConfigParams,
  SetConfigParams,
  DeleteConfigParams,
  ListConfigsParams,
  ConfigValue,
  ConfigListItem,
  ConfigChange,
  SetupResult,
  MigrationResult,
  AuditLogEntry,
  GetAuditLogParams,
  AuditLogResult,
  AiToolUsage,
  GetAiToolStatsParams,
  AiToolStats,
} from '@lattice/core';

export interface LocalPersistenceProviderConfig {
  /**
   * Directory to persist data (optional)
   * If not provided, data is only kept in memory
   * @default undefined (memory-only)
   */
  dataDir?: string;
  
  /**
   * Whether to watch for file changes and reload
   * Only applicable when dataDir is set
   * @default true
   */
  watchForChanges?: boolean;
  
  /**
   * Pretty print JSON files (easier to read/edit manually)
   * @default true
   */
  prettyPrint?: boolean;
  
  /**
   * Debounce time for file writes (ms)
   * Prevents excessive disk writes during rapid updates
   * @default 100
   */
  writeDebounce?: number;
  
  /**
   * Maximum audit log entries to keep in memory
   * @default 1000
   */
  maxAuditLogEntries?: number;
  
  /**
   * Maximum AI tool usage entries to keep in memory
   * @default 10000
   */
  maxAiToolUsageEntries?: number;
}

interface StoredData {
  configs: Map<string, ConfigValue<unknown>>;
  auditLog: AuditLogEntry[];
  aiToolUsage: AiToolUsage[];
}

export class LocalPersistenceProvider implements PersistenceProvider {
  readonly id = '@lattice/persistence-local';
  
  private config: Required<LocalPersistenceProviderConfig>;
  private ready = false;
  private data: StoredData = {
    configs: new Map(),
    auditLog: [],
    aiToolUsage: [],
  };
  private subscribers = new Set<(change: ConfigChange) => void>();
  private fileWatcher?: FSWatcher;
  private writeTimeout?: NodeJS.Timeout;
  private pendingWrites = new Set<string>();
  
  constructor(config: LocalPersistenceProviderConfig = {}) {
    this.config = {
      dataDir: config.dataDir,
      watchForChanges: config.watchForChanges ?? true,
      prettyPrint: config.prettyPrint ?? true,
      writeDebounce: config.writeDebounce ?? 100,
      maxAuditLogEntries: config.maxAuditLogEntries ?? 1000,
      maxAiToolUsageEntries: config.maxAiToolUsageEntries ?? 10000,
    };
  }
  
  async initialize(): Promise<void> {
    if (this.config.dataDir) {
      // Ensure data directory exists
      await fs.mkdir(this.config.dataDir, { recursive: true });
      
      // Load existing data from disk
      await this.loadFromDisk();
      
      // Watch for changes
      if (this.config.watchForChanges) {
        this.startWatching();
      }
    }
    
    this.ready = true;
    console.log(`[Lattice Local] Initialized ${this.config.dataDir ? `with persistence at ${this.config.dataDir}` : 'in memory-only mode'}`);
  }
  
  isReady(): boolean {
    return this.ready;
  }
  
  // ─────────────────────────────────────────────────────────────────────────
  // Setup & Migrations
  // ─────────────────────────────────────────────────────────────────────────
  
  async setup(): Promise<SetupResult> {
    const created: string[] = [];
    
    if (this.config.dataDir) {
      const dirs = ['configs', 'audit', 'usage'];
      for (const dir of dirs) {
        const dirPath = path.join(this.config.dataDir, dir);
        await fs.mkdir(dirPath, { recursive: true });
        created.push(dirPath);
      }
    }
    
    return {
      success: true,
      created,
      errors: [],
    };
  }
  
  async migrate(): Promise<MigrationResult> {
    // Local provider doesn't require migrations
    return {
      success: true,
      migrationsRun: [],
      errors: [],
    };
  }
  
  // ─────────────────────────────────────────────────────────────────────────
  // Configuration CRUD
  // ─────────────────────────────────────────────────────────────────────────
  
  async getConfig<T>(params: GetConfigParams): Promise<ConfigValue<T> | null> {
    const key = this.buildKey(params);
    const config = this.data.configs.get(key);
    return config as ConfigValue<T> | null;
  }
  
  async setConfig<T>(params: SetConfigParams<T>): Promise<void> {
    const key = this.buildKey(params);
    const previousValue = this.data.configs.get(key);
    
    const configValue: ConfigValue<T> = {
      value: params.value,
      scope: params.scope,
      source: 'persisted',
      metadata: {
        modifiedBy: params.metadata?.modifiedBy,
        modifiedAt: new Date(),
        reason: params.metadata?.reason,
      },
    };
    
    this.data.configs.set(key, configValue);
    
    // Persist to disk
    if (this.config.dataDir) {
      this.scheduleDiskWrite('configs');
    }
    
    // Notify subscribers
    const change: ConfigChange = {
      entityType: params.entityType,
      entityId: params.entityId,
      scope: params.scope,
      previousValue: previousValue?.value,
      newValue: params.value,
      timestamp: new Date(),
    };
    this.notifySubscribers(change);
  }
  
  async deleteConfig(params: DeleteConfigParams): Promise<void> {
    const key = this.buildKey(params);
    const previousValue = this.data.configs.get(key);
    
    this.data.configs.delete(key);
    
    // Persist to disk
    if (this.config.dataDir) {
      this.scheduleDiskWrite('configs');
    }
    
    // Notify subscribers
    if (previousValue) {
      const change: ConfigChange = {
        entityType: params.entityType,
        entityId: params.entityId,
        scope: params.scope,
        previousValue: previousValue.value,
        newValue: undefined,
        timestamp: new Date(),
      };
      this.notifySubscribers(change);
    }
  }
  
  async listConfigs(params: ListConfigsParams): Promise<ConfigListItem[]> {
    const items: ConfigListItem[] = [];
    
    for (const [key, config] of this.data.configs.entries()) {
      const [entityType, entityId] = this.parseKey(key);
      
      // Apply filters
      if (params.entityType && entityType !== params.entityType) continue;
      if (params.scope?.global && !config.scope.global) continue;
      if (params.scope?.tenantId && config.scope.tenantId !== params.scope.tenantId) continue;
      if (params.scope?.userId && config.scope.userId !== params.scope.userId) continue;
      
      items.push({
        entityType,
        entityId,
        value: config.value,
        scope: config.scope,
        modifiedAt: config.metadata?.modifiedAt,
      });
    }
    
    return items;
  }
  
  // ─────────────────────────────────────────────────────────────────────────
  // Subscriptions
  // ─────────────────────────────────────────────────────────────────────────
  
  subscribe(callback: (change: ConfigChange) => void): () => void {
    this.subscribers.add(callback);
    return () => this.subscribers.delete(callback);
  }
  
  private notifySubscribers(change: ConfigChange): void {
    for (const callback of this.subscribers) {
      try {
        callback(change);
      } catch (error) {
        console.error('[Lattice Local] Error in config change subscriber:', error);
      }
    }
  }
  
  // ─────────────────────────────────────────────────────────────────────────
  // Audit Log
  // ─────────────────────────────────────────────────────────────────────────
  
  async createAuditLog(entry: AuditLogEntry): Promise<void> {
    const fullEntry = {
      ...entry,
      timestamp: entry.timestamp ?? new Date(),
    };
    
    this.data.auditLog.unshift(fullEntry);
    
    // Trim if exceeds max
    if (this.data.auditLog.length > this.config.maxAuditLogEntries) {
      this.data.auditLog = this.data.auditLog.slice(0, this.config.maxAuditLogEntries);
    }
    
    // Persist to disk
    if (this.config.dataDir) {
      this.scheduleDiskWrite('audit');
    }
  }
  
  async getAuditLog(params: GetAuditLogParams): Promise<AuditLogResult> {
    let entries = [...this.data.auditLog];
    
    // Apply filters
    if (params.entityType) {
      entries = entries.filter(e => e.entityType === params.entityType);
    }
    if (params.entityId) {
      entries = entries.filter(e => e.entityId === params.entityId);
    }
    if (params.userId) {
      entries = entries.filter(e => e.userId === params.userId);
    }
    if (params.tenantId) {
      entries = entries.filter(e => e.tenantId === params.tenantId);
    }
    if (params.from) {
      entries = entries.filter(e => e.timestamp && e.timestamp >= params.from!);
    }
    if (params.to) {
      entries = entries.filter(e => e.timestamp && e.timestamp <= params.to!);
    }
    
    // Paginate
    const page = params.page ?? 1;
    const pageSize = params.pageSize ?? 50;
    const total = entries.length;
    const start = (page - 1) * pageSize;
    entries = entries.slice(start, start + pageSize);
    
    return {
      entries,
      page,
      pageSize,
      total,
    };
  }
  
  // ─────────────────────────────────────────────────────────────────────────
  // AI Tool Usage
  // ─────────────────────────────────────────────────────────────────────────
  
  async recordAiToolUsage(usage: AiToolUsage): Promise<void> {
    const fullUsage = {
      ...usage,
      timestamp: new Date(),
    };
    
    this.data.aiToolUsage.unshift(fullUsage as any);
    
    // Trim if exceeds max
    if (this.data.aiToolUsage.length > this.config.maxAiToolUsageEntries) {
      this.data.aiToolUsage = this.data.aiToolUsage.slice(0, this.config.maxAiToolUsageEntries);
    }
    
    // Persist to disk
    if (this.config.dataDir) {
      this.scheduleDiskWrite('usage');
    }
  }
  
  async getAiToolStats(params: GetAiToolStatsParams): Promise<AiToolStats> {
    let usages = [...this.data.aiToolUsage] as Array<AiToolUsage & { timestamp: Date }>;
    
    // Apply filters
    if (params.toolName) {
      usages = usages.filter(u => u.toolName === params.toolName);
    }
    if (params.tenantId) {
      usages = usages.filter(u => u.tenantId === params.tenantId);
    }
    if (params.from) {
      usages = usages.filter(u => u.timestamp >= params.from!);
    }
    if (params.to) {
      usages = usages.filter(u => u.timestamp <= params.to!);
    }
    
    // Calculate stats
    const totalCalls = usages.length;
    const errors = usages.filter(u => !!u.error).length;
    const successRate = totalCalls > 0 ? ((totalCalls - errors) / totalCalls) * 100 : 0;
    const averageDuration = totalCalls > 0 
      ? usages.reduce((sum, u) => sum + u.duration, 0) / totalCalls 
      : 0;
    
    // By tool
    const byToolMap = new Map<string, { calls: number; errors: number; totalDuration: number }>();
    for (const usage of usages) {
      const existing = byToolMap.get(usage.toolName) ?? { calls: 0, errors: 0, totalDuration: 0 };
      existing.calls++;
      if (usage.error) existing.errors++;
      existing.totalDuration += usage.duration;
      byToolMap.set(usage.toolName, existing);
    }
    
    const byTool = Array.from(byToolMap.entries()).map(([toolName, stats]) => ({
      toolName,
      calls: stats.calls,
      errors: stats.errors,
      avgDuration: stats.calls > 0 ? stats.totalDuration / stats.calls : 0,
    }));
    
    // Time series
    const timeSeriesMap = new Map<string, { calls: number; errors: number }>();
    for (const usage of usages) {
      const period = usage.timestamp.toISOString().split('T')[0];
      const existing = timeSeriesMap.get(period) ?? { calls: 0, errors: 0 };
      existing.calls++;
      if (usage.error) existing.errors++;
      timeSeriesMap.set(period, existing);
    }
    
    const timeSeries = Array.from(timeSeriesMap.entries())
      .map(([period, stats]) => ({ period, ...stats }))
      .sort((a, b) => a.period.localeCompare(b.period));
    
    return {
      totalCalls,
      successRate,
      averageDuration,
      byTool,
      timeSeries,
    };
  }
  
  // ─────────────────────────────────────────────────────────────────────────
  // Disk Persistence
  // ─────────────────────────────────────────────────────────────────────────
  
  private async loadFromDisk(): Promise<void> {
    if (!this.config.dataDir) return;
    
    try {
      // Load configs
      const configsPath = path.join(this.config.dataDir, 'configs', 'data.json');
      try {
        const configsData = await fs.readFile(configsPath, 'utf-8');
        const parsed = JSON.parse(configsData);
        this.data.configs = new Map(Object.entries(parsed).map(([k, v]) => {
          // Restore Date objects
          const config = v as ConfigValue<unknown>;
          if (config.metadata?.modifiedAt) {
            config.metadata.modifiedAt = new Date(config.metadata.modifiedAt);
          }
          return [k, config];
        }));
        console.log(`[Lattice Local] Loaded ${this.data.configs.size} configs from disk`);
      } catch (e: any) {
        if (e.code !== 'ENOENT') throw e;
      }
      
      // Load audit log
      const auditPath = path.join(this.config.dataDir, 'audit', 'data.json');
      try {
        const auditData = await fs.readFile(auditPath, 'utf-8');
        this.data.auditLog = JSON.parse(auditData).map((e: any) => ({
          ...e,
          timestamp: e.timestamp ? new Date(e.timestamp) : undefined,
        }));
        console.log(`[Lattice Local] Loaded ${this.data.auditLog.length} audit entries from disk`);
      } catch (e: any) {
        if (e.code !== 'ENOENT') throw e;
      }
      
      // Load AI tool usage
      const usagePath = path.join(this.config.dataDir, 'usage', 'data.json');
      try {
        const usageData = await fs.readFile(usagePath, 'utf-8');
        this.data.aiToolUsage = JSON.parse(usageData).map((e: any) => ({
          ...e,
          timestamp: e.timestamp ? new Date(e.timestamp) : undefined,
        }));
        console.log(`[Lattice Local] Loaded ${this.data.aiToolUsage.length} usage entries from disk`);
      } catch (e: any) {
        if (e.code !== 'ENOENT') throw e;
      }
    } catch (error) {
      console.error('[Lattice Local] Error loading from disk:', error);
    }
  }
  
  private scheduleDiskWrite(type: 'configs' | 'audit' | 'usage'): void {
    this.pendingWrites.add(type);
    
    if (this.writeTimeout) {
      clearTimeout(this.writeTimeout);
    }
    
    this.writeTimeout = setTimeout(() => {
      this.flushToDisk();
    }, this.config.writeDebounce);
  }
  
  private async flushToDisk(): Promise<void> {
    if (!this.config.dataDir) return;
    
    const types = Array.from(this.pendingWrites);
    this.pendingWrites.clear();
    
    const indent = this.config.prettyPrint ? 2 : undefined;
    
    for (const type of types) {
      try {
        switch (type) {
          case 'configs': {
            const configsPath = path.join(this.config.dataDir, 'configs', 'data.json');
            const configsObj = Object.fromEntries(this.data.configs.entries());
            await fs.writeFile(configsPath, JSON.stringify(configsObj, null, indent));
            break;
          }
          case 'audit': {
            const auditPath = path.join(this.config.dataDir, 'audit', 'data.json');
            await fs.writeFile(auditPath, JSON.stringify(this.data.auditLog, null, indent));
            break;
          }
          case 'usage': {
            const usagePath = path.join(this.config.dataDir, 'usage', 'data.json');
            await fs.writeFile(usagePath, JSON.stringify(this.data.aiToolUsage, null, indent));
            break;
          }
        }
      } catch (error) {
        console.error(`[Lattice Local] Error writing ${type} to disk:`, error);
      }
    }
  }
  
  private startWatching(): void {
    if (!this.config.dataDir) return;
    
    const configsPath = path.join(this.config.dataDir, 'configs', 'data.json');
    
    try {
      this.fileWatcher = watch(configsPath, async (eventType) => {
        if (eventType === 'change') {
          console.log('[Lattice Local] Config file changed, reloading...');
          const previousConfigs = new Map(this.data.configs);
          await this.loadFromDisk();
          
          // Detect and notify changes
          for (const [key, newConfig] of this.data.configs.entries()) {
            const previousConfig = previousConfigs.get(key);
            if (JSON.stringify(previousConfig?.value) !== JSON.stringify(newConfig.value)) {
              const [entityType, entityId] = this.parseKey(key);
              this.notifySubscribers({
                entityType,
                entityId,
                scope: newConfig.scope,
                previousValue: previousConfig?.value,
                newValue: newConfig.value,
                timestamp: new Date(),
              });
            }
          }
        }
      });
    } catch (error) {
      // File might not exist yet, that's ok
    }
  }
  
  // ─────────────────────────────────────────────────────────────────────────
  // Cleanup
  // ─────────────────────────────────────────────────────────────────────────
  
  async destroy(): Promise<void> {
    // Flush any pending writes
    if (this.writeTimeout) {
      clearTimeout(this.writeTimeout);
    }
    if (this.pendingWrites.size > 0) {
      await this.flushToDisk();
    }
    
    // Stop watching
    if (this.fileWatcher) {
      this.fileWatcher.close();
    }
    
    this.data.configs.clear();
    this.data.auditLog = [];
    this.data.aiToolUsage = [];
    this.subscribers.clear();
    this.ready = false;
  }
  
  // ─────────────────────────────────────────────────────────────────────────
  // Helpers
  // ─────────────────────────────────────────────────────────────────────────
  
  private buildKey(params: { entityType: string; entityId: string; scope?: { global?: boolean; tenantId?: string; userId?: string } }): string {
    const scope = params.scope ?? {};
    const scopePart = scope.global 
      ? 'global' 
      : scope.userId 
        ? `t:${scope.tenantId ?? 'default'}:u:${scope.userId}`
        : scope.tenantId 
          ? `t:${scope.tenantId}`
          : 'global';
    
    return `${params.entityType}::${params.entityId}::${scopePart}`;
  }
  
  private parseKey(key: string): [string, string] {
    const parts = key.split('::');
    return [parts[0], parts[1]];
  }
  
  // ─────────────────────────────────────────────────────────────────────────
  // Development Utilities
  // ─────────────────────────────────────────────────────────────────────────
  
  /**
   * Clear all data (useful for testing)
   */
  async clear(): Promise<void> {
    this.data.configs.clear();
    this.data.auditLog = [];
    this.data.aiToolUsage = [];
    
    if (this.config.dataDir) {
      await this.flushToDisk();
    }
    
    console.log('[Lattice Local] All data cleared');
  }
  
  /**
   * Export all data as JSON (useful for debugging/backup)
   */
  async export(): Promise<{
    configs: Record<string, ConfigValue<unknown>>;
    auditLog: AuditLogEntry[];
    aiToolUsage: AiToolUsage[];
  }> {
    return {
      configs: Object.fromEntries(this.data.configs.entries()),
      auditLog: this.data.auditLog,
      aiToolUsage: this.data.aiToolUsage,
    };
  }
  
  /**
   * Import data from JSON (useful for seeding dev environment)
   */
  async import(data: {
    configs?: Record<string, ConfigValue<unknown>>;
    auditLog?: AuditLogEntry[];
    aiToolUsage?: AiToolUsage[];
  }): Promise<void> {
    if (data.configs) {
      for (const [key, value] of Object.entries(data.configs)) {
        this.data.configs.set(key, value);
      }
    }
    
    if (data.auditLog) {
      this.data.auditLog = data.auditLog.map(e => ({
        ...e,
        timestamp: e.timestamp ? new Date(e.timestamp) : undefined,
      }));
    }
    
    if (data.aiToolUsage) {
      this.data.aiToolUsage = data.aiToolUsage;
    }
    
    if (this.config.dataDir) {
      this.scheduleDiskWrite('configs');
      this.scheduleDiskWrite('audit');
      this.scheduleDiskWrite('usage');
    }
    
    console.log('[Lattice Local] Data imported');
  }
  
  /**
   * Get the data directory path
   */
  getDataDir(): string | undefined {
    return this.config.dataDir;
  }
  
  /**
   * Dump current state to console (debugging)
   */
  dump(): void {
    console.log('\n[Lattice Local] Current State:');
    console.log('─'.repeat(50));
    console.log(`Configs: ${this.data.configs.size}`);
    for (const [key, config] of this.data.configs.entries()) {
      console.log(`  ${key}: ${JSON.stringify(config.value)}`);
    }
    console.log(`Audit Log Entries: ${this.data.auditLog.length}`);
    console.log(`AI Tool Usage Entries: ${this.data.aiToolUsage.length}`);
    console.log('─'.repeat(50) + '\n');
  }
}
```

#### Package Structure

```
@lattice/persistence-local/
├── package.json
├── src/
│   ├── index.ts                    → LocalPersistenceProvider
│   └── cli.ts                      → Dev CLI utilities
├── README.md
└── tsconfig.json
```

#### Development CLI

```typescript
// @lattice/persistence-local/src/cli.ts

import { Command } from 'commander';
import { LocalPersistenceProvider } from './index';
import * as fs from 'fs/promises';
import * as path from 'path';

const program = new Command();

program
  .name('lattice-local')
  .description('Lattice local persistence CLI for development')
  .version('1.0.0');

program
  .command('init')
  .description('Initialize local data directory')
  .option('-d, --data-dir <path>', 'Data directory path', './.lattice')
  .action(async (options) => {
    const provider = new LocalPersistenceProvider({ dataDir: options.dataDir });
    await provider.initialize();
    const result = await provider.setup();
    
    console.log('✅ Local Lattice data directory initialized');
    console.log(`   Location: ${path.resolve(options.dataDir)}`);
    console.log(`   Created: ${result.created.join(', ')}`);
    
    // Create .gitignore if it doesn't exist
    const gitignorePath = path.join(options.dataDir, '.gitignore');
    try {
      await fs.access(gitignorePath);
    } catch {
      await fs.writeFile(gitignorePath, '# Lattice local data\n*.json\n');
      console.log('   Added .gitignore');
    }
    
    await provider.destroy();
  });

program
  .command('clear')
  .description('Clear all local data')
  .option('-d, --data-dir <path>', 'Data directory path', './.lattice')
  .option('-y, --yes', 'Skip confirmation')
  .action(async (options) => {
    if (!options.yes) {
      const readline = await import('readline');
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      const answer = await new Promise<string>(resolve => {
        rl.question('⚠️  This will delete all local Lattice data. Continue? (y/N) ', resolve);
      });
      rl.close();
      
      if (answer.toLowerCase() !== 'y') {
        console.log('Cancelled.');
        return;
      }
    }
    
    const provider = new LocalPersistenceProvider({ dataDir: options.dataDir });
    await provider.initialize();
    await provider.clear();
    await provider.destroy();
    
    console.log('✅ All local data cleared');
  });

program
  .command('dump')
  .description('Dump all local data to console')
  .option('-d, --data-dir <path>', 'Data directory path', './.lattice')
  .action(async (options) => {
    const provider = new LocalPersistenceProvider({ dataDir: options.dataDir });
    await provider.initialize();
    provider.dump();
    await provider.destroy();
  });

program
  .command('export')
  .description('Export all local data to a JSON file')
  .option('-d, --data-dir <path>', 'Data directory path', './.lattice')
  .option('-o, --output <file>', 'Output file path', './lattice-export.json')
  .action(async (options) => {
    const provider = new LocalPersistenceProvider({ dataDir: options.dataDir });
    await provider.initialize();
    
    const data = await provider.export();
    await fs.writeFile(options.output, JSON.stringify(data, null, 2));
    
    console.log(`✅ Exported to ${options.output}`);
    console.log(`   Configs: ${Object.keys(data.configs).length}`);
    console.log(`   Audit Log: ${data.auditLog.length}`);
    console.log(`   AI Tool Usage: ${data.aiToolUsage.length}`);
    
    await provider.destroy();
  });

program
  .command('import')
  .description('Import data from a JSON file')
  .option('-d, --data-dir <path>', 'Data directory path', './.lattice')
  .requiredOption('-i, --input <file>', 'Input file path')
  .action(async (options) => {
    const provider = new LocalPersistenceProvider({ dataDir: options.dataDir });
    await provider.initialize();
    
    const content = await fs.readFile(options.input, 'utf-8');
    const data = JSON.parse(content);
    
    await provider.import(data);
    
    console.log(`✅ Imported from ${options.input}`);
    
    await provider.destroy();
  });

program
  .command('seed')
  .description('Seed with sample development data')
  .option('-d, --data-dir <path>', 'Data directory path', './.lattice')
  .action(async (options) => {
    const provider = new LocalPersistenceProvider({ dataDir: options.dataDir });
    await provider.initialize();
    await provider.setup();
    
    // Add some sample configs
    await provider.setConfig({
      entityType: 'capability',
      entityId: '@myorg/sample-capability',
      value: { enabled: true, settings: { theme: 'dark' } },
      scope: { global: true },
      metadata: { modifiedBy: 'seed-script', reason: 'Development seed data' },
    });
    
    await provider.setConfig({
      entityType: 'ai-tool',
      entityId: 'sample_tool',
      value: { enabled: true },
      scope: { global: true },
      metadata: { modifiedBy: 'seed-script', reason: 'Development seed data' },
    });
    
    await provider.setConfig({
      entityType: 'variant',
      entityId: 'active',
      value: { variant: 'blue' },
      scope: { global: true },
      metadata: { modifiedBy: 'seed-script', reason: 'Development seed data' },
    });
    
    // Add sample tenant config
    await provider.setConfig({
      entityType: 'capability',
      entityId: '@myorg/sample-capability',
      value: { enabled: true, settings: { theme: 'light', customLogo: true } },
      scope: { tenantId: 'tenant-123' },
      metadata: { modifiedBy: 'seed-script', reason: 'Tenant-specific override' },
    });
    
    console.log('✅ Seeded with sample development data');
    provider.dump();
    
    await provider.destroy();
  });

program.parse();
```

#### Usage Examples

```typescript
// Development setup - memory only (fastest, no persistence)
const provider = new LocalPersistenceProvider();

// Development setup - with persistence (survives restarts)
const provider = new LocalPersistenceProvider({
  dataDir: './.lattice',
});

// Development setup - custom options
const provider = new LocalPersistenceProvider({
  dataDir: './.lattice',
  watchForChanges: true,      // Auto-reload when files change
  prettyPrint: true,          // Human-readable JSON files
  writeDebounce: 100,         // Debounce disk writes
  maxAuditLogEntries: 500,    // Keep last 500 audit entries
});

// Initialize and use
await provider.initialize();
await provider.setup();

// Use with Lattice runtime
const runtime = new LatticeRuntime({
  config: latticeConfig,
  persistence: provider,
});

// Development utilities
provider.dump();              // Log current state to console
await provider.clear();       // Clear all data
const data = await provider.export();  // Export for backup
await provider.import(data);  // Import from backup
```

#### CLI Usage

```bash
# Initialize local data directory
npx lattice-local init
npx lattice-local init --data-dir ./my-data

# Seed with sample data for development
npx lattice-local seed

# View current state
npx lattice-local dump

# Export data (for backup or sharing)
npx lattice-local export --output ./backup.json

# Import data
npx lattice-local import --input ./backup.json

# Clear all data
npx lattice-local clear
npx lattice-local clear --yes  # Skip confirmation
```

#### File Structure on Disk

When using disk persistence, the data directory looks like:

```
.lattice/
├── .gitignore              → Ignores JSON data files
├── configs/
│   └── data.json           → All configuration overrides
├── audit/
│   └── data.json           → Audit log entries
└── usage/
    └── data.json           → AI tool usage records
```

Example `configs/data.json`:
```json
{
  "capability::@myorg/order-management::global": {
    "value": {
      "enabled": true,
      "ai": {
        "enabled": true
      }
    },
    "scope": {
      "global": true
    },
    "source": "persisted",
    "metadata": {
      "modifiedBy": "admin@example.com",
      "modifiedAt": "2024-01-15T10:30:00.000Z",
      "reason": "Enable AI tools for order management"
    }
  },
  "capability::@myorg/order-management::t:tenant-123": {
    "value": {
      "enabled": true,
      "settings": {
        "maxOrdersPerPage": 50
      }
    },
    "scope": {
      "tenantId": "tenant-123"
    },
    "source": "persisted",
    "metadata": {
      "modifiedBy": "tenant-admin@tenant123.com",
      "modifiedAt": "2024-01-16T14:20:00.000Z"
    }
  }
}
```

---

### Azure Storage Provider

```typescript
// @lattice/persistence-azure-storage/src/index.ts

import { 
  BlobServiceClient, 
  ContainerClient,
  BlobClient,
} from '@azure/storage-blob';
import { 
  TableClient, 
  TableServiceClient,
  odata,
} from '@azure/data-tables';
import {
  PersistenceProvider,
  GetConfigParams,
  SetConfigParams,
  DeleteConfigParams,
  ListConfigsParams,
  ConfigValue,
  ConfigListItem,
  ConfigChange,
  SetupResult,
  MigrationResult,
  AuditLogEntry,
  GetAuditLogParams,
  AuditLogResult,
  AiToolUsage,
  GetAiToolStatsParams,
  AiToolStats,
} from '@lattice/core';

export interface AzureStorageProviderConfig {
  /**
   * Azure Storage connection string
   */
  connectionString: string;
  
  /**
   * Container name for config blobs
   * @default 'lattice-config'
   */
  configContainer?: string;
  
  /**
   * Table name for config index
   * @default 'LatticeConfigIndex'
   */
  configIndexTable?: string;
  
  /**
   * Table name for audit logs
   * @default 'LatticeAuditLog'
   */
  auditLogTable?: string;
  
  /**
   * Table name for AI tool usage
   * @default 'LatticeAiToolUsage'
   */
  aiToolUsageTable?: string;
  
  /**
   * Enable caching
   * @default true
   */
  cacheEnabled?: boolean;
  
  /**
   * Cache TTL in seconds
   * @default 300
   */
  cacheTtl?: number;
}

export class AzureStorageProvider implements PersistenceProvider {
  readonly id = '@lattice/persistence-azure-storage';
  
  private blobServiceClient: BlobServiceClient;
  private tableServiceClient: TableServiceClient;
  private configContainer: ContainerClient;
  private configIndexTable: TableClient;
  private auditLogTable: TableClient;
  private aiToolUsageTable: TableClient;
  private config: Required<AzureStorageProviderConfig>;
  private ready = false;
  private cache = new Map<string, { value: unknown; expiresAt: number }>();
  private subscribers = new Set<(change: ConfigChange) => void>();
  
  constructor(config: AzureStorageProviderConfig) {
    this.config = {
      connectionString: config.connectionString,
      configContainer: config.configContainer ?? 'lattice-config',
      configIndexTable: config.configIndexTable ?? 'LatticeConfigIndex',
      auditLogTable: config.auditLogTable ?? 'LatticeAuditLog',
      aiToolUsageTable: config.aiToolUsageTable ?? 'LatticeAiToolUsage',
      cacheEnabled: config.cacheEnabled ?? true,
      cacheTtl: config.cacheTtl ?? 300,
    };
    
    this.blobServiceClient = BlobServiceClient.fromConnectionString(config.connectionString);
    this.tableServiceClient = TableServiceClient.fromConnectionString(config.connectionString);
    
    this.configContainer = this.blobServiceClient.getContainerClient(this.config.configContainer);
    this.configIndexTable = TableClient.fromConnectionString(
      config.connectionString,
      this.config.configIndexTable
    );
    this.auditLogTable = TableClient.fromConnectionString(
      config.connectionString,
      this.config.auditLogTable
    );
    this.aiToolUsageTable = TableClient.fromConnectionString(
      config.connectionString,
      this.config.aiToolUsageTable
    );
  }
  
  async initialize(): Promise<void> {
    // Verify connection by listing containers
    await this.blobServiceClient.listContainers().next();
    this.ready = true;
  }
  
  isReady(): boolean {
    return this.ready;
  }
  
  // ─────────────────────────────────────────────────────────────────────────
  // Setup
  // ─────────────────────────────────────────────────────────────────────────
  
  async setup(): Promise<SetupResult> {
    const created: string[] = [];
    const errors: Array<{ resource: string; error: string }> = [];
    
    // Create blob container
    try {
      const containerExists = await this.configContainer.exists();
      if (!containerExists) {
        await this.configContainer.create();
        created.push(`Container: ${this.config.configContainer}`);
      }
    } catch (error) {
      errors.push({ resource: `Container: ${this.config.configContainer}`, error: String(error) });
    }
    
    // Create tables
    const tables = [
      { name: this.config.configIndexTable, client: this.configIndexTable },
      { name: this.config.auditLogTable, client: this.auditLogTable },
      { name: this.config.aiToolUsageTable, client: this.aiToolUsageTable },
    ];
    
    for (const table of tables) {
      try {
        await table.client.createTable();
        created.push(`Table: ${table.name}`);
      } catch (error: any) {
        // Ignore "TableAlreadyExists" error
        if (error.statusCode !== 409) {
          errors.push({ resource: `Table: ${table.name}`, error: String(error) });
        }
      }
    }
    
    return {
      success: errors.length === 0,
      created,
      errors,
    };
  }
  
  async migrate(): Promise<MigrationResult> {
    // Azure Storage doesn't require schema migrations
    // Future: could add data migrations here
    return {
      success: true,
      migrationsRun: [],
      errors: [],
    };
  }
  
  // ─────────────────────────────────────────────────────────────────────────
  // Configuration CRUD
  // ─────────────────────────────────────────────────────────────────────────
  
  async getConfig<T>(params: GetConfigParams): Promise<ConfigValue<T> | null> {
    const blobPath = this.buildBlobPath(params);
    
    // Check cache
    if (this.config.cacheEnabled) {
      const cached = this.cache.get(blobPath);
      if (cached && cached.expiresAt > Date.now()) {
        return cached.value as ConfigValue<T>;
      }
    }
    
    try {
      const blobClient = this.configContainer.getBlobClient(blobPath);
      const exists = await blobClient.exists();
      
      if (!exists) {
        return null;
      }
      
      const downloadResponse = await blobClient.download();
      const content = await this.streamToString(downloadResponse.readableStreamBody!);
      const data = JSON.parse(content);
      
      const result: ConfigValue<T> = {
        value: data.value,
        scope: params.scope ?? {},
        source: 'persisted',
        metadata: data.metadata,
      };
      
      // Update cache
      if (this.config.cacheEnabled) {
        this.cache.set(blobPath, {
          value: result,
          expiresAt: Date.now() + this.config.cacheTtl * 1000,
        });
      }
      
      return result;
    } catch (error: any) {
      if (error.statusCode === 404) {
        return null;
      }
      throw error;
    }
  }
  
  async setConfig<T>(params: SetConfigParams<T>): Promise<void> {
    const blobPath = this.buildBlobPath(params);
    const blobClient = this.configContainer.getBlockBlobClient(blobPath);
    
    // Get previous value for change notification
    const previousValue = await this.getConfig(params);
    
    const data = {
      entityType: params.entityType,
      entityId: params.entityId,
      value: params.value,
      scope: params.scope,
      metadata: {
        modifiedBy: params.metadata?.modifiedBy,
        modifiedAt: new Date().toISOString(),
        reason: params.metadata?.reason,
      },
    };
    
    const content = JSON.stringify(data, null, 2);
    await blobClient.upload(content, content.length, {
      blobHTTPHeaders: { blobContentType: 'application/json' },
    });
    
    // Update index table
    await this.configIndexTable.upsertEntity({
      partitionKey: params.entityType,
      rowKey: this.encodeRowKey(params.entityId, params.scope),
      entityId: params.entityId,
      blobPath,
      tenantId: params.scope.tenantId ?? '',
      userId: params.scope.userId ?? '',
      global: params.scope.global ?? false,
      modifiedAt: new Date(),
      modifiedBy: params.metadata?.modifiedBy ?? '',
    });
    
    // Invalidate cache
    this.cache.delete(blobPath);
    
    // Notify subscribers
    const change: ConfigChange = {
      entityType: params.entityType,
      entityId: params.entityId,
      scope: params.scope,
      previousValue: previousValue?.value,
      newValue: params.value,
      timestamp: new Date(),
    };
    this.notifySubscribers(change);
  }
  
  async deleteConfig(params: DeleteConfigParams): Promise<void> {
    const blobPath = this.buildBlobPath(params);
    const blobClient = this.configContainer.getBlobClient(blobPath);
    
    const previousValue = await this.getConfig(params as GetConfigParams);
    
    await blobClient.deleteIfExists();
    
    // Remove from index
    try {
      await this.configIndexTable.deleteEntity(
        params.entityType,
        this.encodeRowKey(params.entityId, params.scope)
      );
    } catch (error: any) {
      // Ignore if not found
      if (error.statusCode !== 404) {
        throw error;
      }
    }
    
    // Invalidate cache
    this.cache.delete(blobPath);
    
    // Notify subscribers
    if (previousValue) {
      const change: ConfigChange = {
        entityType: params.entityType,
        entityId: params.entityId,
        scope: params.scope,
        previousValue: previousValue.value,
        newValue: undefined,
        timestamp: new Date(),
      };
      this.notifySubscribers(change);
    }
  }
  
  async listConfigs(params: ListConfigsParams): Promise<ConfigListItem[]> {
    const items: ConfigListItem[] = [];
    
    let filter = '';
    
    if (params.entityType) {
      filter = odata`PartitionKey eq ${params.entityType}`;
    }
    
    if (params.scope?.tenantId) {
      const tenantFilter = odata`tenantId eq ${params.scope.tenantId}`;
      filter = filter ? `${filter} and ${tenantFilter}` : tenantFilter;
    }
    
    if (params.scope?.userId) {
      const userFilter = odata`userId eq ${params.scope.userId}`;
      filter = filter ? `${filter} and ${userFilter}` : userFilter;
    }
    
    if (params.scope?.global) {
      const globalFilter = odata`global eq true`;
      filter = filter ? `${filter} and ${globalFilter}` : globalFilter;
    }
    
    const entities = this.configIndexTable.listEntities({
      queryOptions: filter ? { filter } : undefined,
    });
    
    for await (const entity of entities) {
      // Fetch the actual config from blob
      const config = await this.getConfig({
        entityType: entity.partitionKey as string,
        entityId: entity.entityId as string,
        scope: {
          global: entity.global as boolean,
          tenantId: entity.tenantId as string || undefined,
          userId: entity.userId as string || undefined,
        },
      });
      
      if (config) {
        items.push({
          entityType: entity.partitionKey as string,
          entityId: entity.entityId as string,
          value: config.value,
          scope: config.scope,
          modifiedAt: entity.modifiedAt as Date,
        });
      }
    }
    
    return items;
  }
  
  // ─────────────────────────────────────────────────────────────────────────
  // Subscriptions
  // ─────────────────────────────────────────────────────────────────────────
  
  subscribe(callback: (change: ConfigChange) => void): () => void {
    this.subscribers.add(callback);
    return () => this.subscribers.delete(callback);
  }
  
  private notifySubscribers(change: ConfigChange): void {
    for (const callback of this.subscribers) {
      try {
        callback(change);
      } catch (error) {
        console.error('Error in config change subscriber:', error);
      }
    }
  }
  
  // ─────────────────────────────────────────────────────────────────────────
  // Audit Log
  // ─────────────────────────────────────────────────────────────────────────
  
  async createAuditLog(entry: AuditLogEntry): Promise<void> {
    const timestamp = entry.timestamp ?? new Date();
    
    await this.auditLogTable.createEntity({
      partitionKey: entry.tenantId ?? 'global',
      rowKey: `${timestamp.getTime()}_${entry.requestId}`,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      userId: entry.userId,
      details: JSON.stringify(entry.details),
      timestamp,
    });
  }
  
  async getAuditLog(params: GetAuditLogParams): Promise<AuditLogResult> {
    const filters: string[] = [];
    
    if (params.tenantId) {
      filters.push(odata`PartitionKey eq ${params.tenantId}`);
    }
    
    if (params.entityType) {
      filters.push(odata`entityType eq ${params.entityType}`);
    }
    
    if (params.entityId) {
      filters.push(odata`entityId eq ${params.entityId}`);
    }
    
    if (params.userId) {
      filters.push(odata`userId eq ${params.userId}`);
    }
    
    if (params.from) {
      filters.push(odata`timestamp ge ${params.from}`);
    }
    
    if (params.to) {
      filters.push(odata`timestamp le ${params.to}`);
    }
    
    const filter = filters.join(' and ') || undefined;
    
    const entities = this.auditLogTable.listEntities({
      queryOptions: { filter },
    });
    
    const allEntries: AuditLogEntry[] = [];
    
    for await (const entity of entities) {
      allEntries.push({
        action: entity.action as string,
        entityType: entity.entityType as string,
        entityId: entity.entityId as string,
        userId: entity.userId as string,
        tenantId: entity.partitionKey as string,
        details: JSON.parse(entity.details as string),
        requestId: (entity.rowKey as string).split('_')[1],
        timestamp: entity.timestamp as Date,
      });
    }
    
    // Sort by timestamp descending
    allEntries.sort((a, b) => (b.timestamp?.getTime() ?? 0) - (a.timestamp?.getTime() ?? 0));
    
    // Paginate
    const page = params.page ?? 1;
    const pageSize = params.pageSize ?? 50;
    const start = (page - 1) * pageSize;
    const paginatedEntries = allEntries.slice(start, start + pageSize);
    
    return {
      entries: paginatedEntries,
      page,
      pageSize,
      total: allEntries.length,
    };
  }
  
  // ─────────────────────────────────────────────────────────────────────────
  // AI Tool Usage
  // ─────────────────────────────────────────────────────────────────────────
  
  async recordAiToolUsage(usage: AiToolUsage): Promise<void> {
    const timestamp = new Date();
    
    await this.aiToolUsageTable.createEntity({
      partitionKey: usage.tenantId ?? 'global',
      rowKey: `${timestamp.getTime()}_${crypto.randomUUID()}`,
      toolName: usage.toolName,
      setId: usage.setId,
      capabilityId: usage.capabilityId,
      actionId: usage.actionId,
      userId: usage.userId,
      params: JSON.stringify(usage.params),
      result: usage.result ? JSON.stringify(usage.result) : undefined,
      error: usage.error,
      duration: usage.duration,
      isAiInvocation: usage.isAiInvocation,
      timestamp,
    });
  }
  
  async getAiToolStats(params: GetAiToolStatsParams): Promise<AiToolStats> {
    const filters: string[] = [];
    
    if (params.tenantId) {
      filters.push(odata`PartitionKey eq ${params.tenantId}`);
    }
    
    if (params.toolName) {
      filters.push(odata`toolName eq ${params.toolName}`);
    }
    
    if (params.from) {
      filters.push(odata`timestamp ge ${params.from}`);
    }
    
    if (params.to) {
      filters.push(odata`timestamp le ${params.to}`);
    }
    
    const filter = filters.join(' and ') || undefined;
    
    const entities = this.aiToolUsageTable.listEntities({
      queryOptions: { filter },
    });
    
    const usages: Array<{
      toolName: string;
      duration: number;
      hasError: boolean;
      timestamp: Date;
    }> = [];
    
    for await (const entity of entities) {
      usages.push({
        toolName: entity.toolName as string,
        duration: entity.duration as number,
        hasError: !!entity.error,
        timestamp: entity.timestamp as Date,
      });
    }
    
    // Calculate stats
    const totalCalls = usages.length;
    const errors = usages.filter(u => u.hasError).length;
    const successRate = totalCalls > 0 ? ((totalCalls - errors) / totalCalls) * 100 : 0;
    const averageDuration = totalCalls > 0 
      ? usages.reduce((sum, u) => sum + u.duration, 0) / totalCalls 
      : 0;
    
    // By tool
    const byToolMap = new Map<string, { calls: number; errors: number; totalDuration: number }>();
    for (const usage of usages) {
      const existing = byToolMap.get(usage.toolName) ?? { calls: 0, errors: 0, totalDuration: 0 };
      existing.calls++;
      if (usage.hasError) existing.errors++;
      existing.totalDuration += usage.duration;
      byToolMap.set(usage.toolName, existing);
    }
    
    const byTool = Array.from(byToolMap.entries()).map(([toolName, stats]) => ({
      toolName,
      calls: stats.calls,
      errors: stats.errors,
      avgDuration: stats.calls > 0 ? stats.totalDuration / stats.calls : 0,
    }));
    
    // Time series (simplified - just by day for now)
    const timeSeriesMap = new Map<string, { calls: number; errors: number }>();
    for (const usage of usages) {
      const period = usage.timestamp.toISOString().split('T')[0];
      const existing = timeSeriesMap.get(period) ?? { calls: 0, errors: 0 };
      existing.calls++;
      if (usage.hasError) existing.errors++;
      timeSeriesMap.set(period, existing);
    }
    
    const timeSeries = Array.from(timeSeriesMap.entries())
      .map(([period, stats]) => ({ period, ...stats }))
      .sort((a, b) => a.period.localeCompare(b.period));
    
    return {
      totalCalls,
      successRate,
      averageDuration,
      byTool,
      timeSeries,
    };
  }
  
  // ─────────────────────────────────────────────────────────────────────────
  // Cleanup
  // ─────────────────────────────────────────────────────────────────────────
  
  async destroy(): Promise<void> {
    this.cache.clear();
    this.subscribers.clear();
    this.ready = false;
  }
  
  // ─────────────────────────────────────────────────────────────────────────
  // Helpers
  // ─────────────────────────────────────────────────────────────────────────
  
  private buildBlobPath(params: { entityType: string; entityId: string; scope?: { global?: boolean; tenantId?: string; userId?: string } }): string {
    const scope = params.scope ?? {};
    const parts = [params.entityType];
    
    if (scope.global) {
      parts.push('_global');
    } else if (scope.userId) {
      parts.push(`tenant-${scope.tenantId ?? 'default'}`, `user-${scope.userId}`);
    } else if (scope.tenantId) {
      parts.push(`tenant-${scope.tenantId}`);
    } else {
      parts.push('_global');
    }
    
    parts.push(`${this.sanitizeFileName(params.entityId)}.json`);
    
    return parts.join('/');
  }
  
  private encodeRowKey(entityId: string, scope: { global?: boolean; tenantId?: string; userId?: string }): string {
    const scopePart = scope.global 
      ? 'global' 
      : scope.userId 
        ? `${scope.tenantId ?? 'default'}_${scope.userId}`
        : scope.tenantId ?? 'global';
    
    return `${this.sanitizeFileName(entityId)}_${scopePart}`;
  }
  
  private sanitizeFileName(name: string): string {
    return name.replace(/[\/\\:*?"<>|@]/g, '_');
  }
  
  private async streamToString(stream: NodeJS.ReadableStream): Promise<string> {
    const chunks: Buffer[] = [];
    for await (const chunk of stream) {
      chunks.push(Buffer.from(chunk));
    }
    return Buffer.concat(chunks).toString('utf-8');
  }
}
```

### Azure SQL Provider (Prisma)

```typescript
// @lattice/persistence-azure-sql/src/index.ts

import { PrismaClient, Prisma } from '@prisma/client';
import {
  PersistenceProvider,
  GetConfigParams,
  SetConfigParams,
  DeleteConfigParams,
  ListConfigsParams,
  ConfigValue,
  ConfigListItem,
  ConfigChange,
  SetupResult,
  MigrationResult,
  AuditLogEntry,
  GetAuditLogParams,
  AuditLogResult,
  AiToolUsage,
  GetAiToolStatsParams,
  AiToolStats,
} from '@lattice/core';
import { execSync } from 'child_process';
import path from 'path';

export interface AzureSqlProviderConfig {
  /**
   * Database connection string
   */
  connectionString: string;
  
  /**
   * Enable caching
   * @default true
   */
  cacheEnabled?: boolean;
  
  /**
   * Cache TTL in seconds
   * @default 300
   */
  cacheTtl?: number;
  
  /**
   * Path to Prisma schema (for migrations)
   * @default './node_modules/@lattice/persistence-azure-sql/prisma/schema.prisma'
   */
  schemaPath?: string;
}

export class AzureSqlProvider implements PersistenceProvider {
  readonly id = '@lattice/persistence-azure-sql';
  
  private prisma: PrismaClient;
  private config: Required<AzureSqlProviderConfig>;
  private ready = false;
  private cache = new Map<string, { value: unknown; expiresAt: number }>();
  private subscribers = new Set<(change: ConfigChange) => void>();
  
  constructor(config: AzureSqlProviderConfig) {
    this.config = {
      connectionString: config.connectionString,
      cacheEnabled: config.cacheEnabled ?? true,
      cacheTtl: config.cacheTtl ?? 300,
      schemaPath: config.schemaPath ?? path.join(__dirname, '../prisma/schema.prisma'),
    };
    
    this.prisma = new PrismaClient({
      datasources: {
        db: { url: config.connectionString },
      },
    });
  }
  
  async initialize(): Promise<void> {
    await this.prisma.$connect();
    this.ready = true;
  }
  
  isReady(): boolean {
    return this.ready;
  }
  
  // ─────────────────────────────────────────────────────────────────────────
  // Setup & Migrations
  // ─────────────────────────────────────────────────────────────────────────
  
  async setup(): Promise<SetupResult> {
    // For Prisma, setup is handled via migrations
    // This runs the initial migration if needed
    return this.migrate();
  }
  
  async migrate(): Promise<MigrationResult> {
    try {
      // Run Prisma migrations
      const result = execSync(
        `npx prisma migrate deploy --schema=${this.config.schemaPath}`,
        {
          env: {
            ...process.env,
            DATABASE_URL: this.config.connectionString,
          },
          encoding: 'utf-8',
        }
      );
      
      // Parse migration names from output (simplified)
      const migrations = result
        .split('\n')
        .filter(line => line.includes('applied'))
        .map(line => line.trim());
      
      return {
        success: true,
        migrationsRun: migrations,
        errors: [],
      };
    } catch (error) {
      return {
        success: false,
        migrationsRun: [],
        errors: [{ migration: 'deploy', error: String(error) }],
      };
    }
  }
  
  // ─────────────────────────────────────────────────────────────────────────
  // Configuration CRUD
  // ─────────────────────────────────────────────────────────────────────────
  
  async getConfig<T>(params: GetConfigParams): Promise<ConfigValue<T> | null> {
    const cacheKey = this.buildCacheKey(params);
    
    // Check cache
    if (this.config.cacheEnabled) {
      const cached = this.cache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        return cached.value as ConfigValue<T>;
      }
    }
    
    const config = await this.prisma.latticeConfig.findUnique({
      where: {
        entityType_entityId_tenantId_userId: {
          entityType: params.entityType,
          entityId: params.entityId,
          tenantId: params.scope?.tenantId ?? '',
          userId: params.scope?.userId ?? '',
        },
      },
    });
    
    if (!config) {
      return null;
    }
    
    const result: ConfigValue<T> = {
      value: config.value as T,
      scope: {
        global: config.global,
        tenantId: config.tenantId || undefined,
        userId: config.userId || undefined,
      },
      source: 'persisted',
      metadata: {
        modifiedBy: config.modifiedBy || undefined,
        modifiedAt: config.updatedAt,
        reason: config.reason || undefined,
      },
    };
    
    // Update cache
    if (this.config.cacheEnabled) {
      this.cache.set(cacheKey, {
        value: result,
        expiresAt: Date.now() + this.config.cacheTtl * 1000,
      });
    }
    
    return result;
  }
  
  async setConfig<T>(params: SetConfigParams<T>): Promise<void> {
    const previousValue = await this.getConfig(params as GetConfigParams);
    
    // Upsert config
    await this.prisma.latticeConfig.upsert({
      where: {
        entityType_entityId_tenantId_userId: {
          entityType: params.entityType,
          entityId: params.entityId,
          tenantId: params.scope.tenantId ?? '',
          userId: params.scope.userId ?? '',
        },
      },
      update: {
        value: params.value as Prisma.InputJsonValue,
        modifiedBy: params.metadata?.modifiedBy,
        reason: params.metadata?.reason,
      },
      create: {
        entityType: params.entityType,
        entityId: params.entityId,
        value: params.value as Prisma.InputJsonValue,
        global: params.scope.global ?? false,
        tenantId: params.scope.tenantId ?? '',
        userId: params.scope.userId ?? '',
        modifiedBy: params.metadata?.modifiedBy,
        reason: params.metadata?.reason,
      },
    });
    
    // Record history
    if (previousValue) {
      await this.prisma.latticeConfigHistory.create({
        data: {
          configId: `${params.entityType}:${params.entityId}:${params.scope.tenantId ?? ''}:${params.scope.userId ?? ''}`,
          previousValue: previousValue.value as Prisma.InputJsonValue,
          newValue: params.value as Prisma.InputJsonValue,
          modifiedBy: params.metadata?.modifiedBy,
          reason: params.metadata?.reason,
        },
      });
    }
    
    // Invalidate cache
    this.cache.delete(this.buildCacheKey(params as GetConfigParams));
    
    // Notify subscribers
    const change: ConfigChange = {
      entityType: params.entityType,
      entityId: params.entityId,
      scope: params.scope,
      previousValue: previousValue?.value,
      newValue: params.value,
      timestamp: new Date(),
    };
    this.notifySubscribers(change);
  }
  
  async deleteConfig(params: DeleteConfigParams): Promise<void> {
    const previousValue = await this.getConfig(params as GetConfigParams);
    
    await this.prisma.latticeConfig.deleteMany({
      where: {
        entityType: params.entityType,
        entityId: params.entityId,
        tenantId: params.scope.tenantId ?? '',
        userId: params.scope.userId ?? '',
      },
    });
    
    // Invalidate cache
    this.cache.delete(this.buildCacheKey(params as GetConfigParams));
    
    // Notify subscribers
    if (previousValue) {
      const change: ConfigChange = {
        entityType: params.entityType,
        entityId: params.entityId,
        scope: params.scope,
        previousValue: previousValue.value,
        newValue: undefined,
        timestamp: new Date(),
      };
      this.notifySubscribers(change);
    }
  }
  
  async listConfigs(params: ListConfigsParams): Promise<ConfigListItem[]> {
    const where: Prisma.LatticeConfigWhereInput = {};
    
    if (params.entityType) {
      where.entityType = params.entityType;
    }
    
    if (params.scope?.global) {
      where.global = true;
    }
    
    if (params.scope?.tenantId) {
      where.tenantId = params.scope.tenantId;
    }
    
    if (params.scope?.userId) {
      where.userId = params.scope.userId;
    }
    
    const configs = await this.prisma.latticeConfig.findMany({
      where,
      orderBy: { updatedAt: 'desc' },
    });
    
    return configs.map(config => ({
      entityType: config.entityType,
      entityId: config.entityId,
      value: config.value,
      scope: {
        global: config.global,
        tenantId: config.tenantId || undefined,
        userId: config.userId || undefined,
      },
      modifiedAt: config.updatedAt,
    }));
  }
  
  // ─────────────────────────────────────────────────────────────────────────
  // Subscriptions
  // ─────────────────────────────────────────────────────────────────────────
  
  subscribe(callback: (change: ConfigChange) => void): () => void {
    this.subscribers.add(callback);
    return () => this.subscribers.delete(callback);
  }
  
  private notifySubscribers(change: ConfigChange): void {
    for (const callback of this.subscribers) {
      try {
        callback(change);
      } catch (error) {
        console.error('Error in config change subscriber:', error);
      }
    }
  }
  
  // ─────────────────────────────────────────────────────────────────────────
  // Audit Log
  // ─────────────────────────────────────────────────────────────────────────
  
  async createAuditLog(entry: AuditLogEntry): Promise<void> {
    await this.prisma.latticeAuditLog.create({
      data: {
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId,
        userId: entry.userId,
        tenantId: entry.tenantId,
        details: entry.details as Prisma.InputJsonValue,
        requestId: entry.requestId,
        createdAt: entry.timestamp ?? new Date(),
      },
    });
  }
  
  async getAuditLog(params: GetAuditLogParams): Promise<AuditLogResult> {
    const where: Prisma.LatticeAuditLogWhereInput = {};
    
    if (params.entityType) where.entityType = params.entityType;
    if (params.entityId) where.entityId = params.entityId;
    if (params.userId) where.userId = params.userId;
    if (params.tenantId) where.tenantId = params.tenantId;
    
    if (params.from || params.to) {
      where.createdAt = {};
      if (params.from) where.createdAt.gte = params.from;
      if (params.to) where.createdAt.lte = params.to;
    }
    
    const page = params.page ?? 1;
    const pageSize = params.pageSize ?? 50;
    
    const [entries, total] = await Promise.all([
      this.prisma.latticeAuditLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.latticeAuditLog.count({ where }),
    ]);
    
    return {
      entries: entries.map(e => ({
        action: e.action,
        entityType: e.entityType,
        entityId: e.entityId,
        userId: e.userId,
        tenantId: e.tenantId ?? undefined,
        details: e.details,
        requestId: e.requestId,
        timestamp: e.createdAt,
      })),
      page,
      pageSize,
      total,
    };
  }
  
  // ─────────────────────────────────────────────────────────────────────────
  // AI Tool Usage
  // ─────────────────────────────────────────────────────────────────────────
  
  async recordAiToolUsage(usage: AiToolUsage): Promise<void> {
    await this.prisma.latticeAiToolUsage.create({
      data: {
        toolName: usage.toolName,
        setId: usage.setId,
        capabilityId: usage.capabilityId,
        actionId: usage.actionId,
        userId: usage.userId,
        tenantId: usage.tenantId,
        params: usage.params as Prisma.InputJsonValue,
        result: usage.result as Prisma.InputJsonValue | undefined,
        error: usage.error,
        duration: usage.duration,
        isAiInvocation: usage.isAiInvocation,
      },
    });
  }
  
  async getAiToolStats(params: GetAiToolStatsParams): Promise<AiToolStats> {
    const where: Prisma.LatticeAiToolUsageWhereInput = {};
    
    if (params.toolName) where.toolName = params.toolName;
    if (params.tenantId) where.tenantId = params.tenantId;
    
    if (params.from || params.to) {
      where.createdAt = {};
      if (params.from) where.createdAt.gte = params.from;
      if (params.to) where.createdAt.lte = params.to;
    }
    
    // Aggregate stats
    const [aggregates, byToolRaw, usages] = await Promise.all([
      this.prisma.latticeAiToolUsage.aggregate({
        where,
        _count: true,
        _avg: { duration: true },
      }),
      this.prisma.latticeAiToolUsage.groupBy({
        by: ['toolName'],
        where,
        _count: true,
        _avg: { duration: true },
      }),
      this.prisma.latticeAiToolUsage.findMany({
        where,
        select: { toolName: true, error: true, createdAt: true },
      }),
    ]);
    
    // Calculate error counts
    const errorCount = usages.filter(u => !!u.error).length;
    const successRate = aggregates._count > 0 
      ? ((aggregates._count - errorCount) / aggregates._count) * 100 
      : 0;
    
    // By tool with error counts
    const byToolErrorCounts = new Map<string, number>();
    for (const usage of usages) {
      if (usage.error) {
        byToolErrorCounts.set(usage.toolName, (byToolErrorCounts.get(usage.toolName) ?? 0) + 1);
      }
    }
    
    const byTool = byToolRaw.map(t => ({
      toolName: t.toolName,
      calls: t._count,
      errors: byToolErrorCounts.get(t.toolName) ?? 0,
      avgDuration: t._avg.duration ?? 0,
    }));
    
    // Time series
    const timeSeriesMap = new Map<string, { calls: number; errors: number }>();
    for (const usage of usages) {
      const period = usage.createdAt.toISOString().split('T')[0];
      const existing = timeSeriesMap.get(period) ?? { calls: 0, errors: 0 };
      existing.calls++;
      if (usage.error) existing.errors++;
      timeSeriesMap.set(period, existing);
    }
    
    const timeSeries = Array.from(timeSeriesMap.entries())
      .map(([period, stats]) => ({ period, ...stats }))
      .sort((a, b) => a.period.localeCompare(b.period));
    
    return {
      totalCalls: aggregates._count,
      successRate,
      averageDuration: aggregates._avg.duration ?? 0,
      byTool,
      timeSeries,
    };
  }
  
  // ─────────────────────────────────────────────────────────────────────────
  // Cleanup
  // ─────────────────────────────────────────────────────────────────────────
  
  async destroy(): Promise<void> {
    this.cache.clear();
    this.subscribers.clear();
    await this.prisma.$disconnect();
    this.ready = false;
  }
  
  // ─────────────────────────────────────────────────────────────────────────
  // Helpers
  // ─────────────────────────────────────────────────────────────────────────
  
  private buildCacheKey(params: GetConfigParams): string {
    const scope = params.scope ?? {};
    return `${params.entityType}:${params.entityId}:${scope.tenantId ?? ''}:${scope.userId ?? ''}`;
  }
}
```

### Prisma Schema

```prisma
// @lattice/persistence-azure-sql/prisma/schema.prisma

generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "sqlserver"
  url      = env("DATABASE_URL")
}

// ─────────────────────────────────────────────────────────────────────────────
// Configuration
// ─────────────────────────────────────────────────────────────────────────────

model LatticeConfig {
  id          String   @id @default(cuid())
  
  entityType  String   // 'surface' | 'experience' | 'capability' | 'feature' | 'ai-tool' | 'variant'
  entityId    String   // e.g., '@myorg/order-management/order-history'
  
  value       Json
  
  global      Boolean  @default(false)
  tenantId    String   @default("")
  userId      String   @default("")
  
  variant     String?
  
  modifiedBy  String?
  reason      String?
  
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt
  
  @@unique([entityType, entityId, tenantId, userId])
  @@index([entityType])
  @@index([entityType, entityId])
  @@index([tenantId])
  @@index([userId])
  @@index([global])
  
  @@map("lattice_config")
}

model LatticeConfigHistory {
  id            String   @id @default(cuid())
  
  configId      String
  previousValue Json
  newValue      Json
  
  modifiedBy    String?
  reason        String?
  
  createdAt     DateTime @default(now())
  
  @@index([configId])
  @@index([createdAt])
  
  @@map("lattice_config_history")
}

// ─────────────────────────────────────────────────────────────────────────────
// Audit Log
// ─────────────────────────────────────────────────────────────────────────────

model LatticeAuditLog {
  id          String   @id @default(cuid())
  
  action      String   // e.g., 'config.set', 'capability.enable', 'ai-tool.disable'
  entityType  String
  entityId    String
  
  userId      String
  tenantId    String?
  
  details     Json
  requestId   String
  
  createdAt   DateTime @default(now())
  
  @@index([entityType, entityId])
  @@index([userId])
  @@index([tenantId])
  @@index([createdAt])
  @@index([action])
  
  @@map("lattice_audit_log")
}

// ─────────────────────────────────────────────────────────────────────────────
// AI Tool Usage
// ─────────────────────────────────────────────────────────────────────────────

model LatticeAiToolUsage {
  id            String   @id @default(cuid())
  
  toolName      String
  setId         String
  capabilityId  String
  actionId      String
  
  userId        String
  tenantId      String?
  
  params        Json
  result        Json?
  error         String?
  
  duration      Int      // milliseconds
  isAiInvocation Boolean @default(true)
  
  createdAt     DateTime @default(now())
  
  @@index([toolName])
  @@index([setId])
  @@index([capabilityId])
  @@index([userId])
  @@index([tenantId])
  @@index([createdAt])
  
  @@map("lattice_ai_tool_usage")
}
```

---

## Setup & Migration CLI

```typescript
// @lattice/persistence-azure-sql/src/cli.ts
// (Similar CLI for azure-storage)

import { Command } from 'commander';
import { AzureSqlProvider } from './index';

const program = new Command();

program
  .name('lattice-sql')
  .description('Lattice Azure SQL persistence CLI')
  .version('1.0.0');

program
  .command('setup')
  .description('Setup database tables and run migrations')
  .requiredOption('--connection-string <string>', 'Database connection string')
  .option('--schema-path <path>', 'Path to Prisma schema')
  .action(async (options) => {
    console.log('Setting up Lattice database...');
    
    const provider = new AzureSqlProvider({
      connectionString: options.connectionString,
      schemaPath: options.schemaPath,
    });
    
    try {
      await provider.initialize();
      const result = await provider.setup();
      
      if (result.success) {
        console.log('✅ Setup complete!');
        if (result.created.length > 0) {
          console.log('Created:', result.created.join(', '));
        }
      } else {
        console.error('❌ Setup failed:');
        result.errors.forEach(e => console.error(`  - ${e.resource}: ${e.error}`));
        process.exit(1);
      }
    } finally {
      await provider.destroy();
    }
  });

program
  .command('migrate')
  .description('Run pending database migrations')
  .requiredOption('--connection-string <string>', 'Database connection string')
  .option('--schema-path <path>', 'Path to Prisma schema')
  .action(async (options) => {
    console.log('Running Lattice migrations...');
    
    const provider = new AzureSqlProvider({
      connectionString: options.connectionString,
      schemaPath: options.schemaPath,
    });
    
    try {
      const result = await provider.migrate();
      
      if (result.success) {
        console.log('✅ Migrations complete!');
        if (result.migrationsRun.length > 0) {
          console.log('Applied:', result.migrationsRun.join(', '));
        } else {
          console.log('No pending migrations.');
        }
      } else {
        console.error('❌ Migration failed:');
        result.errors.forEach(e => console.error(`  - ${e.migration}: ${e.error}`));
        process.exit(1);
      }
    } finally {
      await provider.destroy();
    }
  });

program
  .command('status')
  .description('Check database connection and status')
  .requiredOption('--connection-string <string>', 'Database connection string')
  .action(async (options) => {
    const provider = new AzureSqlProvider({
      connectionString: options.connectionString,
    });
    
    try {
      await provider.initialize();
      console.log('✅ Database connection successful');
      console.log(`   Provider: ${provider.id}`);
      console.log(`   Ready: ${provider.isReady()}`);
    } catch (error) {
      console.error('❌ Database connection failed:', error);
      process.exit(1);
    } finally {
      await provider.destroy();
    }
  });

program.parse();
```

---

## Integration Patterns

### Complete Application Setup

```typescript
// my-app/src/index.ts

import { Hono } from 'hono';
import { serve } from '@hono/node-server';
import { LatticeRuntime } from '@lattice/core';
import { createLatticeRoutes } from '@lattice/middleware-api/hono';

// Choose your persistence provider based on environment
import { LocalPersistenceProvider } from '@lattice/persistence-local';
import { AzureSqlProvider } from '@lattice/persistence-azure-sql';
// OR: import { AzureStorageProvider } from '@lattice/persistence-azure-storage';

import latticeConfig from './lattice.config';
import { authMiddleware, extractUserContext } from './auth';

async function main() {
  // ─────────────────────────────────────────────────────────────────────────
  // 1. Initialize Persistence (environment-based)
  // ─────────────────────────────────────────────────────────────────────────
  
  const persistence = process.env.NODE_ENV === 'production'
    ? new AzureSqlProvider({
        connectionString: process.env.DATABASE_URL!,
        cacheEnabled: true,
        cacheTtl: 300,
      })
    : new LocalPersistenceProvider({
        dataDir: './.lattice',          // Persist to local directory
        watchForChanges: true,          // Auto-reload on file changes
        prettyPrint: true,              // Human-readable JSON
      });
  
  await persistence.initialize();
  
  // Run setup (idempotent - safe on every startup)
  const setupResult = await persistence.setup();
  if (!setupResult.success) {
    console.error('Failed to setup Lattice persistence:', setupResult.errors);
    process.exit(1);
  }
  
  // ─────────────────────────────────────────────────────────────────────────
  // 2. Initialize Lattice Runtime
  // ─────────────────────────────────────────────────────────────────────────
  
  const runtime = new LatticeRuntime({
    config: latticeConfig,
    persistence,
  });
  
  await runtime.initialize();
  
  console.log(`Lattice initialized:`);
  console.log(`  - Environment: ${process.env.NODE_ENV}`);
  console.log(`  - Persistence: ${persistence.id}`);
  console.log(`  - Capabilities: ${(await runtime.getRegisteredCapabilities()).length}`);
  console.log(`  - AI Tools: ${(await runtime.getAiToolRegistry().getAllTools(true)).length}`);
  
  // ─────────────────────────────────────────────────────────────────────────
  // 3. Create Hono App with Lattice Routes
  // ─────────────────────────────────────────────────────────────────────────
  
  const app = new Hono();
  
  // Create Lattice admin API routes
  const latticeRoutes = createLatticeRoutes({
    service: {
      runtime,
      auth: {
        extractContext: extractUserContext,
        verify: async (req) => !!req.headers.get('Authorization'),
      },
      adminScope: 'tenant-admin',
      auditEnabled: true,
    },
    auth: {
      verify: async (c) => {
        const token = c.req.header('Authorization');
        return !!token; // Your actual verification logic
      },
      extractContext: async (c) => extractUserContext(c.req),
      publicPaths: ['/health'],
    },
    openapi: true,
  });
  
  // Mount Lattice routes
  app.route('/api/lattice', latticeRoutes);
  
  // Your application routes
  app.get('/', (c) => c.json({ message: 'Hello from my app!' }));
  
  // ─────────────────────────────────────────────────────────────────────────
  // 4. Start Server
  // ─────────────────────────────────────────────────────────────────────────
  
  serve({
    fetch: app.fetch,
    port: 3000,
  }, (info) => {
    console.log(`Server running at http://localhost:${info.port}`);
    console.log(`Lattice Admin API: http://localhost:${info.port}/api/lattice`);
    console.log(`OpenAPI Spec: http://localhost:${info.port}/api/lattice/openapi.json`);
  });
  
  // Graceful shutdown
  process.on('SIGTERM', async () => {
    console.log('Shutting down...');
    await persistence.destroy();
    process.exit(0);
  });
}

main().catch(console.error);
```

### Development-Only Setup

```typescript
// my-app/src/dev.ts - Simplified development setup

import { Hono } from 'hono';
import { serve } from '@hono/node-server';
import { LatticeRuntime } from '@lattice/core';
import { createLatticeRoutes } from '@lattice/middleware-api/hono';
import { LocalPersistenceProvider } from '@lattice/persistence-local';
import latticeConfig from './lattice.config';

async function dev() {
  // Simple local persistence with file watching
  const persistence = new LocalPersistenceProvider({
    dataDir: './.lattice',
    watchForChanges: true,
  });
  
  await persistence.initialize();
  await persistence.setup();
  
  // Optionally seed with dev data
  if (process.env.SEED_DATA) {
    await persistence.import(require('./fixtures/dev-data.json'));
  }
  
  const runtime = new LatticeRuntime({ config: latticeConfig, persistence });
  await runtime.initialize();
  
  const app = new Hono();
  
  // In development, allow all requests (no auth required)
  app.route('/api/lattice', createLatticeRoutes({
    service: {
      runtime,
      auth: {
        extractContext: async () => ({
          userId: 'dev-user',
          tenantId: 'dev-tenant',
          scope: 'system-admin',  // Full access in dev
          attributes: {},
        }),
        verify: async () => true,
      },
      adminScope: 'user',
      auditEnabled: false,  // Skip audit in dev for speed
    },
    auth: {
      verify: async () => true,
      extractContext: async () => ({
        userId: 'dev-user',
        tenantId: 'dev-tenant',
        scope: 'system-admin',
        attributes: {},
      }),
    },
    openapi: true,
  }));
  
  // Dev utility: dump current state
  app.get('/api/lattice/dev/dump', async (c) => {
    return c.json(await persistence.export());
  });
  
  // Dev utility: clear all data
  app.post('/api/lattice/dev/clear', async (c) => {
    await persistence.clear();
    return c.json({ success: true });
  });
  
  serve({ fetch: app.fetch, port: 3000 }, () => {
    console.log('🚀 Development server running at http://localhost:3000');
    console.log('📁 Lattice data persisted to ./.lattice/');
    persistence.dump();  // Show current state on startup
  });
}

dev();
```

### Memory-Only Testing Setup

```typescript
// my-app/src/test/setup.ts

import { LatticeRuntime } from '@lattice/core';
import { LocalPersistenceProvider } from '@lattice/persistence-local';
import { testLatticeConfig } from './fixtures/test-config';

export async function createTestRuntime() {
  // Memory-only - no disk persistence, fastest for tests
  const persistence = new LocalPersistenceProvider();
  
  await persistence.initialize();
  
  const runtime = new LatticeRuntime({
    config: testLatticeConfig,
    persistence,
  });
  
  await runtime.initialize();
  
  return {
    runtime,
    persistence,
    cleanup: async () => {
      await persistence.destroy();
    },
  };
}

// In your tests:
describe('Lattice Integration', () => {
  let runtime: LatticeRuntime;
  let persistence: LocalPersistenceProvider;
  let cleanup: () => Promise<void>;
  
  beforeEach(async () => {
    ({ runtime, persistence, cleanup } = await createTestRuntime());
  });
  
  afterEach(async () => {
    await cleanup();
  });
  
  it('should enable/disable capabilities', async () => {
    await persistence.setConfig({
      entityType: 'capability',
      entityId: '@test/my-capability',
      value: { enabled: false },
      scope: { global: true },
    });
    
    const config = await persistence.getConfig({
      entityType: 'capability',
      entityId: '@test/my-capability',
      scope: { global: true },
    });
    
    expect(config?.value.enabled).toBe(false);
  });
});
```

### API Routes Summary

| Method | Path                            | Description               |
| ------ | ------------------------------- | ------------------------- |
| GET    | `/health`                       | Health check (public)     |
| GET    | `/status`                       | Lattice status overview   |
| GET    | `/config`                       | List all configurations   |
| GET    | `/config/:entityType/:entityId` | Get configuration         |
| PUT    | `/config/:entityType/:entityId` | Set configuration         |
| DELETE | `/config/:entityType/:entityId` | Delete configuration      |
| GET    | `/capabilities`                 | List all capabilities     |
| GET    | `/capabilities/:id`             | Get capability details    |
| PATCH  | `/capabilities/:id/enabled`     | Enable/disable capability |
| GET    | `/ai-tools`                     | List all AI tools         |
| PATCH  | `/ai-tools/:name/enabled`       | Enable/disable AI tool    |
| GET    | `/ai-tools/stats`               | Get AI tool usage stats   |
| GET    | `/surfaces`                     | List all surfaces         |
| GET    | `/experiences`                  | List all experiences      |
| GET    | `/variants/active`              | Get active variant        |
| PUT    | `/variants/active`              | Set active variant        |
| GET    | `/audit`                        | Get audit log             |
| GET    | `/openapi.json`                 | OpenAPI specification     |

---

## Configuration Summary

### Environment Variables

```bash
# ─────────────────────────────────────────────────────────────────────────────
# Provider Selection (optional - defaults based on NODE_ENV)
# ─────────────────────────────────────────────────────────────────────────────

# Explicitly override provider selection (useful for testing production providers locally)
LATTICE_PERSISTENCE_PROVIDER=local        # Use local file persistence
LATTICE_PERSISTENCE_PROVIDER=memory       # Use in-memory only (no persistence)
LATTICE_PERSISTENCE_PROVIDER=azure-sql    # Use Azure SQL
LATTICE_PERSISTENCE_PROVIDER=azure-storage # Use Azure Storage

# Local provider settings
LATTICE_DATA_DIR=./.lattice               # Directory for local persistence

# Cache settings (all providers)
LATTICE_CACHE_TTL=300                     # Cache TTL in seconds

# ─────────────────────────────────────────────────────────────────────────────
# Azure SQL (required when using azure-sql provider)
# ─────────────────────────────────────────────────────────────────────────────
DATABASE_URL="sqlserver://your-server.database.windows.net:1433;database=lattice;user=admin;password=xxx;encrypt=true"

# ─────────────────────────────────────────────────────────────────────────────
# Azure Storage (required when using azure-storage provider)
# ─────────────────────────────────────────────────────────────────────────────
AZURE_STORAGE_CONNECTION="DefaultEndpointsProtocol=https;AccountName=xxx;AccountKey=xxx;EndpointSuffix=core.windows.net"
```

### Default Provider by Environment

| `NODE_ENV`    | Default Provider               | Override with                  |
| ------------- | ------------------------------ | ------------------------------ |
| `development` | `local` (file)                 | `LATTICE_PERSISTENCE_PROVIDER` |
| `test`        | `local` (memory)               | `LATTICE_PERSISTENCE_PROVIDER` |
| `staging`     | `azure-sql` or `azure-storage` | `LATTICE_PERSISTENCE_PROVIDER` |
| `production`  | `azure-sql` or `azure-storage` | `LATTICE_PERSISTENCE_PROVIDER` |

**Tip:** To test production providers locally:
```bash
# Test Azure SQL locally
LATTICE_PERSISTENCE_PROVIDER=azure-sql DATABASE_URL="..." npm run dev

# Test Azure Storage locally  

LATTICE_PERSISTENCE_PROVIDER=azure-storage AZURE_STORAGE_CONNECTION="..." npm run dev
```

### lattice.config.ts Persistence Section

The recommended pattern is to use a factory function that selects the provider based on environment:

```typescript
// lattice.config.ts

import { defineLatticeConfig } from '@lattice/core';
import { createPersistenceProvider } from './config/persistence';

export default defineLatticeConfig({
  app: {
    id: 'my-application',
    version: '1.0.0',
  },
  
  // Persistence is configured via the factory - not hardcoded
  // The runtime will call createPersistenceProvider() at startup
  
  // ... rest of config
});

// Separately, export the persistence factory
export { createPersistenceProvider } from './config/persistence';
```

```typescript
// config/persistence.ts

import type { PersistenceProvider } from '@lattice/core';
import { LocalPersistenceProvider } from '@lattice/persistence-local';
import { AzureSqlProvider } from '@lattice/persistence-azure-sql';
import { AzureStorageProvider } from '@lattice/persistence-azure-storage';

/**
 * Creates the appropriate persistence provider based on environment.
 * All providers implement the same interface - completely interchangeable.
 */
export function createPersistenceProvider(): PersistenceProvider {
  // Check for explicit provider override first
  const providerOverride = process.env.LATTICE_PERSISTENCE_PROVIDER;
  
  if (providerOverride === 'local') {
    return new LocalPersistenceProvider({
      dataDir: process.env.LATTICE_DATA_DIR ?? './.lattice',
      watchForChanges: true,
      prettyPrint: true,
    });
  }
  
  if (providerOverride === 'memory') {
    return new LocalPersistenceProvider(); // No dataDir = memory only
  }
  
  if (providerOverride === 'azure-sql') {
    if (!process.env.DATABASE_URL) {
      throw new Error('DATABASE_URL required for azure-sql provider');
    }
    return new AzureSqlProvider({
      connectionString: process.env.DATABASE_URL,
      cacheEnabled: true,
      cacheTtl: 300,
    });
  }
  
  if (providerOverride === 'azure-storage') {
    if (!process.env.AZURE_STORAGE_CONNECTION) {
      throw new Error('AZURE_STORAGE_CONNECTION required for azure-storage provider');
    }
    return new AzureStorageProvider({
      connectionString: process.env.AZURE_STORAGE_CONNECTION,
    });
  }
  
  // Default: select based on NODE_ENV
  const env = process.env.NODE_ENV ?? 'development';
  
  switch (env) {
    case 'development':
      return new LocalPersistenceProvider({
        dataDir: './.lattice',
        watchForChanges: true,
        prettyPrint: true,
      });
    
    case 'test':
      return new LocalPersistenceProvider(); // Memory-only for tests
    
    case 'staging':
    case 'production':
      // Production: require explicit configuration
      if (process.env.DATABASE_URL) {
        return new AzureSqlProvider({
          connectionString: process.env.DATABASE_URL,
          cacheEnabled: true,
          cacheTtl: parseInt(process.env.LATTICE_CACHE_TTL ?? '300'),
        });
      }
      
      if (process.env.AZURE_STORAGE_CONNECTION) {
        return new AzureStorageProvider({
          connectionString: process.env.AZURE_STORAGE_CONNECTION,
          cacheEnabled: true,
          cacheTtl: parseInt(process.env.LATTICE_CACHE_TTL ?? '300'),
        });
      }
      
      throw new Error(
        `Production environment requires either DATABASE_URL or AZURE_STORAGE_CONNECTION. ` +
        `Set LATTICE_PERSISTENCE_PROVIDER=local to use local persistence in production (not recommended).`
      );
    
    default:
      return new LocalPersistenceProvider({ dataDir: './.lattice' });
  }
}
```

```typescript
// src/index.ts - Application entry point

import { LatticeRuntime } from '@lattice/core';
import { createLatticeRoutes } from '@lattice/middleware-api/hono';
import latticeConfig, { createPersistenceProvider } from './lattice.config';

async function main() {
  // Create provider - automatically selected based on environment
  const persistence = createPersistenceProvider();
  
  console.log(`Lattice persistence: ${persistence.id}`);
  
  await persistence.initialize();
  await persistence.setup();
  
  const runtime = new LatticeRuntime({ config: latticeConfig, persistence });
  await runtime.initialize();
  
  // ... rest of app
}
```

### Provider Comparison

| Feature               | Local                | Azure Storage     | Azure SQL                   |
| --------------------- | -------------------- | ----------------- | --------------------------- |
| **Best For**          | Development, Testing | Serverless, Edge  | Enterprise, Complex Queries |
| **Setup**             | None                 | Connection string | Connection string + Prisma  |
| **Persistence**       | Optional (file)      | Blob + Table      | SQL Database                |
| **Query Performance** | Fast (in-memory)     | Good              | Excellent                   |
| **Concurrent Access** | Single process       | Multi-instance    | Multi-instance              |
| **Audit Log**         | In-memory/file       | Table Storage     | SQL table                   |
| **AI Tool Stats**     | In-memory/file       | Table Storage     | SQL with aggregations       |
| **File Watching**     | ✅                    | ❌                 | ❌                           |
| **Human-Editable**    | ✅ JSON files         | ❌                 | ❌                           |
| **Cost**              | Free                 | Pay-per-use       | Database costs              |

### Development Workflow

```bash
# 1. Start developing - no setup needed!
npm run dev
# Lattice automatically uses local persistence in development

# 2. Your config is persisted to .lattice/configs/data.json
# Edit it directly if you want - changes auto-reload!

# 3. Use CLI tools for convenience
npx lattice-local dump           # View current state
npx lattice-local seed           # Add sample data
npx lattice-local export         # Backup to JSON
npx lattice-local clear          # Reset

# 4. Test with production provider locally
LATTICE_PERSISTENCE_PROVIDER=azure-sql \
DATABASE_URL="..." \
npm run dev

# 5. Deploy - just set environment variables
# NODE_ENV=production + DATABASE_URL = Azure SQL is used automatically
```

### .gitignore

Add to your project's `.gitignore`:

```gitignore
# Lattice local development data
.lattice/
```

Or if you want to commit your base configuration but ignore runtime changes:

```gitignore
# Lattice local data (except seed file)
.lattice/*
!.lattice/seed.json
```