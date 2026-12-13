/**
 * Config Commands
 *
 * CLI commands for configuration management.
 */

import { Command } from 'commander';
import { extractCommand } from './extract.js';
import { importCommand } from './import.js';
import { viewCommand } from './view.js';
import { diffCommand } from './diff.js';
import { validateCommand } from './validate.js';
import { resetCommand } from './reset.js';

/**
 * Create config commands
 */
export function configCommands(): Command {
  const config = new Command('config')
    .description('Configuration management commands');

  config.addCommand(extractCommand());
  config.addCommand(importCommand());
  config.addCommand(viewCommand());
  config.addCommand(diffCommand());
  config.addCommand(validateCommand());
  config.addCommand(resetCommand());

  return config;
}
