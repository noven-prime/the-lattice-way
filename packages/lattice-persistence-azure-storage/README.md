# @the-lattice-way/persistence-azure-storage

Azure Blob Storage and Table Storage persistence provider for Lattice.

## Installation

```bash
pnpm add @the-lattice-way/persistence-azure-storage
```

## Usage

```typescript
import { AzureStoragePersistenceProvider } from '@the-lattice-way/persistence-azure-storage';

const provider = new AzureStoragePersistenceProvider();

await provider.initialize({
  connectionString: process.env.AZURE_STORAGE_CONNECTION_STRING,
  configContainerName: 'lattice-config',
  auditTableName: 'latticeauditlog',
  toolStatsTableName: 'latticetoolstats',
});

await provider.setup();
```

## Configuration

| Option                | Type     | Default              | Description                              |
| --------------------- | -------- | -------------------- | ---------------------------------------- |
| `connectionString`    | `string` | **required**         | Azure Storage connection string          |
| `configContainerName` | `string` | `'lattice-config'`   | Blob container for configuration         |
| `auditTableName`      | `string` | `'latticeauditlog'`  | Table for audit logs                     |
| `toolStatsTableName`  | `string` | `'latticetoolstats'` | Table for AI tool stats                  |
| `tenantId`            | `string` | `undefined`          | Tenant prefix for multi-tenant isolation |

## Features

- Azure Blob Storage for configuration data
- Azure Table Storage for audit logs and analytics
- Multi-tenant support via tenant prefixes
- Automatic container and table creation
- Real-time change subscriptions

## Storage Structure

### Blob Storage (Config)

```
{container}/
└── {tenantId}/
    └── {entityType}/
        └── {entityId}/
            └── {scope}.json
```

### Table Storage (Audit & Analytics)

Partition by day for efficient queries:
- Partition key: `{tenantId}_{YYYY-MM-DD}`
- Row key: `{timestamp}_{uuid}`

## Environment Variables

```bash
AZURE_STORAGE_CONNECTION_STRING=DefaultEndpointsProtocol=https;AccountName=...
```

## API

Implements the full `PersistenceProvider` interface from `@the-lattice-way/core`.
