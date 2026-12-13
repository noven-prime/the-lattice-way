/**
 * Mount Module Types
 *
 * Types for Surface/Experience resolution and capability mounting.
 */

import type { AccessRequirement } from '../access/types.js';
import type { ActionDefinition } from '../actions/types.js';
import type { FeatureRequirements } from '../types/definition.js';

/**
 * Surface definition
 *
 * A surface is a deployment context (web, api, mobile, cli, etc.)
 */
export interface SurfaceDefinition {
  /**
   * Unique surface identifier
   */
  id: string;

  /**
   * Human-readable name
   */
  name: string;

  /**
   * Description of this surface
   */
  description?: string;

  /**
   * Surface-specific configuration
   */
  config?: Record<string, unknown>;
}

/**
 * Experience definition
 *
 * An experience is a user context (admin, operator, customer, etc.)
 */
export interface ExperienceDefinition {
  /**
   * Unique experience identifier
   */
  id: string;

  /**
   * Human-readable name
   */
  name: string;

  /**
   * Description of this experience
   */
  description?: string;

  /**
   * Scopes typically associated with this experience
   */
  defaultScopes?: string[];

  /**
   * Primary scope level for this experience (e.g. 'user', 'tenant', 'root')
   */
  defaultScope?: string;

  /**
   * Default permissions granted to users in this experience
   */
  defaultPermissions?: string[];

  /**
   * Experience-specific configuration
   */
  config?: Record<string, unknown>;
}

/**
 * Mount point - intersection of surface and experience
 */
export interface MountPoint {
  /**
   * Surface ID
   */
  surfaceId: string;

  /**
   * Experience ID
   */
  experienceId: string;
}

/**
 * Capability mount configuration
 *
 * Defines how a capability is mounted at a surface/experience intersection
 */
export interface CapabilityMountConfig {
  /**
   * Capability ID
   */
  capabilityId: string;

  /**
   * Surfaces where this capability can be mounted
   */
  surfaces: {
    /**
     * Allowed surface IDs (or '*' for all)
     */
    allowed: string[] | '*';

    /**
     * Explicitly excluded surface IDs
     */
    excluded?: string[];
  };

  /**
   * Experiences where this capability can be mounted
   */
  experiences: {
    /**
     * Allowed experience IDs (or '*' for all)
     */
    allowed: string[] | '*';

    /**
     * Explicitly excluded experience IDs
     */
    excluded?: string[];
  };

  /**
   * Access requirements for this capability
   */
  access?: AccessRequirement;

  /**
   * Whether this capability is enabled
   */
  enabled?: boolean;

  /**
   * Priority for capability ordering (higher = earlier)
   */
  priority?: number;
}

/**
 * Mounted capability at a specific mount point
 */
export interface MountedCapability {
  /**
   * Capability ID
   */
  capabilityId: string;

  /**
   * The mount point
   */
  mountPoint: MountPoint;

  /**
   * Actions available at this mount point
   */
  actions: ActionDefinition<unknown, unknown>[];

  /**
   * Features available at this mount point
   */
  features: string[];

  /**
   * Whether AI is enabled at this mount point
   */
  aiEnabled: boolean;

  /**
   * Priority for ordering
   */
  priority: number;
}

/**
 * Mount resolution context
 */
export interface MountResolutionContext {
  /**
   * Target surface ID
   */
  surfaceId: string;

  /**
   * Target experience ID
   */
  experienceId: string;

  /**
   * User scope for access filtering
   */
  userScope: string;

  /**
   * User attributes for ABAC
   */
  userAttributes?: Record<string, unknown>;
}

/**
 * Mount resolution result
 */
export interface MountResolutionResult {
  /**
   * The mount point
   */
  mountPoint: MountPoint;

  /**
   * Capabilities mounted at this point
   */
  capabilities: MountedCapability[];

  /**
   * Total action count
   */
  actionCount: number;

  /**
   * AI-enabled action count
   */
  aiActionCount: number;
}

// ─────────────────────────────────────────────────────────────
// Capability Documentation Types
// ─────────────────────────────────────────────────────────────

/**
 * Contextual tip triggered by application-defined events.
 * Lattice stores them; the application decides when to display them.
 */
export interface ContextualTip {
  /**
   * Application-defined trigger key. Lattice does not interpret these —
   * applications decide when a trigger fires (e.g., on first use of an
   * action, when a specific state is detected, etc.).
   */
  trigger: string;

  /**
   * Tip content in Markdown.
   */
  content: string;
}

/**
 * User-facing documentation for a single action.
 */
export interface ActionDoc {
  /**
   * Plain-English explanation of what this action does, when to use it,
   * and what to expect. Longer and more user-oriented than the action's
   * description or ai.description fields.
   */
  help: string;

  /**
   * Natural language examples showing how a user might invoke or interact
   * with this action. For AI-enabled actions, these also serve as
   * few-shot examples in the assistant's context.
   */
  examples?: string[];

