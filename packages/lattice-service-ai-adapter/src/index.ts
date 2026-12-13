/**
 * @the-lattice-way/service-ai-adapter
 *
 * AI adapter for the Lattice service layer.
 * Provides AI tool definitions and execution for LLM integrations.
 */

// Tools
export {
  createLatticeTools,
  createCategoryTools,
  type AIToolDefinition,
  type ToolExecutionResult,
  type CreateToolsConfig,
  type LatticeTools,
} from './tools.js';
