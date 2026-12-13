/**
 * lattice config validate
 */

import { Command } from 'commander';
import chalk from 'chalk';
import { ConfigAdmin, InMemoryPersistenceProvider, type LatticeConfig } from '@the-lattice-way/core';
import { withProjectOptions, runCommand, readJsonFile } from '../shared.js';
import { ConfigNotFoundError } from '../../providers/local-provider.js';

export function validateCommand(): Command {
  return withProjectOptions(
    new Command('validate')
      .description('Check a config file (from config extract, a key map, or a LatticeConfig JSON) before importing it')
      .argument('<file>', 'JSON file to validate')
      .option('--strict', 'Treat warnings (unknown capabilities, features or surfaces) as errors')
  ).action(async (file, options) =>
    runCommand(options, async (provider) => {
      const input = await readJsonFile(file);

      // Check against the project's capabilities when there is a project.
      let admin: ConfigAdmin;
      let checkedAgainstProject = true;
      try {
        admin = (await provider.createAdmin({ write: false })).admin;
      } catch (error) {
        if (!(error instanceof ConfigNotFoundError) || options.config) throw error;
        checkedAgainstProject = false;
        admin = new ConfigAdmin({
          config: { app: { id: 'unknown', version: '0.0.0' }, capabilities: {} } as unknown as LatticeConfig,
          persistence: new InMemoryPersistenceProvider(),
        });
      }

      const result = admin.validate(input);
      const warnings = checkedAgainstProject
        ? result.warnings
        : result.warnings.filter((w) => !w.message.startsWith('Unknown capability'));

      for (const error of result.errors) console.log(chalk.red(`  ✗ ${error.path}: ${error.message}`));
      for (const warning of warnings) console.log(chalk.yellow(`  ⚠ ${warning.path}: ${warning.message}`));
      if (!checkedAgainstProject) {
        console.log(chalk.gray('  No lattice config found, so capability ids were not checked.'));
      }

      const failed = result.errors.length > 0 || (options.strict && warnings.length > 0);
      if (failed) {
        console.log(
          chalk.red(
            `Validation failed: ${result.errors.length} error(s), ${warnings.length} warning(s)${options.strict ? ' (strict)' : ''}`
          )
        );
        process.exitCode = 1;
        return;
      }
      console.log(
        chalk.green(
          `Valid ${result.kind === 'lattice-config' ? 'LatticeConfig' : 'configuration'}` +
            (warnings.length ? ` with ${warnings.length} warning(s)` : '')
        )
      );
    })
  );
}
