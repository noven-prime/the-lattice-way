/**
 * Setting Types
 *
 * Defines the structure for capability and feature settings with validation.
 */

/**
 * Supported setting value types
 */
export type SettingType =
  | 'string'
  | 'number'
  | 'boolean'
  | 'select'
  | 'multiselect'
  | 'json';

/**
 * Option for select/multiselect settings
 */
export interface SettingOption {
  value: string | number;
  label: string;
}

/**
 * Validation rules for settings
 */
export interface SettingValidation {
  /** Whether the setting is required */
  required?: boolean;
  /** Minimum value (for numbers) or length (for strings) */
  min?: number;
  /** Maximum value (for numbers) or length (for strings) */
  max?: number;
  /** Regex pattern for string validation */
  pattern?: string;
  /** Available options for select/multiselect types */
  options?: SettingOption[];
  /** Custom validator function name (resolved via handler map) */
  custom?: string;
}

/**
 * Configuration for setting scope behavior
 */
export interface SettingScopeConfig {
  /** Whether child scopes can override this setting */
  allowOverride?: boolean;
  /** Minimum scope level required to set this setting */
  minScope?: string;
}

/**
 * Definition of a capability or feature setting
 */
export interface SettingDefinition {
  /** Unique key for the setting */
  key: string;
  /** Data type of the setting value */
  type: SettingType;
  /** Human-readable name */
  displayName: string;
  /** Optional description */
  description?: string;
  /** Default value */
  default: unknown;
  /** Validation rules */
  validation?: SettingValidation;
  /** Scope configuration */
  scope?: SettingScopeConfig;
}

/**
 * A resolved setting value with metadata
 */
export interface ResolvedSetting<T = unknown> {
  /** The setting value */
  value: T;
  /** The scope where this value was set */
  sourceScope: string;
  /** Whether the setting is locked at this scope */
  isLocked: boolean;
  /** The default value from the definition */
  defaultValue: T;
}

/**
 * Stored setting value with metadata (used by SettingsHandler)
 */
export interface StoredSetting {
  /** The setting value */
  value: unknown;
  /** The scope where this setting is stored */
  scope: { type: string; id: string };
  /** Whether the setting is locked at this scope */
  isLocked: boolean;
}

/**
 * Handler interface for settings persistence
 *
 * Implementations provide storage backends for settings (e.g., Prisma, Redis, etc.)
 */
export interface SettingsHandler {
  /** Handler identifier */
  id: string;

  /**
   * Store a setting value
   */
  setSetting(key: string, value: StoredSetting): Promise<void>;

  /**
   * Retrieve a setting value for a specific scope
   */
  getSetting(
    key: string,
    scope: { type: string; id: string }
  ): Promise<StoredSetting | null>;

  /**
   * Delete a setting value at a specific scope
   */
  deleteSetting(key: string, scope: { type: string; id: string }): Promise<boolean>;

  /**
   * Get all settings for a scope (used for loading settings on init)
   */
  getSettingsForScope(
    scope: { type: string; id: string }
  ): Promise<Map<string, StoredSetting>>;

  /**
   * Get all settings matching a prefix (e.g., all settings for a capability)
   */
  getSettingsByPrefix(
    prefix: string,
    scope: { type: string; id: string }
  ): Promise<Map<string, StoredSetting>>;
}
