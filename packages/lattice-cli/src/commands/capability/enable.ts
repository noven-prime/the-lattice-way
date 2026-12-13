/**
 * lattice capability enable / disable
 */

import { Command } from 'commander';
import chalk from 'chalk';
import { formatScope } from '@the-lattice-way/core';
import { withProjectOptions, runCommand, scopeFrom, cliActor } from '../shared.js';

interface ToggleOptions {
  scope?: string;
  feature?: string;
  disable?: boolean;
  actor?: string;
  reason?: string;
  config?: string;
  dataDir?: string;
}

async function toggle(id: string, enabled: boolean, options: ToggleOptions): Promise<void> {
  await runCommand(options, async (provider) => {
    const scope = scopeFrom(options);
    const { admin } = await provider.createAdmin();
    const write = { scope, actor: cliActor(options), reason: options.reason };
    const { previous } = options.feature
      ? await admin.setFeatureEnabled(id, options.feature, enabled, write)
      : await admin.setCapabilityEnabled(id, enabled, write);

    const target = options.feature ? `Feature ${options.feature} of ${id}` : `Capability ${id}`;
    console.log(chalk.green(`${target} ${enabled ? 'enabled' : 'disabled'} at ${formatScope(scope)}`));
    if (previous === enabled) console.log(chalk.gray('  It was already set this way at this scope.'));
  });
}

function toggleCommand(name: 'enable' | 'disable'): Command {
  const command = withProjectOptions(
    new Command(name)
      .description(`${name === 'enable' ? 'Enable' : 'Disable'} a capability, or one of its features, at a scope`)
      .argument('<id>', 'Capability ID')
      .option('--feature <featureId>', 'Change one feature instead of the whole capability')
      .option('-s, --scope <scope>', 'Scope: global, tenant:<id>, user:<id> or tenant:<id>/user:<id>', 'global')
      .option('--actor <id>', 'Name recorded in the audit log (defaults to $LATTICE_ACTOR or $USER)')
      .option('--reason <text>', 'Reason recorded in the audit log')
  );
  if (name === 'enable') command.option('--disable', 'Disable instead of enable');
  return command.action(async (id: string, options: ToggleOptions) =>
    toggle(id, name === 'enable' ? !options.disable : false, options)
  );
}

export function enableCommand(): Command {
  return toggleCommand('enable');
}

export function disableCommand(): Command {
  return toggleCommand('disable');
}
