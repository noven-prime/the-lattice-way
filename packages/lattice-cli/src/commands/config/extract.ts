/**
 * lattice config extract
 */

import { Command } from 'commander';
import { writeFile } from 'fs/promises';
import chalk from 'chalk';
import { withProjectOptions, runCommand, scopeFrom, assertFormat } from '../shared.js';

export function extractCommand(): Command {
  return withProjectOptions(
    new Command('extract')
      .description('Write a configuration layer to a JSON file')
      .option('-l, --layer <layer>', 'Layer to extract (defaults, overrides, merged)', 'overrides')
      .option('-s, --scope <scope>', 'Scope: global, tenant:<id>, user:<id> or tenant:<id>/user:<id>', 'global')
      .option('-o, --output <file>', 'Output file, or - for standard output', './config.json')
      .option('-f, --format <format>', 'Output format (json)', 'json')
  ).action(async (options) =>
    runCommand(options, async (provider) => {
      assertFormat(options.format, ['json']);
      if (!['defaults', 'overrides', 'merged'].includes(options.layer)) {
        throw new Error(`Unknown layer "${options.layer}". Use defaults, overrides or merged.`);
      }
      const { admin } = await provider.createAdmin({ write: false });
      const snapshot = await admin.exportLayer(options.layer, scopeFrom(options));
      const content = `${JSON.stringify(snapshot, null, 2)}\n`;

      if (options.output === '-') {
        process.stdout.write(content);
        return;
      }

      await writeFile(options.output, content, 'utf-8');
      const count = Object.keys(snapshot.values).length;
      console.log(chalk.green(`Wrote ${count} value${count === 1 ? '' : 's'} to ${options.output}`));
      console.log(chalk.gray(`  Layer: ${snapshot.layer}`));
      console.log(chalk.gray(`  Scope: ${snapshot.scope}`));
    })
  );
}
