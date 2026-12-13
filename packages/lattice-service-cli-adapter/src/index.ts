/**
 * @the-lattice-way/service-cli-adapter
 *
 * CLI adapter for the Lattice service layer.
 * Provides CLI commands for managing configuration, capabilities, and more.
 */

// CLI
export {
  createLatticeCli,
  parseArgs,
  type CreateCliConfig,
  type CliCommand,
  type CommandOptions,
  type CommandResult,
  type LatticeCli,
  type OutputFormat,
} from './cli.js';

// Output formatters
export {
  formatTable,
  formatKeyValue,
  type TableColumn,
  type TableOptions,
} from './output/table.js';

export {
  formatJson,
  parseJson,
  type JsonOptions,
} from './output/json.js';
