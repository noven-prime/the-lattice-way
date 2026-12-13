/**
 * Capability Definition Types
 *
 * Core types for defining capabilities, features, and their metadata.
 */

import type { SettingDefinition } from './settings.js';
import type { EventDefinitions } from './events.js';
import type { CapabilityAIDefinition, FeatureAIDefinition } from './tools.js';
import type { CapabilityDataSchema } from './data.js';
import type { ScheduleDefinition } from '../schedules/types.js';

/**
 * Dependency configuration for a capability
 */
export interface DependencyDefinition {
  /** Required capabilities - must be present and enabled */
  required?: string[];
  /** Optional capabilities - enhanced functionality if present */
  optional?: string[];
}

/**
 * Requirements that must be satisfied for a feature to be available.
 * If any requirement is unmet, the feature is marked unavailable automatically.
 */
export interface FeatureRequirements {
  /** Capability IDs that must be registered and healthy */
  capabilities?: string[];
  /** Peer features that must be available. Format: "capabilityId:featureId" */
  features?: string[];
}

/**
 * Result of checking feature availability.
 * Replaces the previous boolean return from isFeatureAvailable().
 */
export interface FeatureAvailability {
  /** Whether the feature is available */
  available: boolean;
  /** Why the feature is unavailable (undefined when available) */
  reason?:
    | 'not-found'
    | 'disabled'
    | 'permission-denied'
    | 'requires-capability'
    | 'requires-feature';
  /** The capability ID or "capId:featureId" ref that is absent */
  missing?: string;
}

/**
 * Definition of a feature within a capability
 */
export interface FeatureDefinition {
  /** Unique feature ID within the capability */
  id: string;
  /** Programmatic name (camelCase) */
  name: string;
  /** Human-readable name */
  displayName: string;
  /** Optional description */
  description?: string;
  /** Whether the feature is enabled by default */
  defaultEnabled?: boolean;
  /** Permissions required to access this feature */
  permissions: string[];
  /** Feature-specific settings */
  settings?: SettingDefinition[];
  /** AI tooling for this feature */
  ai?: FeatureAIDefinition;
  /** Dependencies that must be satisfied for this feature to be available */
  requires?: FeatureRequirements;
}

/**
 * Complete definition of a capability
 *
 * This is the main type that capability authors implement.
 * Definitions are pure data and fully serializable.
 */
export interface LatticeCapabilityDefinition {
  // ─────────────────────────────────────────────────────────────
  // Identity
  // ─────────────────────────────────────────────────────────────

  /** Unique capability ID (kebab-case recommended) */
  id: string;

  /** Programmatic name (camelCase) */
  name: string;

  /** Human-readable display name */
  displayName: string;

  /** Capability description */
  description: string;

  /** Semantic version */
  version: string;

  // ─────────────────────────────────────────────────────────────
  // Categorization
  // ─────────────────────────────────────────────────────────────

  /** Category for grouping (e.g., 'system', 'integrations', 'analytics') */
  category?: string;

  /** Icon identifier */
  icon?: string;

  /** Searchable tags */
  tags?: string[];

  // ─────────────────────────────────────────────────────────────
  // Flags
  // ─────────────────────────────────────────────────────────────

  /** Whether this is a core/system capability */
  isCore?: boolean;

  /** Whether the capability is enabled by default */
  defaultEnabled?: boolean;

  // ─────────────────────────────────────────────────────────────
  // Dependencies
  // ─────────────────────────────────────────────────────────────

  /** Other capabilities this one depends on */
  dependencies?: DependencyDefinition;

  // ─────────────────────────────────────────────────────────────
  // Settings
  // ─────────────────────────────────────────────────────────────

  /** Capability-level settings */
  settings?: SettingDefinition[];

  // ─────────────────────────────────────────────────────────────
  // Features
  // ─────────────────────────────────────────────────────────────

  /** Features provided by this capability */
  features: FeatureDefinition[];

  // ─────────────────────────────────────────────────────────────
  // Events
  // ─────────────────────────────────────────────────────────────

  /** Events this capability emits and handles */
  events?: EventDefinitions;

  // ─────────────────────────────────────────────────────────────
  // AI Tooling
  // ─────────────────────────────────────────────────────────────

  /** AI tooling configuration */
  ai?: CapabilityAIDefinition;

  // ─────────────────────────────────────────────────────────────
  // Data
  // ─────────────────────────────────────────────────────────────

  /** Data schema for this capability */
  data?: CapabilityDataSchema;

  // ─────────────────────────────────────────────────────────────
  // Schedules (v0.3.0)
  // ─────────────────────────────────────────────────────────────

  /**
   * Scheduled handlers declared on this capability. The ScheduleRunner walks
   * every capability on `initialize()` and wires these up.
   */
  schedules?: ScheduleDefinition[];
}

/**
 * Type helper to extract feature IDs from a definition
 */
export type FeatureId<T extends LatticeCapabilityDefinition> =
  T['features'][number]['id'];

/**
 * Type helper to extract setting keys from a definition
 */
export type SettingKey<T extends LatticeCapabilityDefinition> = NonNullable<
  T['settings']
>[number]['key'];

/**
 * Type helper to extract tool IDs from a definition
 */
export type ToolId<T extends LatticeCapabilityDefinition> =
  | NonNullable<T['ai']>['tools'] extends Array<infer Tool>
    ? Tool extends { id: string }
      ? Tool['id']
      : never
    : never;
