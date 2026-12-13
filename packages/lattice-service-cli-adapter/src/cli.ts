/**
 * Lattice CLI Adapter
 *
 * Creates CLI commands from the Lattice service layer.
 */

import { randomUUID } from 'node:crypto';
import type {
  ServiceRegistry,
  ServiceExecutor,
  ApiServiceAction,
  ServiceUserContext,
  ServiceContext,
  LatticeRuntime,
} from '@the-lattice-way/core';
import { formatTable, formatKeyValue, type TableColumn } from './output/table.js';
import { formatJson } from './output/json.js';

/**
 * CLI output format
 */
export type OutputFormat = 'table' | 'json' | 'text';

/**
 * Configuration for creating CLI
 */
export interface CreateCliConfig {
  /** Service registry with registered actions */
  registry: ServiceRegistry;
  /** Service executor for running actions */
  executor: ServiceExecutor;
  /** Lattice runtime instance */
  runtime: LatticeRuntime;
  /** Default output format */
  defaultFormat?: OutputFormat;
  /** User context provider */
  getUserContext?: () => Promise<ServiceUserContext>;
  /** Custom output handler */
  output?: (message: string) => void;
  /** Custom error handler */
  errorOutput?: (message: string) => void;
}

/**
 * CLI command definition
 */
export interface CliCommand {
  /** Command name (e.g., 'config:get') */
  name: string;
  /** Command description */
  description: string;
  /** Action ID this command maps to */
  actionId: string;
  /** The action definition */
  action: ApiServiceAction;
  /** Execute the command */
  execute: (args: Record<string, unknown>, options: CommandOptions) => Promise<CommandResult>;
}

/**
 * Command execution options
 */
export interface CommandOptions {
  /** Output format */
  format?: OutputFormat;
  /** Show verbose output */
  verbose?: boolean;
  /** Quiet mode (minimal output) */
  quiet?: boolean;
}

/**
 * Command execution result
 */
export interface CommandResult {
  /** Whether the command succeeded */
  success: boolean;
  /** Result data */
  data?: unknown;
  /** Error message if failed */
  error?: string;
  /** Exit code */
  exitCode: number;
}

/**
 * Lattice CLI instance
 */
export interface LatticeCli {
  /** All available commands */
  commands: Map<string, CliCommand>;
  /** Execute a command by name */
  execute: (commandName: string, args: Record<string, unknown>, options?: CommandOptions) => Promise<CommandResult>;
  /** Get help text for a command */
  getHelp: (commandName?: string) => string;
  /** List all available commands */
  listCommands: () => CliCommand[];
}

/**
 * Create a Lattice CLI from the service registry
 */
export function createLatticeCli(config: CreateCliConfig): LatticeCli {
  const {
    registry,
    executor,
    runtime,
    defaultFormat = 'table',
    getUserContext = defaultGetUserContext,
    output = console.log,
    errorOutput = console.error,
  } = config;

  const commands = new Map<string, CliCommand>();

  // Get all registered actions and create commands
  const actions = registry.getAllActions();

  for (const action of actions) {
    const commandName = actionIdToCommandName(action.id);
    const command = createCommand(action, executor, runtime, getUserContext, defaultFormat, output, errorOutput);
    commands.set(commandName, command);
  }

  return {
    commands,

    async execute(commandName: string, args: Record<string, unknown>, options: CommandOptions = {}): Promise<CommandResult> {
      const command = commands.get(commandName);

      if (!command) {
        errorOutput(`Unknown command: ${commandName}`);
        return { success: false, error: `Unknown command: ${commandName}`, exitCode: 1 };
      }

      return command.execute(args, { ...options, format: options.format ?? defaultFormat });
    },

    getHelp(commandName?: string): string {
      if (commandName) {
        const command = commands.get(commandName);
        if (!command) {
          return `Unknown command: ${commandName}`;
        }
        return formatCommandHelp(command);
      }
      return formatGeneralHelp(Array.from(commands.values()));
    },

    listCommands(): CliCommand[] {
      return Array.from(commands.values());
    },
  };
}

/**
 * Create a CLI command from a service action
 */
