/**
 * lattice capability info
 */

import { Command } from 'commander';
import chalk from 'chalk';
import Table from 'cli-table3';
import { formatScope } from '@the-lattice-way/core';
import { withProjectOptions, runCommand, scopeFrom, printValue, assertFormat } from '../shared.js';

export function infoCommand(): Command {
  return withProjectOptions(
    new Command('info')
      .description('Show a capability, its features, settings and actions')
      .argument('<id>', 'Capability ID')
      .option('-s, --scope <scope>', 'Scope: global, tenant:<id>, user:<id> or tenant:<id>/user:<id>', 'global')
      .option('-f, --format <format>', 'Output format (pretty, json)', 'pretty')
  ).action(async (id, options) =>
    runCommand(options, async (provider) => {
      assertFormat(options.format, ['pretty', 'json']);
      const scope = scopeFrom(options);
      const { admin } = await provider.createAdmin({ write: false });
      const capability = await admin.getCapability(id, scope);
      if (!capability) {
        throw new Error(`Unknown capability "${id}". Run lattice capability list to see the ids.`);
      }

      if (options.format === 'json') {
        console.log(JSON.stringify(capability, null, 2));
        return;
      }

      console.log(chalk.bold(`\n${capability.name}`));
      console.log(chalk.gray(`ID: ${capability.id}`));
      if (capability.version) console.log(chalk.gray(`Version: ${capability.version}`));
      console.log(
        `Status at ${formatScope(scope)}: ${capability.enabled ? chalk.green('Enabled') : chalk.red('Disabled')} ` +
          chalk.gray(`(set by ${capability.source})`)
      );
      if (capability.description) console.log(chalk.gray(`\n${capability.description}`));

      if (capability.features.length) {
        console.log(chalk.bold('\nFeatures:'));
        const table = new Table({
          head: [chalk.cyan('ID'), chalk.cyan('Name'), chalk.cyan('Status'), chalk.cyan('Set by')],
          style: { head: [], border: [] },
        });
        for (const feature of capability.features) {
          table.push([
            feature.id,
            feature.name,
            feature.enabled ? chalk.green('Enabled') : chalk.gray('Disabled'),
            chalk.gray(feature.source),
          ]);
        }
        console.log(table.toString());
      }

      const settings = Object.entries(capability.settings);
      if (settings.length) {
        console.log(chalk.bold('\nSettings:'));
        for (const [name, value] of settings) console.log(`  ${name}: ${printValue(value)}`);
      }

      if (capability.actions.length) {
        console.log(chalk.bold('\nActions:'));
        const table = new Table({
          head: [chalk.cyan('ID'), chalk.cyan('Name'), chalk.cyan('AI')],
          style: { head: [], border: [] },
        });
        for (const action of capability.actions) {
          table.push([action.id, action.name, action.aiEnabled ? chalk.magenta('Yes') : chalk.gray('No')]);
        }
        console.log(table.toString());
      } else if (!capability.declaredIn.includes('manifest')) {
        console.log(
          chalk.gray('\nNo manifest loaded for this capability. Export manifests as `capabilities` from the config file to see features and actions.')
        );
      }
    })
  );
}