  /**
   * Safety or risk warnings surfaced prominently in help panels and
   * included in AI assistant context.
   */
  warnings?: string[];
}

/**
 * A single section within capability documentation.
 */
export interface DocSection {
  /**
   * Stable identifier for deep linking and analytics.
   * Must be unique within the capability's docs.sections array.
   */
  id: string;

  /**
   * Section heading displayed to users.
   */
  title: string;

  /**
   * Section body in Markdown. Applications are responsible for rendering.
   */
  content: string;

  /**
   * Optional access gating. When present, the section is only visible to
   * users who meet the requirements. When absent, the section is visible
   * to all users.
   */
  requires?: AccessRequirement;
}

/**
 * Top-level documentation for a capability.
 * Attached to the manifest via the `docs` field.
 */
export interface CapabilityDocs {
  /**
   * One-paragraph summary of what this capability does, written for end users.
   * Should answer: "What is this and why would I use it?"
   */
  summary: string;

  /**
   * Structured guide sections. Rendered in help panels, onboarding flows,
   * and included in AI assistant context. Sections can be gated by access
   * requirements.
   */
  sections?: DocSection[];

  /**
   * Per-action documentation keyed by action ID. Provides user-facing help
   * text, natural language usage examples, and warnings beyond what the
   * short ai.description offers.
   */
  actionDocs?: Record<string, ActionDoc>;

  /**
   * Contextual tips triggered by application-defined events.
   */
  tips?: ContextualTip[];

  /**
   * Cross-references to related capabilities by manifest ID.
   */
  relatedCapabilities?: string[];
}

// ─────────────────────────────────────────────────────────────
// Capability Manifest
// ─────────────────────────────────────────────────────────────

/**
 * Capability manifest for registration
 */
export interface CapabilityManifest {
  /**
   * Unique capability ID
   */
  id: string;

  /**
   * Capability version
   */
  version: string;

  /**
   * Human-readable name
   */
  name: string;

  /**
   * Description
   */
  description: string;

  /**
   * Surface restrictions
   */
  surfaces: {
    allowed: string[] | '*';
    excluded?: string[];
  };

  /**
   * Experience restrictions
   */
  experiences: {
    allowed: string[] | '*';
    excluded?: string[];
  };

  /**
   * Access requirements
   */
  access?: AccessRequirement;

  /**
   * Actions defined by this capability
   */
  actions: ActionDefinition<unknown, unknown>[];

  /**
   * Features defined by this capability
   */
  features?: FeatureManifest[];

  /**
   * Event configuration
   */
  events?: EventsConfig;

  /**
   * AI configuration
   */
  ai?: CapabilityAIConfig;

  /**
   * Priority for ordering (default: 0)
   */
  priority?: number;

  /**
   * User-facing documentation. Optional.
   * @since 0.2.1
   */
  docs?: CapabilityDocs;
}

/**
 * Feature manifest within a capability
 */
export interface FeatureManifest {
  /**
   * Feature ID (unique within capability)
   */
  id: string;

  /**
   * Human-readable name
   */
  name: string;

  /**
   * Description
   */
  description: string;

  /**
   * Feature-specific access requirements
   */
  access?: AccessRequirement;

  /**
   * Actions specific to this feature
   */
  actions?: ActionDefinition<unknown, unknown>[];

  /**
   * Whether this feature is enabled by default
   */
  enabled?: boolean;

  /**
   * AI configuration for this feature
   */
  ai?: {
    enabled?: boolean;
  };

  /**
   * Dependencies that must be satisfied for this feature to be available
   */
  requires?: FeatureRequirements;
}

/**
 * Events configuration for a capability
 */
export interface EventsConfig {
  /**
   * Events this capability emits
   */
  emits?: EventDeclaration[];

  /**
   * Events this capability subscribes to
   */
  subscribes?: EventSubscriptionDeclaration[];
}

/**
 * Event declaration
 */
export interface EventDeclaration {
  /**
   * Event name
   */
  name: string;

  /**
   * Event description
   */
  description: string;

  /**
   * Visibility of this event
   */
  visibility: 'public' | 'private' | 'controller';

  /**
   * Payload schema (JSON Schema)
   */
  schema?: Record<string, unknown>;
}

/**
 * Event subscription declaration
 */
export interface EventSubscriptionDeclaration {
  /**
   * Source capability ID (or '*' for any)
   */
  source: string;

  /**
   * Event name to subscribe to
   */
  event: string;

  /**
   * Handler name within capability
   */
  handler: string;
}

/**
 * Capability AI configuration
 */
export interface CapabilityAIConfig {
  /**
   * Whether AI is enabled for this capability
   */
  enabled?: boolean;

  /**
   * AI-specific description
   */
  description?: string;

  /**
   * Category for AI tool organization
   */
  category?: string;
}
