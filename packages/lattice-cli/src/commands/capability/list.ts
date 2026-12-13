/**
 * lattice capability list
 */

import { Command } from 'commander';
import chalk from 'chalk';
import Table from 'cli-table3';
import { formatScope } from '@the-lattice-way/core';
import { withProjectOptions, runCommand, scopeFrom, assertFormat } from '../shared.js';

export function listCommand(): Command {
  return withProjectOptions(
    new Command('list')
      .alias('ls')
      .description('List capabilities and whether each is enabled at a scope')
      .option('-e, --enabled', 'Show only enabled capabilities')
      .option('-d, --disabled', 'Show only disabled capabilities')
      .option('-s, --scope <scope>', 'Scope: global, tenant:<id>, user:<id> or tenant:<id>/user:<id>', 'global')
      .option('-f, --format <format>', 'Output format (table, json)', 'table')
  ).action(async (options) =>
    runCommand(options, async (provider) => {
      assertFormat(options.format, ['table', 'json']);
      const scope = scopeFrom(options);
      const { admin } = await provider.createAdmin({ write: false });
      const capabilities = (await admin.listCapabilities(scope)).filter((cap) => {
        if (options.enabled && !cap.enabled) return false;
        if (options.disabled && cap.enabled) return false;
        return true;
      });

      if (options.format === 'json') {
        console.log(JSON.stringify(capabilities, null, 2));
        return;
      }

      const table = new Table({
        head: [
          chalk.cyan('ID'),
          chalk.cyan('Name'),
          chalk.cyan('Version'),
          chalk.cyan('Status'),
          chalk.cyan('Set by'),
          chalk.cyan('Features'),
        ],
        style: { head: [], border: [] },
      });
      for (const cap of capabilities) {
        const featuresOn = cap.features.filter((f) => f.enabled).length;
        table.push([
          cap.id,
          cap.name,
          cap.version ?? chalk.gray('-'),
          cap.enabled ? chalk.green('Enabled') : chalk.gray('Disabled'),
          chalk.gray(cap.source),
          cap.features.length ? `${featuresOn}/${cap.features.length}` : chalk.gray('-'),
        ]);
      }

      console.log(chalk.bold(`\nCapabilities (${formatScope(scope)}):\n`));
      console.log(table.toString());
      console.log(chalk.gray(`\n${capabilities.length} capabilit${capabilities.length === 1 ? 'y' : 'ies'} found`));
    })
  );
}
