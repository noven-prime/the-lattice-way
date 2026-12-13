/**
 * lattice config import
 */

import { Command } from 'commander';
import chalk from 'chalk';
import { parseScope } from '@the-lattice-way/core';
import { withProjectOptions, runCommand, cliActor, readJsonFile, printValue } from '../shared.js';

export function importCommand(): Command {
  return withProjectOptions(
    new Command('import')
      .description('Import overrides from a file made by config extract (or a key → value JSON map)')
      .argument('<file>', 'JSON file to import')
      .option('-l, --layer <layer>', 'Target layer (only overrides can be imported)', 'overrides')
      .option('-s, --scope <scope>', 'Scope to write to (defaults to the scope stored in the file, else global)')
      .option('--strategy <strategy>', 'merge keeps other overrides; replace removes overrides the file does not list', 'merge')
      .option('--dry-run', 'Show what would change without writing anything')
      .option('--actor <id>', 'Name recorded in the audit log (defaults to $LATTICE_ACTOR or $USER)')
      .option('--reason <text>', 'Reason recorded in the audit log')
  ).action(async (file, options) =>
    runCommand(options, async (provider) => {
      if (options.layer !== 'overrides') {
        throw new Error('Defaults come from lattice.config.ts and cannot be imported. Edit that file instead.');
      }
      const strategy = options.strategy === 'deep-merge' ? 'merge' : options.strategy;
      if (strategy !== 'merge' && strategy !== 'replace') {
        throw new Error(`Unknown strategy "${options.strategy}". Use merge or replace.`);
      }

      const input = await readJsonFile(file);
      const { admin } = await provider.createAdmin({ write: !options.dryRun });
      const result = await admin.importValues(input, {
        scope: options.scope ? parseScope(options.scope) : undefined,
        strategy,
        dryRun: options.dryRun,
        actor: cliActor(options),
        reason: options.reason,
      });

      const title = result.dryRun ? 'Dry run, nothing written' : 'Imported';
      console.log(chalk.bold(`${title} (${result.scope}, ${strategy})`));
      for (const change of result.set) {
        console.log(
          chalk.green(
            `  set ${change.key}: ${'from' in change ? `${printValue(change.from)} -> ` : ''}${printValue(change.to)}`
          )
        );
      }
      for (const change of result.removed) {
        console.log(chalk.red(`  remove ${change.key} (was ${printValue(change.from)})`));
      }
      console.log(
        chalk.gray(`  ${result.set.length} set, ${result.removed.length} removed, ${result.unchanged} unchanged`)
      );
    })
  );
}
