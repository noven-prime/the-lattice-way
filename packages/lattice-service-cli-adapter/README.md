# @the-lattice-way/service-cli-adapter

CLI adapter for Lattice service layer.

## Installation

```bash
pnpm add @the-lattice-way/service-cli-adapter
```

## Usage

```typescript
import {
  LatticeRuntime,
  ServiceRegistry,
  ServiceExecutor,
  allServiceActions,
} from '@the-lattice-way/core';
import { createLatticeCli, parseArgs } from '@the-lattice-way/service-cli-adapter';

// Create runtime and service layer
const runtime = new LatticeRuntime({ config, persistence });
await runtime.initialize();

const registry = new ServiceRegistry({ runtime });
registry.registerActions(allServiceActions);

const executor = new ServiceExecutor({ registry, runtime });

// Create CLI
const cli = createLatticeCli({
  registry,
  executor,
  runtime,
  prefix: 'lattice',
});

// Run command
const args = parseArgs(process.argv.slice(2));
const result = await cli.execute(args.command, args.params, args.options);

console.log(result.output);
```

## CLI Commands

Commands are generated from registered actions:

```bash
# Configuration
lattice config get --entity-type capability --entity-id my-cap
lattice config set --entity-type capability --entity-id my-cap --value '{"enabled":true}'
lattice config list --entity-type capability
lattice config delete --entity-type capability --entity-id my-cap

# Capabilities
lattice capabilities list
lattice capabilities get --id my-capability

# Health
lattice health check
lattice status get
```

## Output Formats

```bash
# Table output (default)
lattice capabilities list

# JSON output
lattice capabilities list --format json

# Plain text
lattice health check --format text
```

## Configuration

| Option           | Type              | Default      | Description                   |
| ---------------- | ----------------- | ------------ | ----------------------------- |
| `registry`       | `ServiceRegistry` | **required** | Service registry with actions |
| `executor`       | `ServiceExecutor` | **required** | Service executor              |
| `runtime`        | `LatticeRuntime`  | **required** | Lattice runtime instance      |
| `prefix`         | `string`          | `'lattice'`  | Command prefix                |
| `getUserContext` | `function`        | Default      | Custom user context provider  |

## Output Utilities

```typescript
import { formatTable, formatKeyValue, formatJson } from '@the-lattice-way/service-cli-adapter';

// Table formatting
const table = formatTable(data, {
  columns: [
    { key: 'id', header: 'ID', width: 20 },
    { key: 'name', header: 'Name' },
  ],
});

// Key-value formatting
const kv = formatKeyValue({
  'Status': 'Healthy',
  'Uptime': '24h',
});

// JSON formatting
const json = formatJson(data, { pretty: true });
```