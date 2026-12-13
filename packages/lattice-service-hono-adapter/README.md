# @the-lattice-way/service-hono-adapter

HTTP adapter for Lattice service layer using Hono.

## Installation

```bash
pnpm add @the-lattice-way/service-hono-adapter hono
```

## Usage

```typescript
import { Hono } from 'hono';
import {
  LatticeRuntime,
  ServiceRegistry,
  ServiceExecutor,
  allServiceActions,
} from '@the-lattice-way/core';
import { createLatticeRoutes } from '@the-lattice-way/service-hono-adapter';

// Create runtime and service layer
const runtime = new LatticeRuntime({ config, persistence });
await runtime.initialize();

const registry = new ServiceRegistry({ runtime });
registry.registerActions(allServiceActions);

const executor = new ServiceExecutor({ registry, runtime });

// Create Hono routes
const latticeRoutes = createLatticeRoutes({
  registry,
  executor,
  runtime,
  basePath: '/api/lattice',
});

// Mount in your Hono app
const app = new Hono();
app.route('/', latticeRoutes);
```

## Configuration

| Option               | Type              | Default           | Description                   |
| -------------------- | ----------------- | ----------------- | ----------------------------- |
| `registry`           | `ServiceRegistry` | **required**      | Service registry with actions |
| `executor`           | `ServiceExecutor` | **required**      | Service executor              |
| `runtime`            | `LatticeRuntime`  | **required**      | Lattice runtime instance      |
| `basePath`           | `string`          | `'/api/lattice'`  | Base path for routes          |
| `extractUserContext` | `function`        | Default extractor | Custom user context extractor |
| `onError`            | `function`        | Default handler   | Custom error handler          |

## Generated Routes

Actions are exposed as HTTP endpoints:

| Action              | Method    | Route                            |
| ------------------- | --------- | -------------------------------- |
| `config.get`        | GET, POST | `/api/lattice/config/get`        |
| `config.set`        | POST      | `/api/lattice/config/set`        |
| `config.delete`     | POST      | `/api/lattice/config/delete`     |
| `config.list`       | GET, POST | `/api/lattice/config/list`       |
| `capabilities.list` | GET, POST | `/api/lattice/capabilities/list` |
| `health.check`      | GET, POST | `/api/lattice/health/check`      |
| ...                 | ...       | ...                              |

### Special Routes

- `GET /api/lattice/actions` - List all available actions
- `GET /api/lattice/health` - Health check endpoint

## Custom User Context

```typescript
import type { Context } from 'hono';

const routes = createLatticeRoutes({
  // ...
  extractUserContext: async (c: Context) => {
    const token = c.req.header('Authorization');
    const user = await verifyToken(token);
    return {
      userId: user.id,
      tenantId: user.tenantId,
      scope: user.role,
      attributes: { email: user.email },
    };
  },
});
```

## Request Headers

| Header         | Description                           |
| -------------- | ------------------------------------- |
| `x-user-id`    | User identifier (default extractor)   |
| `x-tenant-id`  | Tenant identifier (default extractor) |
| `x-user-scope` | User scope/role (default extractor)   |
| `x-request-id` | Request correlation ID                |

## Response Format

```json
{
  "success": true,
  "data": { ... }
}
```

```json
{
  "success": false,
  "error": {
    "code": "ERROR_CODE",
    "message": "Error description"
  }
}
```