/**
 * Capability Commands
 *
 * CLI commands for capability management.
 */

import { Command } from 'commander';
import { listCommand } from './list.js';
import { infoCommand } from './info.js';
import { enableCommand, disableCommand } from './enable.js';

/**
 * Create capability commands
 */
export function capabilityCommands(): Command {
  const capability = new Command('capability')
    .alias('cap')
    .description('Capability management commands');

  capability.addCommand(listCommand());
  capability.addCommand(infoCommand());
  capability.addCommand(enableCommand());
  capability.addCommand(disableCommand());

  return capability;
}
