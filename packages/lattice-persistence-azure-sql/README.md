# @the-lattice-way/persistence-azure-sql

Azure SQL persistence provider for Lattice using Prisma ORM.

## Installation

```bash
pnpm add @the-lattice-way/persistence-azure-sql
```

## Setup

1. Copy the Prisma schema to your project or reference it:

```bash
cp node_modules/@the-lattice-way/persistence-azure-sql/prisma/schema.prisma ./prisma/
```

2. Run migrations:

```bash
npx prisma migrate deploy
```

## Usage

```typescript
import { AzureSqlPersistenceProvider } from '@the-lattice-way/persistence-azure-sql';

const provider = new AzureSqlPersistenceProvider();

await provider.initialize({
  databaseUrl: process.env.DATABASE_URL,
});

// Provider is ready after initialize (no setup needed for Prisma)
```

### With Existing Prisma Client

```typescript
import { PrismaClient } from '@prisma/client';
import { AzureSqlPersistenceProvider } from '@the-lattice-way/persistence-azure-sql';

const prisma = new PrismaClient();
const provider = new AzureSqlPersistenceProvider();

await provider.initialize({
  prisma, // Use existing client
});
```

## Configuration

| Option        | Type           | Default     | Description                                 |
| ------------- | -------------- | ----------- | ------------------------------------------- |
| `prisma`      | `PrismaClient` | `undefined` | Existing Prisma client instance             |
| `databaseUrl` | `string`       | `undefined` | Database URL (if not using existing client) |
| `tenantId`    | `string`       | `undefined` | Default tenant for multi-tenant scenarios   |

## Database Schema

The provider creates three tables:

### `lattice_config`

Configuration storage with scoped values.

| Column            | Type            | Description                             |
| ----------------- | --------------- | --------------------------------------- |
| `id`              | `uuid`          | Primary key                             |
| `entity_type`     | `string`        | Entity type (capability, surface, etc.) |
| `entity_id`       | `string`        | Entity identifier                       |
| `value`           | `nvarchar(max)` | JSON-serialized value                   |
| `scope_global`    | `boolean?`      | Global scope flag                       |
| `scope_tenant_id` | `string?`       | Tenant scope                            |
| `scope_user_id`   | `string?`       | User scope                              |
| `locked`          | `boolean`       | Lock flag                               |
| `created_at`      | `datetime`      | Creation timestamp                      |
| `updated_at`      | `datetime`      | Update timestamp                        |
| `modified_by`     | `string?`       | Last modifier                           |

### `lattice_audit_log`

Audit trail for all configuration changes.

### `lattice_ai_tool_usage`

AI tool invocation analytics.

## Environment Variables

```bash
DATABASE_URL="sqlserver://host:1433;database=mydb;user=user;password=pass;encrypt=true"
```

## API

Implements the full `PersistenceProvider` interface from `@the-lattice-way/core`.
