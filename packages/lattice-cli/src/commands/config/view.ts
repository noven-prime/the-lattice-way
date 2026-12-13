/**
 * lattice config view
 */

import { Command } from 'commander';
import chalk from 'chalk';
import Table from 'cli-table3';
import { formatScope } from '@the-lattice-way/core';
import { withProjectOptions, runCommand, scopeFrom, printValue, assertFormat } from '../shared.js';

export function viewCommand(): Command {
  return withProjectOptions(
    new Command('view')
      .description('View configuration values and where each one comes from')
      .option('-s, --scope <scope>', 'Scope: global, tenant:<id>, user:<id> or tenant:<id>/user:<id>', 'global')
      .option('-e, --entity <prefix>', 'Only keys starting with this (e.g. capability:orders)')
      .option('-m, --merged', 'Show effective values from every layer, not just overrides at the scope')
      .option('-f, --format <format>', 'Output format (table, json)', 'table')
  ).action(async (options) =>
    runCommand(options, async (provider) => {
      assertFormat(options.format, ['table', 'json']);
      const scope = scopeFrom(options);
      const { admin } = await provider.createAdmin({ write: false });
      const entries = await admin.view({ scope, merged: options.merged, entity: options.entity });

      if (options.format === 'json') {
        console.log(JSON.stringify(entries, null, 2));
        return;
      }

      const heading = options.merged ? 'Effective configuration' : 'Overrides';
      console.log(chalk.bold(`\n${heading} (${formatScope(scope)})`));
      if (entries.length === 0) {
        console.log(
          chalk.gray(options.merged ? 'No values.' : 'No overrides at this scope. Use --merged to see effective values.')
        );
        return;
      }

      const table = new Table({
        head: [chalk.cyan('Key'), chalk.cyan('Value'), chalk.cyan('Source')],
        style: { head: [], border: [] },
      });
      for (const entry of entries) {
        table.push([entry.key, printValue(entry.value), chalk.gray(entry.source)]);
      }
      console.log(table.toString());
    })
  );
}
