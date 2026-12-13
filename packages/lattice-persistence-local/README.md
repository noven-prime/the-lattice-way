# @the-lattice-way/persistence-local

Local file-based persistence provider for Lattice. Ideal for development and testing.

## Installation

```bash
pnpm add @the-lattice-way/persistence-local
```

## Usage

```typescript
import { LocalPersistenceProvider } from '@the-lattice-way/persistence-local';

const provider = new LocalPersistenceProvider();

await provider.initialize({
  dataDir: './.lattice',
  prettyPrint: true,
});

await provider.setup();
```

## Configuration

| Option        | Type      | Default     | Description                                                |
| ------------- | --------- | ----------- | ---------------------------------------------------------- |
| `dataDir`     | `string`  | `undefined` | Directory for JSON files. If not set, uses in-memory only. |
| `prettyPrint` | `boolean` | `false`     | Format JSON files with indentation                         |

## Features

- File-based JSON storage for development
- In-memory mode for testing (no `dataDir`)
- Audit logging support
- AI tool usage analytics
- Real-time change subscriptions

## File Structure

When using file-based storage:

```
.lattice/
├── config/
│   └── {entityType}/{entityId}/{scope}.json
├── audit/
│   └── {YYYY-MM-DD}.json
└── tool-usage/
    └── {YYYY-MM-DD}.json
```

## API

Implements the full `PersistenceProvider` interface from `@the-lattice-way/core`.

### Lifecycle

- `initialize(config)` - Initialize with configuration
- `isReady()` - Check if provider is ready
- `setup()` - Create required directories
- `destroy()` - Clean up resources

### Configuration

- `getConfig(params)` - Get a configuration value
- `setConfig(params)` - Set a configuration value
- `deleteConfig(params)` - Delete a configuration value
- `listConfigs(params)` - List configuration values
- `subscribe(callback)` - Subscribe to changes

### Audit & Analytics

- `createAuditLog(entry)` - Create an audit log entry
- `getAuditLog(params)` - Query audit logs
- `recordAiToolUsage(usage)` - Record tool usage
- `getAiToolStats(params)` - Get tool statistics