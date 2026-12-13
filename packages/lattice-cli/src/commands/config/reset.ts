/**
 * lattice config reset
 */

import { Command } from 'commander';
import chalk from 'chalk';
import { formatScope } from '@the-lattice-way/core';
import { withProjectOptions, runCommand, scopeFrom, cliActor } from '../shared.js';

export function resetCommand(): Command {
  return withProjectOptions(
    new Command('reset')
      .description('Remove overrides at a scope so the defaults (or a wider scope) apply again')
      .option('-e, --entity <prefix>', 'Remove overrides whose key starts with this (e.g. capability:orders)')
      .option('--all', 'Remove every override at the scope')
      .option('-s, --scope <scope>', 'Scope: global, tenant:<id>, user:<id> or tenant:<id>/user:<id>', 'global')
      .option('--actor <id>', 'Name recorded in the audit log (defaults to $LATTICE_ACTOR or $USER)')
      .option('--reason <text>', 'Reason recorded in the audit log')
  ).action(async (options) =>
    runCommand(options, async (provider) => {
      if (!options.entity && !options.all) {
        throw new Error('Pass --entity <prefix> to choose what to reset, or --all to reset everything at the scope.');
      }
      const scope = scopeFrom(options);
      const { admin } = await provider.createAdmin();
      const removed = await admin.clearPrefix(options.all ? '' : options.entity, {
        scope,
        actor: cliActor(options),
        reason: options.reason,
      });
      if (removed.length === 0) {
        console.log(chalk.gray(`No overrides to remove at ${formatScope(scope)}.`));
        return;
      }
      for (const key of removed) console.log(chalk.green(`  removed ${key}`));
      console.log(chalk.gray(`${removed.length} override(s) removed at ${formatScope(scope)}`));
    })
  );
}
