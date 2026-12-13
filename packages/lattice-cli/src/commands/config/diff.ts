/**
 * lattice config diff
 */

import { Command } from 'commander';
import chalk from 'chalk';
import { access } from 'fs/promises';
import {
  diffConfigValues,
  formatScope,
  parseScope,
  type ConfigAdmin,
} from '@the-lattice-way/core';
import { withProjectOptions, runCommand, readJsonFile, printDiff, assertFormat } from '../shared.js';

async function isFile(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

/** Values from a file (snapshot or key map), or the effective values at a scope. */
async function loadSide(
  input: string,
  getAdmin: () => Promise<ConfigAdmin>
): Promise<{ label: string; values: Record<string, unknown> }> {
  if (await isFile(input)) {
    const data = (await readJsonFile(input)) as Record<string, unknown>;
    const values = (typeof data.values === 'object' && data.values !== null ? data.values : data) as Record<
      string,
      unknown
    >;
    return { label: input, values };
  }
  const scope = parseScope(input);
  return { label: formatScope(scope), values: await (await getAdmin()).getEffective(scope) };
}

export function diffCommand(): Command {
  return withProjectOptions(
    new Command('diff')
      .description('Compare configuration. With no arguments, compares the defaults with the effective values at --scope.')
      .argument('[source]', 'A file from config extract, or a scope such as global or tenant:acme (scopes compare effective values, so extract files with --layer merged to compare them with a scope)')
      .argument('[target]', 'A file from config extract, or a scope')
      .option('--defaults-vs-overrides', 'Compare the defaults with the effective values at --scope (the default)')
      .option('-s, --scope <scope>', 'Scope for the defaults comparison', 'global')
      .option('-f, --format <format>', 'Output format (text, json)', 'text')
  ).action(async (source, target, options) =>
    runCommand(options, async (provider) => {
      assertFormat(options.format, ['text', 'json']);
      if ((source && !target) || (!source && target)) {
        throw new Error('Give both a source and a target, or neither to compare defaults with overrides.');
      }

      let admin: ConfigAdmin | undefined;
      const getAdmin = async () => (admin ??= (await provider.createAdmin({ write: false })).admin);

      let sourceLabel: string;
      let targetLabel: string;
      let entries;
      if (source && target && !options.defaultsVsOverrides) {
        const [a, b] = [await loadSide(source, getAdmin), await loadSide(target, getAdmin)];
        sourceLabel = a.label;
        targetLabel = b.label;
        entries = diffConfigValues(a.values, b.values);
      } else {
        const scope = parseScope(options.scope);
        sourceLabel = 'defaults';
        targetLabel = formatScope(scope);
        entries = await (await getAdmin()).diffDefaults(scope);
      }

      if (options.format === 'json') {
        console.log(JSON.stringify({ source: sourceLabel, target: targetLabel, differences: entries }, null, 2));
        return;
      }
      console.log(chalk.bold(`\nComparing ${sourceLabel} with ${targetLabel}:\n`));
      printDiff(entries);
    })
  );
}