function createCommand(
  action: ApiServiceAction,
  executor: ServiceExecutor,
  runtime: LatticeRuntime,
  getUserContext: () => Promise<ServiceUserContext>,
  defaultFormat: OutputFormat,
  output: (message: string) => void,
  errorOutput: (message: string) => void
): CliCommand {
  const commandName = actionIdToCommandName(action.id);

  return {
    name: commandName,
    description: action.description,
    actionId: action.id,
    action,

    async execute(args: Record<string, unknown>, options: CommandOptions): Promise<CommandResult> {
      const format = options.format ?? defaultFormat;

      try {
        const userContext = await getUserContext();

        const context: ServiceContext = {
          userContext,
          requestId: randomUUID(),
          runtime,
          data: new Map(),
          startTime: Date.now(),
        };

        // Evaluate pre-action gates (v0.3.0)
        if (action.gates?.length) {
          await runtime.gates.runGates(action.gates, {
            capabilityId: action.capabilityId ?? '',
            actionId: action.id,
            params: args,
            executionContext: {
              scope: {
                type: userContext.scope ?? 'cli',
                id: userContext.tenantId ?? userContext.userId ?? 'local',
              },
              permissions: [],
              userId: userContext.userId,
            },
            registry: runtime,
          });
        }

        const result = await executor.execute({
          actionId: action.id,
          params: args,
          context,
        });

        if (result.success) {
          if (!options.quiet) {
            const formattedOutput = formatOutput(result.data, format, action);
            output(formattedOutput);
          }
          return { success: true, data: result.data, exitCode: 0 };
        } else {
          const errorMessage = result.error?.message ?? 'Command execution failed';
          if (!options.quiet) {
            errorOutput(`Error: ${errorMessage}`);
          }
          return { success: false, error: errorMessage, exitCode: 1 };
        }
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Unknown error';
        if (!options.quiet) {
          errorOutput(`Error: ${errorMessage}`);
        }
        return { success: false, error: errorMessage, exitCode: 1 };
      }
    },
  };
}

/**
 * Convert action ID to command name
 */
function actionIdToCommandName(actionId: string): string {
  // Convert 'config.get' to 'config:get'
  return actionId.replace(/\./g, ':');
}

/**
 * Default user context provider
 */
async function defaultGetUserContext(): Promise<ServiceUserContext> {
  return {
    userId: process.env.LATTICE_USER_ID ?? 'cli-user',
    tenantId: process.env.LATTICE_TENANT_ID,
    scope: process.env.LATTICE_USER_SCOPE ?? 'admin',
    attributes: {},
  };
}

/**
 * Format command output based on format
 */
function formatOutput(data: unknown, format: OutputFormat, action: ApiServiceAction): string {
  if (data === null || data === undefined) {
    return 'No data returned.';
  }

  switch (format) {
    case 'json':
      return formatJson(data);

    case 'text':
      if (typeof data === 'object' && data !== null) {
        return formatKeyValue(data as Record<string, unknown>);
      }
      return String(data);

    case 'table':
    default:
      return formatTableOutput(data, action);
  }
}

/**
 * Format output as table based on action type
 */
function formatTableOutput(data: unknown, action: ApiServiceAction): string {
  if (typeof data !== 'object' || data === null) {
    return String(data);
  }

  const dataObj = data as Record<string, unknown>;

  // Check if this is a list response
  if (Array.isArray(dataObj.items) || Array.isArray(dataObj.tools) ||
      Array.isArray(dataObj.capabilities) || Array.isArray(dataObj.surfaces) ||
      Array.isArray(dataObj.experiences) || Array.isArray(dataObj.entries) ||
      Array.isArray(dataObj.actions)) {
    const items = (dataObj.items ?? dataObj.tools ?? dataObj.capabilities ??
      dataObj.surfaces ?? dataObj.experiences ?? dataObj.entries ??
      dataObj.actions) as Record<string, unknown>[];

    if (items.length === 0) {
      return 'No items found.';
    }

    const columns = inferColumns(items[0], action);
    return formatTable(items, { columns });
  }

  // Single object response
  return formatKeyValue(dataObj);
}

/**
 * Infer table columns from data
 */
