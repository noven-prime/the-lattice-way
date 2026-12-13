/**
 * Output Formatters
 *
 * Formatting utilities for CLI output.
 */

import chalk from 'chalk';
import Table from 'cli-table3';

/**
 * Format data as a table
 */
export function formatTable(
  headers: string[],
  rows: (string | number | boolean)[][],
  options?: { compact?: boolean }
): string {
  const table = new Table({
    head: headers.map((h) => chalk.cyan(h)),
    style: { head: [], border: options?.compact ? [] : undefined },
  });

  for (const row of rows) {
    table.push(row.map((cell) => formatValue(cell)));
  }

  return table.toString();
}

/**
 * Format a value for display
 */
export function formatValue(value: unknown): string {
  if (value === null || value === undefined) {
    return chalk.gray('null');
  }
  if (typeof value === 'boolean') {
    return value ? chalk.green('true') : chalk.gray('false');
  }
  if (typeof value === 'number') {
    return chalk.yellow(String(value));
  }
  if (typeof value === 'object') {
    return chalk.gray(JSON.stringify(value));
  }
  return String(value);
}

/**
 * Format JSON with syntax highlighting
 */
export function formatJson(obj: unknown, indent: number = 2): string {
  const json = JSON.stringify(obj, null, indent);

  // Basic syntax highlighting
  return json
    .replace(/"([^"]+)":/g, (_, key) => `${chalk.cyan(`"${key}"`)}:`)
    .replace(/: "([^"]*)"/g, (_, val) => `: ${chalk.green(`"${val}"`)}`)
    .replace(/: (\d+)/g, (_, num) => `: ${chalk.yellow(num)}`)
    .replace(/: (true|false)/g, (_, bool) => `: ${chalk.magenta(bool)}`)
    .replace(/: null/g, `: ${chalk.gray('null')}`);
}

/**
 * Format a diff
 */
export function formatDiff(
  added: string[],
  removed: string[],
  modified: Array<{ key: string; from: unknown; to: unknown }>
): string {
  const lines: string[] = [];

  if (added.length > 0) {
    lines.push(chalk.green.bold('\n+ Added:'));
    for (const key of added) {
      lines.push(chalk.green(`  + ${key}`));
    }
  }

  if (removed.length > 0) {
    lines.push(chalk.red.bold('\n- Removed:'));
    for (const key of removed) {
      lines.push(chalk.red(`  - ${key}`));
    }
  }

  if (modified.length > 0) {
    lines.push(chalk.yellow.bold('\n~ Modified:'));
    for (const { key, from, to } of modified) {
      lines.push(chalk.yellow(`  ~ ${key}:`));
      lines.push(chalk.red(`    - ${formatValue(from)}`));
      lines.push(chalk.green(`    + ${formatValue(to)}`));
    }
  }

  if (lines.length === 0) {
    return chalk.gray('No changes');
  }

  return lines.join('\n');
}

/**
 * Format a success message
 */
export function formatSuccess(message: string): string {
  return chalk.green(`✓ ${message}`);
}

/**
 * Format an error message
 */
export function formatError(message: string): string {
  return chalk.red(`✗ ${message}`);
}

/**
 * Format a warning message
 */
export function formatWarning(message: string): string {
  return chalk.yellow(`⚠ ${message}`);
}

/**
 * Format an info message
 */
export function formatInfo(message: string): string {
  return chalk.blue(`ℹ ${message}`);
}
