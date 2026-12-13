/**
 * CLI suite — compose many Lattice apps into one CLI.
 *
 * `bin <namespace> <command>` in spirit; concretely each app's commands are
 * re-keyed under `<namespace>:<command>` (the Lattice CLI already uses `:` as
 * its command separator, so `config:get` on the `books` app becomes
 * `books:config:get`).
 *
 * Built entirely on top of the single-app `createLatticeCli` — each app's
 * commands keep their own executor/runtime closure, so dispatch routes to the
 * right backend for free. The adapter is untouched.
 */

import {
  createLatticeCli,
  type LatticeCli,
  type CliCommand,
  type CommandOptions,
  type CommandResult,
  type OutputFormat,
} from '@the-lattice-way/service-cli-adapter';
import { assertValidNamespaces, type LatticeMountedApp } from './types.js';

export interface CreateCliSuiteConfig {
  /** The applications to mount, each under its own namespace. */
  apps: LatticeMountedApp[];
  /** Default output format for every app's commands. */
  defaultFormat?: OutputFormat;
  /** Custom output handler (passed through to each app). */
  output?: (message: string) => void;
  /** Custom error handler (passed through to each app). */
  errorOutput?: (message: string) => void;
}

/**
 * Compose a single {@link LatticeCli} from multiple mounted apps.
 *
 * The returned object is the same shape the single-app adapter returns, so it
 * drops straight into an existing `bin` + `parseArgs` entrypoint — the only
 * difference is that command names carry a `<namespace>:` prefix.
 */
export function createLatticeCliSuite(config: CreateCliSuiteConfig): LatticeCli {
  const { apps, defaultFormat = 'table', output = console.log, errorOutput = console.error } = config;

  assertValidNamespaces(apps);

  const commands = new Map<string, CliCommand>();

  for (const app of apps) {
    const cli = createLatticeCli({
      registry: app.registry,
      executor: app.executor,
      runtime: app.runtime,
      defaultFormat,
      getUserContext: app.getUserContext,
      output,
      errorOutput,
    });

    for (const [name, command] of cli.commands) {
      // Respect a per-app action filter, if the mount declared one.
      if (app.filter && !app.filter(command.action)) continue;

      const namespacedName = `${app.namespace}:${name}`;
      // Re-key under the namespace. The command's execute closure already binds
      // this app's executor/runtime, so routing is implicit.
      commands.set(namespacedName, { ...command, name: namespacedName });
    }
  }

  return {
    commands,

    async execute(
      commandName: string,
      args: Record<string, unknown>,
      options: CommandOptions = {},
    ): Promise<CommandResult> {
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
        if (!command) return `Unknown command: ${commandName}`;
        return [
          `Command: ${command.name}`,
          `Description: ${command.description}`,
          '',
          'Options:',
          '  --format <format>  Output format: table, json, text',
          '  --verbose          Show verbose output',
          '  --quiet            Suppress output',
        ].join('\n');
      }
      return formatSuiteHelp(Array.from(commands.values()));
    },

    listCommands(): CliCommand[] {
      return Array.from(commands.values());
    },
  };
}

/** General help grouped by mount namespace (the first command segment). */
function formatSuiteHelp(commands: CliCommand[]): string {
  const lines: string[] = ['Lattice CLI', '', 'Available commands:', ''];

  const grouped = new Map<string, CliCommand[]>();
  for (const command of commands) {
    const namespace = command.name.split(':')[0];
    const bucket = grouped.get(namespace);
    if (bucket) bucket.push(command);
    else grouped.set(namespace, [command]);
  }

  for (const [namespace, namespaceCommands] of grouped) {
    lines.push(`  ${namespace}:`);
    for (const cmd of namespaceCommands) {
      lines.push(`    ${cmd.name.padEnd(28)} ${cmd.description}`);
    }
    lines.push('');
  }

  lines.push('Use "<bin> help <command>" for more information about a command.');
  return lines.join('\n');
}
