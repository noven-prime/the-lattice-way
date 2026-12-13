/**
 * JSON Output Formatter
 *
 * Formats data as JSON for CLI output.
 */

/**
 * Options for JSON formatting
 */
export interface JsonOptions {
  /** Pretty print with indentation */
  pretty?: boolean;
  /** Indentation level for pretty printing */
  indent?: number;
  /** Custom replacer function */
  replacer?: (key: string, value: unknown) => unknown;
}

/**
 * Format data as JSON
 */
export function formatJson(data: unknown, options: JsonOptions = {}): string {
  const { pretty = true, indent = 2, replacer } = options;

  const replacerFn = replacer
    ? (key: string, value: unknown) => replacer(key, value)
    : undefined;

  if (pretty) {
    return JSON.stringify(data, replacerFn, indent);
  }

  return JSON.stringify(data, replacerFn);
}

/**
 * Parse JSON with error handling
 */
export function parseJson<T = unknown>(input: string): { success: true; data: T } | { success: false; error: string } {
  try {
    const data = JSON.parse(input) as T;
    return { success: true, data };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Invalid JSON',
    };
  }
}
