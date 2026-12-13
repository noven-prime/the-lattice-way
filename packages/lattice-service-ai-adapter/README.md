# @the-lattice-way/service-ai-adapter

AI tool adapter for Lattice service layer. Creates LLM-compatible tool definitions from Lattice actions.

## Installation

```bash
pnpm add @the-lattice-way/service-ai-adapter
```

## Usage

```typescript
import {
  LatticeRuntime,
  ServiceRegistry,
  ServiceExecutor,
  allServiceActions,
} from '@the-lattice-way/core';
import { createLatticeTools } from '@the-lattice-way/service-ai-adapter';

// Create runtime and service layer
const runtime = new LatticeRuntime({ config, persistence });
await runtime.initialize();

const registry = new ServiceRegistry({ runtime });
registry.registerActions(allServiceActions);

const executor = new ServiceExecutor({ registry, runtime });

// Create AI tools
const tools = createLatticeTools({
  registry,
  executor,
  runtime,
  prefix: 'lattice',
});

// Get tool definitions for your LLM
const openaiTools = tools.toApiFormat('openai');
const anthropicTools = tools.toApiFormat('anthropic');
```

## Configuration

| Option           | Type              | Default      | Description                       |
| ---------------- | ----------------- | ------------ | --------------------------------- |
| `registry`       | `ServiceRegistry` | **required** | Service registry with actions     |
| `executor`       | `ServiceExecutor` | **required** | Service executor                  |
| `runtime`        | `LatticeRuntime`  | **required** | Lattice runtime instance          |
| `prefix`         | `string`          | `'lattice'`  | Tool name prefix                  |
| `filter`         | `function`        | `() => true` | Filter which actions become tools |
| `getUserContext` | `function`        | Default      | Custom user context provider      |

## Tool Definitions

Actions are converted to AI tool definitions:

```typescript
// Action: config.get
// Tool name: lattice_config_get
{
  name: 'lattice_config_get',
  description: 'Get configuration for an entity',
  inputSchema: {
    type: 'object',
    properties: {
      entityType: { type: 'string', description: 'Entity type' },
      entityId: { type: 'string', description: 'Entity ID' },
    },
    required: ['entityType', 'entityId'],
  },
  readOnly: true,
  actionId: 'config.get',
}
```

## API Formats

### OpenAI

```typescript
const tools = latticeTools.toApiFormat('openai');
// [{ type: 'function', function: { name, description, parameters } }]
```

### Anthropic

```typescript
const tools = latticeTools.toApiFormat('anthropic');
// [{ name, description, input_schema }]
```

### Generic

```typescript
const tools = latticeTools.toApiFormat('generic');
// [{ name, description, inputSchema, readOnly, actionId }]
```

## Executing Tools

```typescript
// When LLM calls a tool
const result = await tools.execute('lattice_config_get', {
  entityType: 'capability',
  entityId: 'my-capability',
});

if (result.success) {
  console.log(result.data);
} else {
  console.error(result.error);
}
```

## Documentation Enrichment (v0.2.1)

When capabilities include `docs` on their manifest, tool descriptions can be enriched with user-facing help text, warnings, and examples. Use `getToolSchema(tool, actionDoc?)` or `buildAiSystemPrompt()` from `@the-lattice-way/react` to generate doc-enriched prompts.

## Filtering Tools

```typescript
const tools = createLatticeTools({
  // ...
  filter: (action) => {
    // Only expose read-only actions
    return action.readOnly === true;
  },
});
```

## Category-Specific Tools

```typescript
import { createCategoryTools } from '@the-lattice-way/service-ai-adapter';

// Only config-related tools
const configTools = createCategoryTools(config, 'config');
```