function inferColumns(sample: Record<string, unknown>, _action: ApiServiceAction): TableColumn[] {
  const keys = Object.keys(sample);
  const columns: TableColumn[] = [];

  // Common fields to prioritize
  const priorityFields = ['id', 'name', 'key', 'entityType', 'entityId', 'status', 'enabled', 'timestamp'];

  for (const field of priorityFields) {
    if (keys.includes(field)) {
      columns.push({
        header: formatHeader(field),
        key: field,
        transform: (value) => formatValue(value),
      });
    }
  }

  // Add remaining fields (up to 6 total)
  for (const key of keys) {
    if (columns.length >= 6) break;
    if (!priorityFields.includes(key)) {
      columns.push({
        header: formatHeader(key),
        key,
        transform: (value) => formatValue(value),
      });
    }
  }

  return columns;
}

/**
 * Format a header name
 */
function formatHeader(key: string): string {
  return key
    .replace(/([A-Z])/g, ' $1')
    .replace(/^./, (str) => str.toUpperCase())
    .trim();
}

/**
 * Format a value for display
 */
function formatValue(value: unknown): string {
  if (value === null || value === undefined) {
    return 'N/A';
  }
  if (typeof value === 'boolean') {
    return value ? 'Yes' : 'No';
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value === 'object') {
    if (Array.isArray(value)) {
      return `[${value.length} items]`;
    }
    return '{...}';
  }
  return String(value);
}

/**
 * Format help for a specific command
 */
function formatCommandHelp(command: CliCommand): string {
  const lines: string[] = [];

  lines.push(`Command: ${command.name}`);
  lines.push(`Description: ${command.description}`);
  lines.push('');

  // Add parameter info if available from the action schema
  if (command.action.paramsSchema) {
    lines.push('Parameters:');
    // Would parse Zod schema to extract parameter info
    lines.push('  (See action documentation for parameter details)');
  }

  lines.push('');
  lines.push('Options:');
  lines.push('  --format <format>  Output format: table, json, text');
  lines.push('  --verbose          Show verbose output');
  lines.push('  --quiet            Suppress output');

  return lines.join('\n');
}

/**
 * Format general help
 */
function formatGeneralHelp(commands: CliCommand[]): string {
  const lines: string[] = [];

  lines.push('Lattice CLI');
  lines.push('');
  lines.push('Available commands:');
  lines.push('');

  // Group by category
  const grouped = new Map<string, CliCommand[]>();

  for (const command of commands) {
    const category = command.name.split(':')[0];
    if (!grouped.has(category)) {
      grouped.set(category, []);
    }
    grouped.get(category)!.push(command);
  }

  for (const [category, categoryCommands] of grouped) {
    lines.push(`  ${category}:`);
    for (const cmd of categoryCommands) {
      lines.push(`    ${cmd.name.padEnd(25)} ${cmd.description}`);
    }
    lines.push('');
  }

  lines.push('Use "lattice help <command>" for more information about a command.');

  return lines.join('\n');
}

/**
 * Parse CLI arguments into structured format
 */
export function parseArgs(argv: string[]): {
  command: string;
  args: Record<string, unknown>;
  options: CommandOptions;
} {
  const args: Record<string, unknown> = {};
  const options: CommandOptions = {};
  let command = '';

  let i = 0;

  // First non-option argument is the command
  while (i < argv.length) {
    const arg = argv[i];

    if (!arg.startsWith('-')) {
      if (!command) {
        command = arg;
      } else {
        // Positional argument
        const existingPositional = args._positional as string[] | undefined;
        args._positional = [...(existingPositional ?? []), arg];
      }
      i++;
      continue;
    }

    // Handle options
    if (arg === '--format' && i + 1 < argv.length) {
      options.format = argv[++i] as OutputFormat;
    } else if (arg === '--verbose' || arg === '-v') {
      options.verbose = true;
    } else if (arg === '--quiet' || arg === '-q') {
      options.quiet = true;
    } else if (arg.startsWith('--')) {
      // Named argument
      const key = arg.slice(2);
      const nextArg = argv[i + 1];

      if (nextArg && !nextArg.startsWith('-')) {
        // Try to parse as JSON
        try {
          args[key] = JSON.parse(nextArg);
        } catch {
          args[key] = nextArg;
        }
        i++;
      } else {
        // Boolean flag
        args[key] = true;
      }
    }

    i++;
  }

  return { command, args, options };
}
