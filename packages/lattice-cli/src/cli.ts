/**
 * CLI Setup
 *
 * Commander.js setup for the Lattice CLI.
 */

import { Command } from 'commander';
import { configCommands } from './commands/config/index.js';
import { capabilityCommands } from './commands/capability/index.js';
import { v030Commands } from './commands/v030/index.js';

/**
 * Create the CLI program
 */
export function createProgram(): Command {
  const program = new Command();

  program
    .name('lattice')
    .description('CLI tool for Lattice Framework configuration management')
    .version('0.1.0');

  // Add config commands
  program.addCommand(configCommands());

  // Add capability commands
  program.addCommand(capabilityCommands());

  // v0.3.0 primitives (schedules, connections, LLM adapters, subscriptions, gates)
  program.addCommand(v030Commands());

  return program;
}

// Re-exported so applications can wire a registry resolver before parsing.
export { setLatticeRegistryResolver } from './commands/v030/index.js';
