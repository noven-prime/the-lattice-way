/**
 * @the-lattice-way/cli
 *
 * CLI tool for Lattice Framework configuration management.
 *
 * @packageDocumentation
 */

import { createProgram } from './cli.js';

// Run the CLI
const program = createProgram();
program.parse();

// Re-export the registry resolver for programmatic callers.
export { createProgram, setLatticeRegistryResolver } from './cli.js';
