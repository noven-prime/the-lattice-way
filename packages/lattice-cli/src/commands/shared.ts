/**
 * Helpers shared by the `config` and `capability` commands.
 */

import { Command } from 'commander';
import chalk from 'chalk';
import { readFile } from 'fs/promises';
import { parseScope, type ConfigScope, type ConfigDiffEntry } from '@the-lattice-way/core';
import { LocalProvider } from '../providers/local-provider.js';

/** Options every project-aware command accepts. */
export interface ProjectOptions {
  config?: string;
  dataDir?: string;
  scope?: string;
}

/** Add `--config` and `--data-dir` to a command. */
export function withProjectOptions(command: Command): Command {
  return command
    .option('-c, --config <path>', 'Path to lattice.config.ts (found in the current directory by default)')
    .option('--data-dir <dir>', 'Where overrides and the audit log are kept', './.lattice');
}

export function providerFor(options: ProjectOptions): LocalProvider {
  return new LocalProvider({ configPath: options.config, storagePath: options.dataDir });
}

export function scopeFrom(options: ProjectOptions): ConfigScope {
  return parseScope(options.scope);
}

/** Who is recorded in the audit log for changes made from the CLI. */
export function cliActor(options: { actor?: string } = {}): string {
  return options.actor ?? process.env.LATTICE_ACTOR ?? process.env.USER ?? process.env.USERNAME ?? 'cli';
}

/**
 * Run a command body: print a readable error and set a failing exit code
 * instead of throwing, and close the provider afterwards.
 */
export async function runCommand(
  options: ProjectOptions,
  body: (provider: LocalProvider) => Promise<void>
): Promise<void> {
  const provider = providerFor(options);
  try {
    await body(provider);
  } catch (error) {
    console.error(chalk.red(error instanceof Error ? error.message : String(error)));
    process.exitCode = 1;
  } finally {
    await provider.close();
  }
}

export function printValue(value: unknown): string {
  if (value === undefined) return chalk.gray('(not set)');
  if (typeof value === 'boolean') return value ? chalk.green('true') : chalk.red('false');
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

export function printDiff(entries: ConfigDiffEntry[]): void {
  if (entries.length === 0) {
    console.log(chalk.green('No differences found.'));
    return;
  }
  for (const entry of entries) {
    if (entry.kind === 'added') console.log(chalk.green(`+ ${entry.key}: ${printValue(entry.to)}`));
    else if (entry.kind === 'removed') console.log(chalk.red(`- ${entry.key}: ${printValue(entry.from)}`));
    else console.log(chalk.yellow(`~ ${entry.key}: ${printValue(entry.from)} -> ${printValue(entry.to)}`));
  }
  console.log(chalk.gray(`\n${entries.length} difference${entries.length === 1 ? '' : 's'}`));
}

export async function readJsonFile(path: string): Promise<unknown> {
  const content = await readFile(path, 'utf-8');
  try {
    return JSON.parse(content);
  } catch (error) {
    throw new Error(`${path} is not valid JSON: ${(error as Error).message}`);
  }
}

export function assertFormat(format: string, allowed: string[]): void {
  if (!allowed.includes(format)) {
    throw new Error(`Unknown format "${format}". Use ${allowed.join(' or ')}.`);
  }
}
