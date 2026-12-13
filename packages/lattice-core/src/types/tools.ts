/**
 * AI Tool Types
 *
 * Defines the structure for AI tools that can be exposed by capabilities.
 */

/**
 * Supported parameter types for tool inputs
 */
export type ToolParameterType =
  | 'string'
  | 'number'
  | 'boolean'
  | 'object'
  | 'array';

/**
 * Definition of a tool parameter
 */
export interface ToolParameterDefinition {
  /** Parameter name */
  name: string;
  /** Parameter type */
  type: ToolParameterType;
  /** Human-readable description for AI consumption */
  description: string;
  /** Whether the parameter is required */
  required?: boolean;
  /** Default value if not provided */
  default?: unknown;
  /** JSON Schema for complex types */
  schema?: Record<string, unknown>;
}

/**
 * Definition of a tool's response
 */
export interface ToolResponseDefinition {
  /** Response type */
  type: 'string' | 'number' | 'boolean' | 'object' | 'array';
  /** Description of the response */
  description?: string;
  /** JSON Schema for the response */
  schema?: Record<string, unknown>;
}

/**
 * Tool permission configuration
 *
 * Can be:
 * - string[] - exact permissions required
 * - { mode: 'extend', add: string[] } - add to feature's base permissions
 * - { mode: 'restrict', only: string[] } - use only these from feature's permissions
 */
export type ToolPermissions =
  | string[]
  | { mode: 'extend'; add: string[] }
  | { mode: 'restrict'; only: string[] };

/**
 * Definition of an AI tool
 */
export interface ToolDefinition {
  /** Unique tool ID within the capability */
  id: string;
  /** Human-readable name */
  name: string;
  /** Description for AI consumption */
  description: string;
  /** Tool parameters */
  parameters?: ToolParameterDefinition[];
  /** Expected response structure */
  response?: ToolResponseDefinition;
  /** Handler method name (resolved via handler map) */
  handler: string;
  /** Permission requirements */
  permissions?: ToolPermissions;
}

/**
 * AI configuration at capability level
 */
export interface CapabilityAIDefinition {
  /** Whether this capability has AI tooling */
  hasTooling: boolean;
  /** Whether AI tooling is enabled by default */
  defaultEnabled?: boolean;
  /** Capability-level tools */
  tools?: ToolDefinition[];
}

/**
 * AI configuration at feature level
 */
export interface FeatureAIDefinition {
  /** Whether this feature has AI tooling */
  hasTooling: boolean;
  /** Whether AI tooling is enabled by default */
  defaultEnabled?: boolean;
  /** Feature-specific tools */
  tools?: ToolDefinition[];
}

/**
 * A resolved tool ready for execution
 */
export interface ResolvedTool {
  /** Capability that owns this tool */
  capability: string;
  /** Feature that owns this tool (null for capability-level tools) */
  feature: string | null;
  /** The tool definition */
  tool: ToolDefinition;
  /** The bound handler function */
  handler: ToolHandler;
}

/**
 * Tool handler function signature
 */
export type ToolHandler<TParams = unknown, TResult = unknown> = (
  params: TParams,
  context: ToolExecutionContext
) => Promise<TResult>;

/**
 * Context provided to tool handlers
 */
export interface ToolExecutionContext {
  /** Current scope */
  scopeType: string;
  scopeId: string;
  /** User executing the tool (optional for system operations) */
  userId?: string;
  /** User's permissions */
  permissions: string[];
}
