# Lattice Framework: Complete Architecture Specification v3

> **v0.3.0+ note (current release: v0.1.0):** this target-framework document describes the aspirational architecture. The shipped framework now matches it more closely — v0.3.0 added Locks, LLM router, Gates, Connections, Schedules, Subscriptions, Agent Dispatcher, and Test Registry as first-class primitives. See [lattice-spec.md](./lattice-spec.md#v030-additions-read-first) and [lattice-migrate-0_2-to-0_3.md](./lattice-migrate-0_2-to-0_3.md) for the implementation details.

Lattice is a capability framework library providing primitives for building applications with portable, reusable capabilities mounted at surface/experience intersections. The framework emphasizes isolation, event-driven communication, flexible configuration with persistence, and AI-ready action patterns.

**Core Principles:**
- Library provides primitives; applications define topology
- Capabilities are isolated; communication via events only
- Configuration: file defaults → persisted admin config → runtime evaluation
- No hard dependencies between capabilities; graceful degradation required
- **Viewer/Action separation**: UI and AI tools share the same action definitions

---

## Table of Contents

1. [Architecture Overview](#architecture-overview)
2. [Configuration Hierarchy](#configuration-hierarchy)
3. [Scope & Attribute-Based Access Control](#scope--attribute-based-access-control)
4. [Surfaces & Experiences](#surfaces--experiences)
5. [Capabilities](#capabilities)
6. [Capability Sets](#capability-sets)
7. [Viewer/Action Pattern](#vieweraction-pattern)
8. [AI Tools & MCP Integration](#ai-tools--mcp-integration)
9. [Event System](#event-system)
10. [Persistence Layer](#persistence-layer)
11. [React Integration](#react-integration)
12. [TypeScript Patterns](#typescript-patterns)
13. [Implementation Roadmap](#implementation-roadmap)

---

## Architecture Overview

```
┌─────────────────────────────────────────────────────────────────────────┐
│  @lattice/core                                                          │
│  ├── Scope engine (hierarchy + ABAC conditions)                         │
│  ├── Mount resolution pipeline                                          │
│  ├── Settings cascade engine                                            │
│  ├── Event bus (inter-capability communication)                         │
│  ├── Action registry (viewer/action pattern)                            │
│  ├── AI tool generator (actions → MCP tools)                            │
│  ├── Feature flag integration                                           │
│  ├── Persistence middleware interface                                   │
│  └── React integration (providers, hooks, boundaries)                   │
├─────────────────────────────────────────────────────────────────────────┤
│  @lattice/mcp-server           (MCP server exposing capability actions) │
│  @lattice/persistence-azure-storage    (out-of-box middleware)          │
│  @lattice/persistence-azure-sql        (out-of-box middleware, Prisma)  │
├─────────────────────────────────────────────────────────────────────────┤
│  @myorg/capability-sets                (portable capability sets)       │
│  @myorg/capabilities                   (standalone capabilities)        │
├─────────────────────────────────────────────────────────────────────────┤
│  my-app                                                                 │
│  ├── lattice.config.ts                 (file defaults)                  │
│  ├── src/surfaces/                     (surface implementations)        │
│  ├── src/experiences/                  (experience implementations)     │
│  └── src/shared/capabilities/          (app-specific capabilities)      │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## Configuration Hierarchy

Configuration flows through three layers, with each layer able to override the previous:

```
┌─────────────────────────────────────────────────────────────────┐
│  Layer 1: Config File Defaults (lattice.config.ts)              │
│  ├── Checked into source control                                │
│  ├── Deployed with application                                  │
│  ├── Defines: scopes, surfaces, experiences, capability         │
│  │   bindings, feature flag defaults, AI tool defaults          │
│  └── Blue/green: Can define multiple config variants            │
└─────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│  Layer 2: Persisted Configuration (Admin UI → Storage)          │
│  ├── Modified at runtime by admins via UI                       │
│  ├── Overrides file defaults where specified                    │
│  ├── Scoped: global, per-tenant, per-user                       │
│  ├── Supports: enable/disable, scope overrides, settings,       │
│  │   blue/green selection, A/B test assignments,                │
│  │   AI tool enable/disable (capability + feature level)        │
│  └── Storage: Azure Storage, Azure SQL (Prisma), custom         │
└─────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│  Layer 3: Runtime Evaluation                                    │
│  ├── Scope hierarchy evaluation                                 │
│  ├── Attribute condition checking (ABAC)                        │
│  ├── Feature flag evaluation                                    │
│  ├── AI tool availability evaluation                            │
│  └── Final mount resolution                                     │
└─────────────────────────────────────────────────────────────────┘
```

### lattice.config.ts (File Defaults)

```typescript
import { defineLatticeConfig } from '@lattice/core';

export default defineLatticeConfig({
  /**
   * Application Identity
   */
  app: {
    id: 'my-application',
    version: '1.0.0',
  },

  /**
   * Persistence Configuration
   */
  persistence: {
    provider: '@lattice/persistence-azure-sql',
    config: {
      connectionString: process.env.DATABASE_URL,
    },
    cache: {
      provider: '@lattice/persistence-azure-storage',
      config: {
        connectionString: process.env.AZURE_STORAGE_CONNECTION,
        container: 'lattice-config-cache',
      },
      ttl: 300,
    },
  },

  /**
   * AI Integration Configuration
   */
  ai: {
    // Global AI enable/disable
    enabled: true,
    
    // MCP server configuration
    mcp: {
      enabled: true,
      serverName: 'my-app-capabilities',
      version: '1.0.0',
    },
    
    // Default AI tool access requirements
    defaultAccess: {
      scopes: ['user'],
      conditions: [],
    },
  },

  /**
   * Blue/Green Configuration Variants
   */
  variants: {
    default: 'blue',
    definitions: {
      blue: {
        description: 'Current stable configuration',
      },
      green: {
        description: 'Next release configuration',
        capabilities: {
          '@myorg/new-checkout': { enabled: true },
        },
      },
    },
  },

  /**
   * Scope Hierarchy & Relationships
   */
  scopes: {
    hierarchy: [
      'system-admin',
      'account-admin', 
      'tenant-admin',
      'user',
      'guest',
    ],
    
    relationships: {
      'system-admin': ['account-admin'],
      'account-admin': ['tenant-admin'],
      'tenant-admin': ['user'],
      'user': ['guest'],
    },
    
    custom: [
      { scope: 'billing-admin', inherits: ['user'], grantedBy: ['account-admin'] },
      { scope: 'readonly-auditor', inherits: ['guest'], grantedBy: ['system-admin'] },
    ],
  },

  /**
   * Surfaces (High-Level Config)
   */
  surfaces: {
    cart: {
      id: 'cart',
      label: 'Shopping Cart',
      implementation: './src/surfaces/CartSurface',
      
      access: {
        scopes: ['user', 'tenant-admin', 'account-admin', 'system-admin'],
        conditions: [
          { attribute: 'tenant.status', operator: 'equals', value: 'active' },
        ],
      },
      
      settings: {
        layout: 'sidebar',
        maxWidth: 1200,
      },
    },
    
    admin: {
      id: 'admin',
      label: 'Administration',
      implementation: './src/surfaces/AdminSurface',
      
      access: {
        scopes: ['system-admin'],
        conditions: [
          { attribute: 'user.mfaEnabled', operator: 'equals', value: true },
        ],
      },
      
      settings: {
        layout: 'dashboard',
        theme: 'admin',
      },
    },
  },

  /**
   * Experiences (High-Level Config)
   */
  experiences: {
    checkout: {
      id: 'checkout',
      label: 'Checkout Flow',
      implementation: './src/experiences/CheckoutExperience',
      applicableSurfaces: ['cart'],
      
      access: {
        scopes: ['user', 'tenant-admin', 'account-admin', 'system-admin'],
        conditions: [
          { attribute: 'tenant.plan', operator: 'in', value: ['starter', 'business', 'enterprise'] },
        ],
      },
      
      settings: {
        steps: ['shipping', 'payment', 'review'],
      },
    },
  },

  /**
   * Capability Bindings (Defaults + Overrides)
   */
  capabilities: {
    // Capability set with AI configuration
    '@myorg/order-management': {
      controller: {
        instantiation: 'singleton',
      },
      
      // AI tools at capability set level
      ai: {
        enabled: true,  // Master switch for all AI tools in this set
        access: {
          scopes: ['tenant-admin', 'account-admin', 'system-admin'],
          conditions: [
            { attribute: 'tenant.plan', operator: 'in', value: ['business', 'enterprise'] },
          ],
        },
      },
    },
    
    // Individual capability within set
    '@myorg/order-management/order-history': {
      surfaces: ['account'],
      experiences: ['*'],
      access: {
        scopes: ['user', 'tenant-admin', 'account-admin', 'system-admin'],
      },
      
      // AI tools at capability level
      ai: {
        enabled: true,  // Enable AI for this capability (inherits from set if not specified)
      },
      
      features: {
        'export-history': {
          enabled: true,
          access: {
            scopes: ['tenant-admin', 'account-admin', 'system-admin'],
          },
          // AI tools at feature level
          ai: {
            enabled: true,  // This feature's actions available as AI tools
          },
        },
        'bulk-actions': {
          enabled: true,
          access: {
            scopes: ['tenant-admin', 'account-admin', 'system-admin'],
          },
          ai: {
            enabled: false,  // Disable AI for this feature (too dangerous for autonomous use)
          },
        },
      },
    },
  },

  /**
   * Feature Flags
   */
  featureFlags: {
    provider: 'launchdarkly',
    config: {
      sdkKey: process.env.LD_SDK_KEY,
    },
    defaults: {
      'ai-tools-enabled': true,
      'new-checkout-flow': false,
    },
  },
});
```

---

## Scope & Attribute-Based Access Control

Lattice combines hierarchical scope evaluation with attribute-based conditions:

### Access Engine with ABAC

```typescript
// @lattice/core/src/access/AccessEngine.ts

export interface AttributeCondition {
  attribute: string;  // Dot notation: 'tenant.plan', 'user.mfaEnabled'
  operator: 'equals' | 'not_equals' | 'in' | 'not_in' | 'contains' | 'gt' | 'lt' | 'gte' | 'lte' | 'matches';
  value: unknown;
}

export interface AccessRequirement {
  scopes: string[];
  conditions?: AttributeCondition[];
}

export interface AccessContext {
  userScope: string;
  attributes: {
    user: Record<string, unknown>;
    tenant: Record<string, unknown>;
    session: Record<string, unknown>;
    custom: Record<string, unknown>;
  };
}

export class AccessEngine {
  private scopeEngine: ScopeEngine;
  
  constructor(scopeConfig: ScopeHierarchy) {
    this.scopeEngine = new ScopeEngine(scopeConfig);
  }
  
  checkAccess(context: AccessContext, requirement: AccessRequirement): AccessResult {
    // Step 1: Scope hierarchy check
    const scopeResult = this.evaluateScopeAccess(context.userScope, requirement.scopes);
    if (!scopeResult.allowed) {
      return {
        allowed: false,
        reason: 'scope_denied',
        details: scopeResult.details,
      };
    }
    
    // Step 2: Attribute conditions check (if any)
    if (requirement.conditions && requirement.conditions.length > 0) {
      const conditionResult = this.evaluateConditions(context.attributes, requirement.conditions);
      if (!conditionResult.allowed) {
        return {
          allowed: false,
          reason: 'condition_denied',
          details: conditionResult.details,
        };
      }
    }
    
    return {
      allowed: true,
      reason: 'access_granted',
      grantedVia: scopeResult.grantedVia,
    };
  }
  
  private evaluateScopeAccess(
    userScope: string, 
    allowedScopes: string[]
  ): { allowed: boolean; grantedVia?: string; details?: string } {
    for (const allowed of allowedScopes) {
      if (this.scopeEngine.hasScope(userScope, allowed)) {
        return { 
          allowed: true, 
          grantedVia: userScope === allowed ? 'direct' : 'inherited',
        };
      }
    }
    return { 
      allowed: false, 
      details: `Scope '${userScope}' does not satisfy any of: ${allowedScopes.join(', ')}`,
    };
  }
  
  private evaluateConditions(
    attributes: AccessContext['attributes'],
    conditions: AttributeCondition[]
  ): { allowed: boolean; details?: string } {
    for (const condition of conditions) {
      const actualValue = this.resolveAttribute(attributes, condition.attribute);
      const satisfied = this.evaluateCondition(actualValue, condition.operator, condition.value);
      
      if (!satisfied) {
        return {
          allowed: false,
          details: `Condition failed: ${condition.attribute} ${condition.operator} ${JSON.stringify(condition.value)}`,
        };
      }
    }
    return { allowed: true };
  }
  
  private resolveAttribute(attributes: AccessContext['attributes'], path: string): unknown {
    const [category, ...rest] = path.split('.');
    const source = attributes[category as keyof typeof attributes] ?? attributes.custom;
    return rest.reduce((obj: any, key) => obj?.[key], source);
  }
  
  private evaluateCondition(actual: unknown, operator: string, expected: unknown): boolean {
    switch (operator) {
      case 'equals': return actual === expected;
      case 'not_equals': return actual !== expected;
      case 'in': return Array.isArray(expected) && expected.includes(actual);
      case 'not_in': return Array.isArray(expected) && !expected.includes(actual);
      case 'contains': return typeof actual === 'string' && actual.includes(String(expected));
      case 'gt': return Number(actual) > Number(expected);
      case 'lt': return Number(actual) < Number(expected);
      case 'gte': return Number(actual) >= Number(expected);
      case 'lte': return Number(actual) <= Number(expected);
      case 'matches': return new RegExp(String(expected)).test(String(actual));
      default: return false;
    }
  }
}

export interface AccessResult {
  allowed: boolean;
  reason: 'access_granted' | 'scope_denied' | 'condition_denied';
  grantedVia?: 'direct' | 'inherited';
  details?: string;
}
```

---

## Surfaces & Experiences

Surfaces and experiences are defined at a high level in config, with implementations in code:

### Surface Implementation

```typescript
// src/surfaces/CartSurface.tsx

import { defineSurface, CapabilityRenderer } from '@lattice/core';

export default defineSurface({
  id: 'cart',
  
  Layout: ({ children, settings }) => {
    return (
      <div className={`surface-cart layout-${settings.layout}`} style={{ maxWidth: settings.maxWidth }}>
        <SurfaceHeader title="Shopping Cart" />
        <main className="surface-content">
          {children}
        </main>
        <SurfaceFooter />
      </div>
    );
  },
  
  providers: [
    CartContextProvider,
    PricingProvider,
  ],
  
  events: {
    onEnter: (context) => {
      analytics.trackSurfaceView('cart', context);
    },
    onLeave: (context) => {
      analytics.trackSurfaceExit('cart', context);
    },
  },
});
```

### Experience Implementation

```typescript
// src/experiences/CheckoutExperience.tsx

import { defineExperience, useExperienceSettings } from '@lattice/core';

export default defineExperience({
  id: 'checkout',
  
  Component: ({ children }) => {
    const settings = useExperienceSettings();
    const [currentStep, setCurrentStep] = useState(0);
    
    return (
      <CheckoutContext.Provider value={{ currentStep, setCurrentStep, steps: settings.steps }}>
        <CheckoutProgress steps={settings.steps} current={currentStep} />
        <div className="checkout-content">
          {children}
          <CapabilityRenderer />
        </div>
        <CheckoutNavigation 
          onNext={() => setCurrentStep(s => Math.min(s + 1, settings.steps.length - 1))}
          onBack={() => setCurrentStep(s => Math.max(s - 1, 0))}
        />
      </CheckoutContext.Provider>
    );
  },
  
  providers: [
    CheckoutFormProvider,
    PaymentProvider,
  ],
});
```

---

## Viewer/Action Pattern

Capabilities and features are implemented with a clear separation between **viewers** (UI components) and **actions** (operations). This pattern enables the same action definitions to power both human interaction and AI tool invocation.

### Core Concepts

```
┌─────────────────────────────────────────────────────────────────────────┐
│  Capability / Feature                                                   │
│                                                                         │
│  ┌─────────────────────────────────────────────────────────────────┐   │
│  │  State (managed by controller)                                   │   │
│  │  - Single source of truth                                        │   │
│  │  - Observable (React, AI tools subscribe)                        │   │
│  └─────────────────────────────────────────────────────────────────┘   │
│                              │                                          │
│         ┌────────────────────┴────────────────────┐                     │
│         ▼                                         ▼                     │
│  ┌─────────────────────┐               ┌─────────────────────┐         │
│  │  Actions            │               │  Viewers            │         │
│  │  (operations)       │               │  (UI components)    │         │
│  │                     │               │                     │         │
│  │  • play()           │◀─────────────▶│  • PlayButton       │         │
│  │  • pause()          │   invokes     │  • PauseButton      │         │
│  │  • stop()           │               │  • StopButton       │         │
│  │  • seek(position)   │               │  • SeekBar          │         │
│  │  • setVolume(level) │               │  • VolumeSlider     │         │
│  └─────────────────────┘               └─────────────────────┘         │
│         │                                                               │
│         │  Automatic transformation                                     │
│         ▼                                                               │
│  ┌─────────────────────┐                                               │
│  │  AI Tools           │                                               │
│  │  (MCP / App AI)     │                                               │
│  │                     │                                               │
│  │  • media_play       │                                               │
│  │  • media_pause      │                                               │
│  │  • media_stop       │                                               │
│  │  • media_seek       │                                               │
│  │  • media_set_volume │                                               │
│  └─────────────────────┘                                               │
└─────────────────────────────────────────────────────────────────────────┘
```

### Action Definition

```typescript
// @lattice/core/src/actions/types.ts

export interface ActionDefinition<TParams = void, TResult = void> {
  /**
   * Unique identifier for this action
   */
  id: string;
  
  /**
   * Human-readable name
   */
  name: string;
  
  /**
   * Description for humans and AI
   */
  description: string;
  
  /**
   * Parameter schema (JSON Schema compatible)
   */
  params?: ActionParamsSchema<TParams>;
  
  /**
   * Result schema
   */
  result?: ActionResultSchema<TResult>;
  
  /**
   * Access requirements for this action
   */
  access?: AccessRequirement;
  
  /**
   * AI tool configuration
   */
  ai?: {
    /**
     * Whether this action is available as an AI tool
     * Defaults to true; can be disabled at config level
     */
    enabled?: boolean;
    
    /**
     * AI-specific description (more detailed for LLM understanding)
     */
    description?: string;
    
    /**
     * Examples for few-shot prompting
     */
    examples?: Array<{
      params: TParams;
      result: TResult;
      description: string;
    }>;
    
    /**
     * Hints for the AI about when to use this action
     */
    hints?: string[];
    
    /**
     * Whether this action requires confirmation before execution
     */
    requiresConfirmation?: boolean;
    
    /**
     * Whether this action is read-only (safe for autonomous use)
     */
    readOnly?: boolean;
  };
  
  /**
   * The action implementation
   */
  execute: (params: TParams, context: ActionContext) => Promise<TResult>;
}

export interface ActionParamsSchema<T> {
  type: 'object';
  properties: Record<keyof T, JSONSchemaProperty>;
  required?: (keyof T)[];
  description?: string;
}

export interface ActionContext {
  /**
   * Current user context
   */
  user: {
    id: string;
    scope: string;
    attributes: Record<string, unknown>;
  };
  
  /**
   * Controller state (read-only snapshot)
   */
  state: unknown;
  
  /**
   * Whether this is being invoked by AI
   */
  isAiInvocation: boolean;
  
  /**
   * Whether this is being invoked by an autonomous agent (v0.2.0)
   */
  isAgentInvocation?: boolean;
  
  /**
   * Current surface identifier (v0.2.0)
   */
  surface?: string;
  
  /**
   * Current experience identifier (v0.2.0)
   */
  experience?: string;
  
  /**
   * Emit events
   */
  emit: (event: string, payload: unknown) => void;
  
  /**
   * Access other actions
   */
  getAction: <T extends ActionDefinition>(id: string) => T['execute'];
}
```

### Defining Actions in a Capability

```typescript
// @myorg/media-player/src/actions/index.ts

import { defineActions } from '@lattice/core';

export const mediaPlayerActions = defineActions({
  /**
   * Play action
   */
  play: {
    id: 'play',
    name: 'Play',
    description: 'Start or resume media playback',
    
    ai: {
      enabled: true,
      description: 'Starts playing the current media. Use this when the user wants to watch or listen to content.',
      hints: ['Use when user says "play", "start", "watch", "listen"'],
      readOnly: false,
      requiresConfirmation: false,
    },
    
    execute: async (_, context) => {
      const player = context.state as MediaPlayerState;
      if (!player.currentMedia) {
        throw new ActionError('NO_MEDIA', 'No media loaded');
      }
      
      await player.mediaElement.play();
      context.emit('playback-started', { mediaId: player.currentMedia.id });
      
      return { status: 'playing', mediaId: player.currentMedia.id };
    },
  },
  
  /**
   * Pause action
   */
  pause: {
    id: 'pause',
    name: 'Pause',
    description: 'Pause media playback',
    
    ai: {
      enabled: true,
      description: 'Pauses the currently playing media. The playback position is preserved.',
      hints: ['Use when user says "pause", "stop for now", "hold"'],
      readOnly: false,
    },
    
    execute: async (_, context) => {
      const player = context.state as MediaPlayerState;
      player.mediaElement.pause();
      context.emit('playback-paused', { 
        mediaId: player.currentMedia?.id,
        position: player.mediaElement.currentTime,
      });
      
      return { status: 'paused', position: player.mediaElement.currentTime };
    },
  },
  
  /**
   * Seek action
   */
  seek: {
    id: 'seek',
    name: 'Seek',
    description: 'Jump to a specific position in the media',
    
    params: {
      type: 'object',
      properties: {
        position: {
          type: 'number',
          description: 'Position in seconds to seek to',
          minimum: 0,
        },
      },
      required: ['position'],
    },
    
    result: {
      type: 'object',
      properties: {
        position: { type: 'number', description: 'New playback position in seconds' },
        duration: { type: 'number', description: 'Total duration in seconds' },
      },
    },
    
    ai: {
      enabled: true,
      description: 'Jumps to a specific timestamp in the media. Position is in seconds.',
      examples: [
        { params: { position: 0 }, result: { position: 0, duration: 3600 }, description: 'Go to beginning' },
        { params: { position: 300 }, result: { position: 300, duration: 3600 }, description: 'Skip to 5 minutes' },
      ],
      hints: [
        'Use when user mentions a specific time like "go to 5 minutes"',
        'Convert timestamps like "5:30" to seconds (330)',
      ],
    },
    
    execute: async (params, context) => {
      const player = context.state as MediaPlayerState;
      const { position } = params;
      
      if (position > player.mediaElement.duration) {
        throw new ActionError('INVALID_POSITION', 'Position exceeds media duration');
      }
      
      player.mediaElement.currentTime = position;
      context.emit('playback-seeked', { position, mediaId: player.currentMedia?.id });
      
      return { position, duration: player.mediaElement.duration };
    },
  },
  
  /**
   * Set volume action
   */
  setVolume: {
    id: 'setVolume',
    name: 'Set Volume',
    description: 'Adjust the playback volume',
    
    params: {
      type: 'object',
      properties: {
        level: {
          type: 'number',
          description: 'Volume level from 0 (muted) to 1 (maximum)',
          minimum: 0,
          maximum: 1,
        },
      },
      required: ['level'],
    },
    
    ai: {
      enabled: true,
      description: 'Sets the playback volume. Level is a decimal from 0 (mute) to 1 (max).',
      examples: [
        { params: { level: 0.5 }, result: { level: 0.5 }, description: 'Set to 50% volume' },
        { params: { level: 0 }, result: { level: 0 }, description: 'Mute' },
      ],
      hints: [
        'Convert percentages to decimal (50% = 0.5)',
        '"louder" typically means increase by 0.1-0.2',
        '"quieter" typically means decrease by 0.1-0.2',
      ],
    },
    
    execute: async (params, context) => {
      const player = context.state as MediaPlayerState;
      player.mediaElement.volume = params.level;
      context.emit('volume-changed', { level: params.level });
      
      return { level: params.level };
    },
  },
  
  /**
   * Get current state (read-only action, always safe for AI)
   */
  getState: {
    id: 'getState',
    name: 'Get Playback State',
    description: 'Get the current state of the media player',
    
    result: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['playing', 'paused', 'stopped', 'loading'] },
        mediaId: { type: 'string' },
        position: { type: 'number' },
        duration: { type: 'number' },
        volume: { type: 'number' },
      },
    },
    
    ai: {
      enabled: true,
      description: 'Returns the current state of the media player including playback status, position, and volume.',
      readOnly: true,  // Safe for autonomous use
    },
    
    execute: async (_, context) => {
      const player = context.state as MediaPlayerState;
      return {
        status: player.status,
        mediaId: player.currentMedia?.id,
        position: player.mediaElement.currentTime,
        duration: player.mediaElement.duration,
        volume: player.mediaElement.volume,
      };
    },
  },
});
```

### Viewer Components Using Actions

```typescript
// @myorg/media-player/src/viewers/PlayButton.tsx

import { useAction, useActionState } from '@lattice/core';

export function PlayButton() {
  // Get the action executor
  const play = useAction('play');
  const pause = useAction('pause');
  
  // Subscribe to relevant state
  const status = useActionState(state => state.status);
  const isLoading = useActionState(state => state.isLoading);
  
  const handleClick = async () => {
    if (status === 'playing') {
      await pause();
    } else {
      await play();
    }
  };
  
  return (
    <button 
      onClick={handleClick} 
      disabled={isLoading}
      aria-label={status === 'playing' ? 'Pause' : 'Play'}
    >
      {status === 'playing' ? <PauseIcon /> : <PlayIcon />}
    </button>
  );
}
```

```typescript
// @myorg/media-player/src/viewers/SeekBar.tsx

import { useAction, useActionState } from '@lattice/core';

export function SeekBar() {
  const seek = useAction('seek');
  const position = useActionState(state => state.position);
  const duration = useActionState(state => state.duration);
  
  const handleSeek = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const newPosition = parseFloat(e.target.value);
    await seek({ position: newPosition });
  };
  
  return (
    <div className="seek-bar">
      <span>{formatTime(position)}</span>
      <input
        type="range"
        min={0}
        max={duration}
        value={position}
        onChange={handleSeek}
        aria-label="Seek position"
      />
      <span>{formatTime(duration)}</span>
    </div>
  );
}
```

```typescript
// @myorg/media-player/src/viewers/VolumeSlider.tsx

import { useAction, useActionState } from '@lattice/core';

export function VolumeSlider() {
  const setVolume = useAction('setVolume');
  const volume = useActionState(state => state.volume);
  
  const handleVolumeChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const level = parseFloat(e.target.value);
    await setVolume({ level });
  };
  
  return (
    <div className="volume-slider">
      <VolumeIcon level={volume} />
      <input
        type="range"
        min={0}
        max={1}
        step={0.1}
        value={volume}
        onChange={handleVolumeChange}
        aria-label="Volume"
      />
    </div>
  );
}
```

---

## AI Tools & MCP Integration

Actions are automatically transformed into AI tools that can be consumed via MCP or directly by the application's AI capabilities.

### AI Tool Generation Pipeline

```
┌─────────────────────────────────────────────────────────────────────────┐
│  Capability Set Controller                                              │
│  ├── Registers actions from all capabilities                           │
│  ├── Manages shared state                                              │
│  └── Exposes AI tool registry                                          │
└─────────────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────────────┐
│  AI Tool Generator                                                      │
│  ├── Filters actions based on ai.enabled                               │
│  ├── Applies access control (scope + ABAC)                             │
│  ├── Transforms action schemas to tool schemas                         │
│  └── Wraps execution with context injection                            │
└─────────────────────────────────────────────────────────────────────────┘
                              │
              ┌───────────────┴───────────────┐
              ▼                               ▼
┌─────────────────────────┐     ┌─────────────────────────┐
│  MCP Server             │     │  App AI Integration     │
│  (@lattice/mcp-server)  │     │  (direct consumption)   │
│                         │     │                         │
│  • tools/list           │     │  • useAiTools()         │
│  • tools/call           │     │  • aiToolRegistry       │
│  • Streaming support    │     │  • Custom AI agents     │
└─────────────────────────┘     └─────────────────────────┘
```

### AI Tool Gating Logic

```typescript
// @lattice/core/src/ai/AiToolRegistry.ts

export class AiToolRegistry {
  constructor(
    private config: LatticeConfig,
    private accessEngine: AccessEngine,
    private configResolver: ConfigResolver,
  ) {}
  
  /**
   * Get all available AI tools for a given context
   */
  async getAvailableTools(context: AccessContext): Promise<AiTool[]> {
    const tools: AiTool[] = [];
    
    // Check global AI enable
    if (!this.config.ai?.enabled) {
      return tools;
    }
    
    for (const [setId, set] of this.capabilitySets.entries()) {
      // Check set-level AI enable
      const setConfig = await this.configResolver.resolve({
        entityType: 'capability-set',
        entityId: setId,
        context,
      });
      
      if (!setConfig.value.ai?.enabled) {
        continue;
      }
      
      // Check set-level AI access
      if (setConfig.value.ai?.access) {
        const accessResult = this.accessEngine.checkAccess(context, setConfig.value.ai.access);
        if (!accessResult.allowed) {
          continue;
        }
      }
      
      for (const [capId, capability] of set.capabilities.entries()) {
        // Check capability-level AI enable
        const capConfig = await this.configResolver.resolve({
          entityType: 'capability',
          entityId: capId,
          context,
        });
        
        if (capConfig.value.ai?.enabled === false) {
          continue;
        }
        
        for (const [actionId, action] of capability.actions.entries()) {
          // Check action-level AI enable
          if (action.ai?.enabled === false) {
            continue;
          }
          
          // Check feature-level AI enable (if action belongs to a feature)
          if (action.featureId) {
            const featureConfig = await this.configResolver.resolve({
              entityType: 'feature',
              entityId: `${capId}/${action.featureId}`,
              context,
            });
            
            if (featureConfig.value.ai?.enabled === false) {
              continue;
            }
          }
          
          // Check action-level access
          if (action.access) {
            const accessResult = this.accessEngine.checkAccess(context, action.access);
            if (!accessResult.allowed) {
              continue;
            }
          }
          
          // Transform to AI tool
          tools.push(this.transformToAiTool(setId, capId, action));
        }
      }
    }
    
    return tools;
  }
  
  private transformToAiTool(setId: string, capId: string, action: ActionDefinition): AiTool {
    return {
      name: `${setId.replace(/[/@]/g, '_')}__${capId.replace(/[/@]/g, '_')}__${action.id}`,
      description: action.ai?.description ?? action.description,
      inputSchema: action.params ? this.transformSchema(action.params) : { type: 'object', properties: {} },
      
      metadata: {
        setId,
        capabilityId: capId,
        actionId: action.id,
        readOnly: action.ai?.readOnly ?? false,
        requiresConfirmation: action.ai?.requiresConfirmation ?? false,
        examples: action.ai?.examples,
        hints: action.ai?.hints,
      },
    };
  }
}
```

### MCP Server Implementation

```typescript
// @lattice/mcp-server/src/server.ts

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  ListToolsRequestSchema,
  CallToolRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { LatticeRuntime, AiToolRegistry } from '@lattice/core';

export function createLatticeMcpServer(runtime: LatticeRuntime): Server {
  const server = new Server(
    {
      name: runtime.config.ai?.mcp?.serverName ?? 'lattice-capabilities',
      version: runtime.config.ai?.mcp?.version ?? '1.0.0',
    },
    {
      capabilities: {
        tools: {},
      },
    }
  );
  
  const toolRegistry = runtime.getAiToolRegistry();
  
  /**
   * List available tools
   */
  server.setRequestHandler(ListToolsRequestSchema, async (request) => {
    // Get current user context from request metadata or session
    const context = await runtime.getAccessContext(request.meta?.sessionId);
    
    const tools = await toolRegistry.getAvailableTools(context);
    
    return {
      tools: tools.map(tool => ({
        name: tool.name,
        description: tool.description,
        inputSchema: tool.inputSchema,
      })),
    };
  });
  
  /**
   * Execute a tool
   */
  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;
    const context = await runtime.getAccessContext(request.meta?.sessionId);
    
    // Parse tool name to get set/capability/action IDs
    const [setId, capId, actionId] = name.split('__').map(s => s.replace(/_/g, '/').replace(/^\//, '@'));
    
    // Get the tool
    const tool = await toolRegistry.getTool(setId, capId, actionId);
    if (!tool) {
      return {
        content: [{ type: 'text', text: `Tool '${name}' not found` }],
        isError: true,
      };
    }
    
    // Check access again (in case permissions changed)
    const accessResult = await toolRegistry.checkToolAccess(tool, context);
    if (!accessResult.allowed) {
      return {
        content: [{ type: 'text', text: `Access denied: ${accessResult.details}` }],
        isError: true,
      };
    }
    
    // Check if confirmation is required
    if (tool.metadata.requiresConfirmation) {
      // Return a confirmation request (implementation depends on MCP client)
      return {
        content: [{ 
          type: 'text', 
          text: `This action requires confirmation. Action: ${tool.description}. Parameters: ${JSON.stringify(args)}` 
        }],
        metadata: {
          requiresConfirmation: true,
          confirmationToken: await toolRegistry.createConfirmationToken(tool, args, context),
        },
      };
    }
    
    try {
      // Execute the action
      const result = await toolRegistry.executeAction(
        setId,
        capId,
        actionId,
        args,
        {
          ...context,
          isAiInvocation: true,
        }
      );
      
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    } catch (error) {
      return {
        content: [{ type: 'text', text: `Action failed: ${error.message}` }],
        isError: true,
      };
    }
  });
  
  return server;
}

// Start server
export async function startMcpServer(configPath: string) {
  const config = await loadConfig(configPath);
  const runtime = new LatticeRuntime(config);
  await runtime.initialize();
  
  const server = createLatticeMcpServer(runtime);
  const transport = new StdioServerTransport();
  
  await server.connect(transport);
}
```

### App AI Integration (Direct Consumption)

```typescript
// @lattice/core/src/react/hooks/useAiTools.ts

/**
 * Hook to get available AI tools for the current context
 */
export function useAiTools(): {
  tools: AiTool[];
  execute: (toolName: string, params: unknown) => Promise<unknown>;
  isLoading: boolean;
} {
  const { aiToolRegistry, context } = useLattice();
  const [tools, setTools] = useState<AiTool[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  
  useEffect(() => {
    aiToolRegistry.getAvailableTools(context).then(tools => {
      setTools(tools);
      setIsLoading(false);
    });
  }, [aiToolRegistry, context]);
  
  const execute = useCallback(async (toolName: string, params: unknown) => {
    const tool = tools.find(t => t.name === toolName);
    if (!tool) {
      throw new Error(`Tool '${toolName}' not found`);
    }
    
    return aiToolRegistry.executeAction(
      tool.metadata.setId,
      tool.metadata.capabilityId,
      tool.metadata.actionId,
      params,
      { ...context, isAiInvocation: true }
    );
  }, [tools, aiToolRegistry, context]);
  
  return { tools, execute, isLoading };
}

/**
 * Hook to get AI tool schema for LLM integration
 *
 * As of v0.2.1, use buildAiSystemPrompt() for doc-enriched prompts:
 *
 *   import { buildAiSystemPrompt } from '@the-lattice-way/react';
 *   const systemPrompt = buildAiSystemPrompt(tools, runtime, userContext);
 *
 * buildAiSystemPrompt enriches tool descriptions with actionDocs (help, warnings)
 * and appends capability-level documentation (summary + access-filtered sections)
 * as a knowledge section in the prompt.
 */
export function useAiToolSchema(): {
  schema: AiToolSchema[];
  systemPrompt: string;
} {
  const { tools } = useAiTools();
  
  const schema = useMemo(() => {
    return tools.map(tool => ({
      type: 'function' as const,
      function: {
        name: tool.name,
        description: tool.description,
        parameters: tool.inputSchema,
      },
    }));
  }, [tools]);
  
  const systemPrompt = useMemo(() => {
    const toolDescriptions = tools.map(tool => {
      let desc = `- ${tool.name}: ${tool.description}`;
      if (tool.metadata.hints?.length) {
        desc += `\n  Hints: ${tool.metadata.hints.join('; ')}`;
      }
      if (tool.metadata.readOnly) {
        desc += '\n  (Read-only, safe to call anytime)';
      }
      if (tool.metadata.requiresConfirmation) {
        desc += '\n  (Requires user confirmation before execution)';
      }
      return desc;
    }).join('\n');
    
    return `You have access to the following tools:\n\n${toolDescriptions}`;
  }, [tools]);
  
  return { schema, systemPrompt };
}
```

### Example: AI-Powered Chat Component

```typescript
// my-app/src/components/AiAssistant.tsx

import { useAiTools, useAiToolSchema, buildAiSystemPrompt } from '@lattice/core';
import { useLatticeContext } from '@the-lattice-way/react';
import { useChat } from 'ai/react';  // Vercel AI SDK or similar

export function AiAssistant() {
  const { execute, tools } = useAiTools();
  const { runtime, userContext } = useLatticeContext();
  const { schema } = useAiToolSchema();
  
  // v0.2.1: Use buildAiSystemPrompt for doc-enriched prompts
  const systemPrompt = useMemo(
    () => buildAiSystemPrompt(tools, runtime, userContext),
    [tools, runtime, userContext]
  );
  
  const { messages, input, handleInputChange, handleSubmit } = useChat({
    api: '/api/chat',
    
    // Pass tool schema to the API
    body: {
      tools: schema,
      systemPrompt,
    },
    
    // Handle tool calls from the AI
    onToolCall: async ({ toolCall }) => {
      const { name, arguments: args } = toolCall;
      
      try {
        const result = await execute(name, JSON.parse(args));
        return JSON.stringify(result);
      } catch (error) {
        return JSON.stringify({ error: error.message });
      }
    },
  });
  
  return (
    <div className="ai-assistant">
      <div className="messages">
        {messages.map((message, i) => (
          <Message key={i} message={message} />
        ))}
      </div>
      
      <form onSubmit={handleSubmit}>
        <input
          value={input}
          onChange={handleInputChange}
          placeholder="Ask me anything..."
        />
        <button type="submit">Send</button>
      </form>
    </div>
  );
}
```

---

## Capability Sets

Capability sets group related capabilities under a unified controller with shared state and AI tools:

### Set Structure

```
@myorg/order-management/
├── package.json
├── lattice.set.ts                    → Set manifest
├── src/
│   ├── controller/
│   │   └── OrderManagementController.ts
│   ├── actions/
│   │   ├── index.ts                  → Shared actions
│   │   └── schemas.ts                → Action schemas
│   ├── state/
│   │   └── OrderState.ts             → State types
│   ├── events/
│   │   ├── internal.ts               → Private events
│   │   └── public.ts                 → Public events
│   └── capabilities/
│       ├── order-history/
│       │   ├── lattice.manifest.ts
│       │   ├── actions/              → Capability-specific actions
│       │   └── viewers/              → UI components
│       ├── order-tracking/
│       └── order-returns/
└── README.md
```

### Set Manifest with AI Tools

```typescript
// @myorg/order-management/lattice.set.ts

import { defineCapabilitySet } from '@lattice/core';

export default defineCapabilitySet({
  id: '@myorg/order-management',
  version: '3.0.0',
  
  /**
   * Controller configuration
   */
  controller: {
    implementation: './src/controller/OrderManagementController',
    defaultInstantiation: 'singleton',
  },
  
  /**
   * Capabilities in this set
   */
  capabilities: [
    './src/capabilities/order-history',
    './src/capabilities/order-tracking',
    './src/capabilities/order-returns',
    './src/capabilities/order-notifications',
  ],
  
  /**
   * AI tool configuration for this set
   */
  ai: {
    enabled: true,
    
    // Set-level description for AI
    description: 'Tools for managing orders, tracking shipments, and handling returns',
    
    // Default access for all AI tools in this set
    defaultAccess: {
      scopes: ['user'],
    },
    
    // Categories for organizing tools
    categories: [
      { id: 'orders', label: 'Order Management', description: 'View and manage orders' },
      { id: 'tracking', label: 'Shipment Tracking', description: 'Track order shipments' },
      { id: 'returns', label: 'Returns & Refunds', description: 'Process returns and refunds' },
    ],
  },
  
  /**
   * Set-level actions (available to all capabilities in the set)
   */
  actions: {
    implementation: './src/actions',
  },
  
  /**
   * Events
   */
  events: {
    public: {
      'order-updated': {
        schema: { orderId: 'string', status: 'string', timestamp: 'number' },
      },
      'return-initiated': {
        schema: { orderId: 'string', returnId: 'string', reason: 'string' },
      },
    },
    private: {
      'internal-state-sync': {
        schema: { state: 'object' },
      },
    },
    controller: {
      'set-initialized': {
        schema: { capabilities: 'string[]', timestamp: 'number' },
      },
    },
  },
  
  /**
   * External subscriptions
   */
  subscriptions: {
    '@myorg/inventory/stock-updated': {
      handler: 'onStockUpdated',
      required: false,
      fallback: 'poll',
    },
  },
});
```

### Set Controller with Actions and State

```typescript
// @myorg/order-management/src/controller/OrderManagementController.ts

import { defineSetController, defineActions } from '@lattice/core';
import type { OrderState } from '../state/OrderState';

/**
 * Set-level actions shared across all capabilities
 */
const setActions = defineActions({
  /**
   * Get orders for the current user
   */
  getOrders: {
    id: 'getOrders',
    name: 'Get Orders',
    description: 'Retrieve a list of orders',
    
    params: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          enum: ['pending', 'processing', 'shipped', 'delivered', 'cancelled'],
          description: 'Filter by order status',
        },
        limit: {
          type: 'number',
          default: 10,
          description: 'Maximum number of orders to return',
        },
        offset: {
          type: 'number',
          default: 0,
          description: 'Pagination offset',
        },
      },
    },
    
    result: {
      type: 'object',
      properties: {
        orders: { type: 'array', items: { $ref: '#/definitions/Order' } },
        total: { type: 'number' },
        hasMore: { type: 'boolean' },
      },
    },
    
    ai: {
      enabled: true,
      category: 'orders',
      description: 'Gets a list of orders for the current user. Can filter by status.',
      readOnly: true,
      examples: [
        { 
          params: { status: 'shipped' }, 
          result: { orders: [], total: 0, hasMore: false },
          description: 'Get all shipped orders',
        },
      ],
    },
    
    execute: async (params, context) => {
      const state = context.state as OrderState;
      const { status, limit = 10, offset = 0 } = params;
      
      let orders = Array.from(state.orders.values());
      
      if (status) {
        orders = orders.filter(o => o.status === status);
      }
      
      const total = orders.length;
      orders = orders.slice(offset, offset + limit);
      
      return {
        orders,
        total,
        hasMore: offset + limit < total,
      };
    },
  },
  
  /**
   * Get order details
   */
  getOrder: {
    id: 'getOrder',
    name: 'Get Order Details',
    description: 'Get detailed information about a specific order',
    
    params: {
      type: 'object',
      properties: {
        orderId: {
          type: 'string',
          description: 'The unique order identifier',
        },
      },
      required: ['orderId'],
    },
    
    ai: {
      enabled: true,
      category: 'orders',
      description: 'Retrieves detailed information about a specific order including items, shipping, and payment details.',
      readOnly: true,
    },
    
    execute: async (params, context) => {
      const state = context.state as OrderState;
      const order = state.orders.get(params.orderId);
      
      if (!order) {
        throw new ActionError('ORDER_NOT_FOUND', `Order ${params.orderId} not found`);
      }
      
      return order;
    },
  },
  
  /**
   * Cancel an order
   */
  cancelOrder: {
    id: 'cancelOrder',
    name: 'Cancel Order',
    description: 'Cancel a pending or processing order',
    
    params: {
      type: 'object',
      properties: {
        orderId: {
          type: 'string',
          description: 'The order to cancel',
        },
        reason: {
          type: 'string',
          description: 'Reason for cancellation',
        },
      },
      required: ['orderId'],
    },
    
    access: {
      scopes: ['user'],
      conditions: [], // User can only cancel their own orders (checked in execute)
    },
    
    ai: {
      enabled: true,
      category: 'orders',
      description: 'Cancels an order. Only works for orders that have not yet shipped.',
      readOnly: false,
      requiresConfirmation: true,  // Destructive action - require confirmation
      hints: [
        'Can only cancel orders with status "pending" or "processing"',
        'Ask user for confirmation before cancelling',
      ],
    },
    
    execute: async (params, context) => {
      const state = context.state as OrderState;
      const { orderId, reason } = params;
      
      const order = state.orders.get(orderId);
      if (!order) {
        throw new ActionError('ORDER_NOT_FOUND', `Order ${orderId} not found`);
      }
      
      if (!['pending', 'processing'].includes(order.status)) {
        throw new ActionError('CANNOT_CANCEL', `Cannot cancel order with status ${order.status}`);
      }
      
      // Update order
      order.status = 'cancelled';
      order.cancelReason = reason;
      order.cancelledAt = new Date();
      
      // Emit event
      context.emit('order-updated', {
        orderId,
        status: 'cancelled',
        timestamp: Date.now(),
      });
      
      return { success: true, order };
    },
  },
  
  /**
   * Initiate a return
   */
  initiateReturn: {
    id: 'initiateReturn',
    name: 'Initiate Return',
    description: 'Start a return process for delivered items',
    
    params: {
      type: 'object',
      properties: {
        orderId: { type: 'string' },
        items: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              itemId: { type: 'string' },
              quantity: { type: 'number' },
              reason: { type: 'string' },
            },
          },
        },
      },
      required: ['orderId', 'items'],
    },
    
    ai: {
      enabled: true,
      category: 'returns',
      description: 'Initiates a return process for items from a delivered order.',
      readOnly: false,
      requiresConfirmation: true,
      hints: [
        'Only works for delivered orders',
        'Must specify which items to return',
        'Ask user for return reason',
      ],
    },
    
    execute: async (params, context) => {
      const state = context.state as OrderState;
      const { orderId, items } = params;
      
      const order = state.orders.get(orderId);
      if (!order || order.status !== 'delivered') {
        throw new ActionError('INVALID_ORDER', 'Can only return delivered orders');
      }
      
      const returnId = generateId('ret');
      const returnRequest = {
        id: returnId,
        orderId,
        items,
        status: 'pending',
        createdAt: new Date(),
      };
      
      state.returns.set(returnId, returnRequest);
      
      context.emit('return-initiated', {
        orderId,
        returnId,
        reason: items[0]?.reason ?? 'Not specified',
      });
      
      return returnRequest;
    },
  },
  
  /**
   * Track shipment
   */
  trackShipment: {
    id: 'trackShipment',
    name: 'Track Shipment',
    description: 'Get tracking information for an order',
    
    params: {
      type: 'object',
      properties: {
        orderId: { type: 'string' },
      },
      required: ['orderId'],
    },
    
    ai: {
      enabled: true,
      category: 'tracking',
      description: 'Gets real-time tracking information for an order shipment.',
      readOnly: true,
    },
    
    execute: async (params, context) => {
      const state = context.state as OrderState;
      const order = state.orders.get(params.orderId);
      
      if (!order) {
        throw new ActionError('ORDER_NOT_FOUND', `Order ${params.orderId} not found`);
      }
      
      if (!order.trackingNumber) {
        return { status: 'not_shipped', message: 'Order has not shipped yet' };
      }
      
      // Fetch tracking info (would typically call external API)
      const tracking = await context.api.getTracking(order.trackingNumber);
      
      return {
        status: 'shipped',
        carrier: order.carrier,
        trackingNumber: order.trackingNumber,
        estimatedDelivery: tracking.estimatedDelivery,
        events: tracking.events,
      };
    },
  },
});

/**
 * Set Controller
 */
export default defineSetController({
  id: '@myorg/order-management',
  
  /**
   * Actions exposed by this controller
   */
  actions: setActions,
  
  /**
   * Initial state factory
   */
  initialState: (): OrderState => ({
    orders: new Map(),
    returns: new Map(),
    subscriptions: new Set(),
  }),
  
  /**
   * Lifecycle hooks
   */
  hooks: {
    onInitialize: async (context) => {
      // Load initial data
      const orders = await context.api.getOrders();
      orders.forEach(order => context.state.orders.set(order.id, order));
      
      context.emit('set-initialized', {
        capabilities: context.capabilities.map(c => c.id),
        timestamp: Date.now(),
      });
    },
    
    onDestroy: async (context) => {
      context.state.orders.clear();
      context.state.returns.clear();
    },
  },
  
  /**
   * Internal event handlers
   */
  internalHandlers: {
    'order-data-requested': async (event, context) => {
      const order = context.state.orders.get(event.payload.orderId);
      context.emitInternal('order-data-response', {
        orderId: event.payload.orderId,
        order,
        requestId: event.requestId,
      });
    },
  },
  
  /**
   * External event handlers
   */
  externalHandlers: {
    onStockUpdated: async (event, context) => {
      // Update orders affected by stock changes
      const affectedOrders = Array.from(context.state.orders.values())
        .filter(o => o.items.some(i => i.productId === event.payload.productId));
      
      for (const order of affectedOrders) {
        if (event.payload.stockLevel === 0 && order.status === 'processing') {
          order.status = 'backorder';
          context.emit('order-updated', {
            orderId: order.id,
            status: 'backorder',
            timestamp: Date.now(),
          });
        }
      }
    },
  },
});
```

### Capability-Specific Actions

```typescript
// @myorg/order-management/src/capabilities/order-history/actions/index.ts

import { defineActions } from '@lattice/core';

export const orderHistoryActions = defineActions({
  /**
   * Export order history
   */
  exportHistory: {
    id: 'exportHistory',
    name: 'Export Order History',
    description: 'Export order history as CSV or PDF',
    
    params: {
      type: 'object',
      properties: {
        format: {
          type: 'string',
          enum: ['csv', 'pdf'],
          default: 'csv',
        },
        dateRange: {
          type: 'object',
          properties: {
            start: { type: 'string', format: 'date' },
            end: { type: 'string', format: 'date' },
          },
        },
      },
    },
    
    // Feature reference (for AI gating)
    featureId: 'export-history',
    
    ai: {
      enabled: true,  // Can be disabled at feature level in config
      category: 'orders',
      description: 'Exports order history to a downloadable file.',
      hints: ['Ask user for preferred format (CSV or PDF)', 'Ask for date range if not specified'],
    },
    
    execute: async (params, context) => {
      const { format = 'csv', dateRange } = params;
      const state = context.state as OrderState;
      
      let orders = Array.from(state.orders.values());
      
      if (dateRange) {
        const start = new Date(dateRange.start);
        const end = new Date(dateRange.end);
        orders = orders.filter(o => {
          const date = new Date(o.createdAt);
          return date >= start && date <= end;
        });
      }
      
      // Generate export
      const exportUrl = await generateExport(orders, format);
      
      return {
        url: exportUrl,
        format,
        orderCount: orders.length,
      };
    },
  },
  
  /**
   * Search orders
   */
  searchOrders: {
    id: 'searchOrders',
    name: 'Search Orders',
    description: 'Search orders by various criteria',
    
    params: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search query (order ID, product name, etc.)' },
        filters: {
          type: 'object',
          properties: {
            status: { type: 'array', items: { type: 'string' } },
            dateRange: { type: 'object' },
            minAmount: { type: 'number' },
            maxAmount: { type: 'number' },
          },
        },
      },
    },
    
    ai: {
      enabled: true,
      category: 'orders',
      description: 'Searches orders using text query and filters.',
      readOnly: true,
      examples: [
        {
          params: { query: 'laptop', filters: { status: ['delivered'] } },
          result: { orders: [], total: 0 },
          description: 'Search for delivered orders containing "laptop"',
        },
      ],
    },
    
    execute: async (params, context) => {
      // Search implementation
      const results = await searchOrders(context.state.orders, params);
      return results;
    },
  },
});
```

### Capability Manifest with Actions

```typescript
// @myorg/order-management/src/capabilities/order-history/lattice.manifest.ts

import { defineCapability } from '@lattice/core';
import { orderHistoryActions } from './actions';

export default defineCapability({
  id: '@myorg/order-management/order-history',
  version: '3.0.0',
  set: '@myorg/order-management',
  
  surfaces: {
    allowed: ['account', 'admin'],
  },
  
  experiences: {
    allowed: ['*'],
  },
  
  access: {
    scopes: ['user'],
  },
  
  /**
   * Actions for this capability
   */
  actions: orderHistoryActions,
  
  /**
   * User-facing documentation (v0.2.1)
   */
  docs: {
    summary: 'View and search your complete order history across all accounts.',
    actionDocs: {
      searchOrders: {
        help: 'Search your order history with filters for date, symbol, status, and order type.',
        examples: ['Show my AAPL orders from last week', 'Find all filled limit orders'],
      },
    },
  },
  
  /**
   * Viewers (UI components)
   */
  viewers: {
    default: () => import('./viewers/OrderHistoryTable'),
    compact: () => import('./viewers/OrderHistoryCompact'),
  },
  
  mounts: {
    default: {
      viewer: 'default',
      props: {
        pageSize: 20,
        showFilters: true,
      },
    },
    'account:overview': {
      viewer: 'compact',
      props: {
        pageSize: 5,
        showFilters: false,
      },
    },
  },
  
  features: {
    'export-history': {
      id: 'export-history',
      viewer: () => import('./viewers/ExportButton'),
      access: {
        scopes: ['tenant-admin', 'account-admin', 'system-admin'],
      },
      requires: { permissions: ['export:orders'] },
      ai: {
        enabled: true,  // Export action available as AI tool
      },
    },
    'bulk-actions': {
      id: 'bulk-actions',
      viewer: () => import('./viewers/BulkActionToolbar'),
      access: {
        scopes: ['tenant-admin', 'account-admin', 'system-admin'],
      },
      requires: { scopes: ['tenant-admin'], permissions: ['bulk-operations'] },
      ai: {
        enabled: false,  // Too dangerous for AI - disabled
      },
    },
  },
});
```

---

## Event System

The event system supports public, private, and controller events with cross-set communication:

### Event Bus Architecture

```typescript
// @lattice/core/src/events/EventBus.ts

export type EventVisibility = 'public' | 'private' | 'controller';

export class EventBus {
  private handlers = new Map<string, Set<EventHandler>>();
  private eventRegistry = new Map<string, { visibility: EventVisibility; schema: EventDescriptor }>();
  
  registerEvent(
    source: string,
    eventName: string,
    visibility: EventVisibility,
    schema: EventDescriptor
  ): void {
    const key = `${source}/${eventName}`;
    this.eventRegistry.set(key, { visibility, schema });
  }
  
  emit(eventKey: string, payload: unknown): void {
    const registration = this.eventRegistry.get(eventKey);
    
    if (!registration) {
      console.warn(`Event '${eventKey}' not registered`);
      return;
    }
    
    if (registration.visibility === 'private') {
      throw new Error(`Cannot emit private event '${eventKey}' via public emit()`);
    }
    
    this.dispatch(eventKey, {
      id: generateEventId(),
      source: eventKey.split('/')[0],
      timestamp: Date.now(),
      payload,
    });
  }
  
  emitInternal(setId: string, eventName: string, payload: unknown): void {
    const eventKey = `${setId}/${eventName}`;
    const registration = this.eventRegistry.get(eventKey);
    
    if (registration?.visibility !== 'private') {
      throw new Error(`Event '${eventKey}' is not a private event`);
    }
    
    this.dispatchInternal(setId, eventKey, {
      id: generateEventId(),
      source: setId,
      timestamp: Date.now(),
      payload,
    });
  }
  
  subscribe(
    eventKey: string,
    handler: EventHandler,
    options?: { setId?: string }
  ): () => void {
    const registration = this.eventRegistry.get(eventKey);
    
    if (registration?.visibility === 'private' && options?.setId !== eventKey.split('/')[0]) {
      throw new Error(`Cannot subscribe to private event '${eventKey}' from outside its set`);
    }
    
    const handlers = this.handlers.get(eventKey) ?? new Set();
    handlers.add(handler);
    this.handlers.set(eventKey, handlers);
    
    return () => handlers.delete(handler);
  }
  
  isEventAvailable(eventKey: string): boolean {
    return this.eventRegistry.has(eventKey);
  }
}
```

---

## Persistence Layer

Configuration can be persisted and managed through an admin UI:

### Persistence Middleware Interface

```typescript
// @lattice/core/src/persistence/types.ts

export interface PersistenceProvider {
  id: string;
  
  initialize(config: Record<string, unknown>): Promise<void>;
  
  getConfig<T>(params: {
    entityType: 'surface' | 'experience' | 'capability' | 'feature' | 'scope' | 'ai-tool';
    entityId: string;
    scope?: { global?: boolean; tenantId?: string; userId?: string };
  }): Promise<ConfigValue<T> | null>;
  
  setConfig<T>(params: {
    entityType: string;
    entityId: string;
    value: T;
    scope: { global?: boolean; tenantId?: string; userId?: string };
    metadata?: { modifiedBy: string; reason?: string };
  }): Promise<void>;
  
  deleteConfig(params: {
    entityType: string;
    entityId: string;
    scope: { global?: boolean; tenantId?: string; userId?: string };
  }): Promise<void>;
  
  listConfigs(params: {
    entityType?: string;
    scope?: { global?: boolean; tenantId?: string; userId?: string };
  }): Promise<Array<{ entityType: string; entityId: string; value: unknown; scope: Record<string, unknown> }>>;
  
  subscribe(callback: (change: ConfigChange) => void): () => void;
}
```

### Prisma Schema

```prisma
// @lattice/persistence-azure-sql/prisma/schema.prisma

model LatticeConfig {
  id          String   @id @default(cuid())
  
  entityType  String   // 'surface' | 'experience' | 'capability' | 'feature' | 'ai-tool'
  entityId    String   // e.g., '@myorg/order-management/order-history'
  
  value       Json
  
  global      Boolean  @default(false)
  tenantId    String?
  userId      String?
  
  modifiedBy  String?
  reason      String?
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt
  
  variant     String?
  
  @@unique([entityType, entityId, tenantId, userId])
  @@index([entityType, entityId])
  @@index([tenantId])
  @@index([userId])
}

model LatticeConfigHistory {
  id            String   @id @default(cuid())
  configId      String
  previousValue Json
  newValue      Json
  modifiedBy    String?
  reason        String?
  createdAt     DateTime @default(now())
  
  @@index([configId])
  @@index([createdAt])
}

model LatticeAiToolUsage {
  id          String   @id @default(cuid())
  
  toolName    String
  setId       String
  capabilityId String
  actionId    String
  
  userId      String
  tenantId    String?
  
  params      Json
  result      Json?
  error       String?
  
  duration    Int      // milliseconds
  isAiInvocation Boolean @default(true)
  
  createdAt   DateTime @default(now())
  
  @@index([toolName])
  @@index([userId])
  @@index([tenantId])
  @@index([createdAt])
}
```

---

## React Integration

### LatticeProvider with AI Tools

```typescript
// @lattice/core/src/react/LatticeProvider.tsx

export function LatticeProvider({
  config,
  persistence,
  surface,
  experience,
  context,
  children,
}: LatticeProviderProps) {
  const [mounts, setMounts] = useState<ResolvedMount[]>([]);
  const [isReady, setIsReady] = useState(false);
  
  const accessEngine = useMemo(() => new AccessEngine(config.scopes), [config.scopes]);
  const configResolver = useMemo(() => new ConfigResolver(config, persistence), [config, persistence]);
  const eventBus = useMemo(() => new EventBus(), []);
  const actionRegistry = useMemo(() => new ActionRegistry(), []);
  const aiToolRegistry = useMemo(
    () => new AiToolRegistry(config, accessEngine, configResolver, actionRegistry),
    [config, accessEngine, configResolver, actionRegistry]
  );
  
  const mountResolver = useMemo(
    () => new MountResolver({ accessEngine, configResolver, eventBus, actionRegistry }),
    [accessEngine, configResolver, eventBus, actionRegistry]
  );
  
  useEffect(() => {
    let cancelled = false;
    
    async function resolve() {
      const resolved = await mountResolver.resolve({
        surface,
        experience,
        context: {
          userScope: context.userScope,
          userId: context.userId,
          tenantId: context.tenantId,
          attributes: context.attributes,
        },
      });
      
      if (!cancelled) {
        setMounts(resolved);
        setIsReady(true);
      }
    }
    
    resolve();
    
    const unsubscribe = configResolver.subscribe(
      { tenantId: context.tenantId },
      () => resolve()
    );
    
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [surface, experience, context, mountResolver, configResolver]);
  
  const value = useMemo<LatticeContextValue>(() => ({
    surface,
    experience,
    mounts,
    accessEngine,
    configResolver,
    eventBus,
    actionRegistry,
    aiToolRegistry,
    context,
    hasScope: (required) => accessEngine.checkAccess(
      { userScope: context.userScope, attributes: context.attributes },
      { scopes: [required] }
    ).allowed,
    hasAccess: (requirement) => accessEngine.checkAccess(
      { userScope: context.userScope, attributes: context.attributes },
      requirement
    ).allowed,
  }), [surface, experience, mounts, accessEngine, configResolver, eventBus, actionRegistry, aiToolRegistry, context]);
  
  if (!isReady) {
    return <LatticeLoadingState />;
  }
  
  return (
    <LatticeContext.Provider value={value}>
      <EventBusProvider bus={eventBus}>
        <ActionRegistryProvider registry={actionRegistry}>
          {children}
        </ActionRegistryProvider>
      </EventBusProvider>
    </LatticeContext.Provider>
  );
}
```

### Action Hooks

```typescript
// @lattice/core/src/react/hooks/useAction.ts

/**
 * Get an action executor
 */
export function useAction<TParams = void, TResult = void>(
  actionId: string
): (params: TParams) => Promise<TResult> {
  const { actionRegistry, context } = useLattice();
  
  return useCallback(async (params: TParams) => {
    return actionRegistry.execute<TParams, TResult>(actionId, params, {
      ...context,
      isAiInvocation: false,
    });
  }, [actionRegistry, actionId, context]);
}

/**
 * Subscribe to action state
 */
export function useActionState<T>(selector: (state: unknown) => T): T {
  const { actionRegistry } = useLattice();
  const [value, setValue] = useState<T>(() => selector(actionRegistry.getState()));
  
  useEffect(() => {
    return actionRegistry.subscribe((state) => {
      setValue(selector(state));
    });
  }, [actionRegistry, selector]);
  
  return value;
}

/**
 * Get available actions for current context
 */
export function useAvailableActions(): ActionDefinition[] {
  const { actionRegistry, context, accessEngine } = useLattice();
  const [actions, setActions] = useState<ActionDefinition[]>([]);
  
  useEffect(() => {
    const available = actionRegistry.getActions().filter(action => {
      if (!action.access) return true;
      return accessEngine.checkAccess(
        { userScope: context.userScope, attributes: context.attributes },
        action.access
      ).allowed;
    });
    setActions(available);
  }, [actionRegistry, context, accessEngine]);
  
  return actions;
}
```

---

## TypeScript Patterns

### Type-Safe Action Definitions

```typescript
// @lattice/core/types/actions.ts

declare module '@lattice/core' {
  interface ActionRegistry {
    // Extended by capability packages
  }
}

// Capability package extends
declare module '@lattice/core' {
  interface ActionRegistry {
    '@myorg/order-management': {
      getOrders: {
        params: { status?: string; limit?: number; offset?: number };
        result: { orders: Order[]; total: number; hasMore: boolean };
      };
      getOrder: {
        params: { orderId: string };
        result: Order;
      };
      cancelOrder: {
        params: { orderId: string; reason?: string };
        result: { success: boolean; order: Order };
      };
    };
  }
}

// Type-safe action execution
type SetActions<SetId extends keyof ActionRegistry> = ActionRegistry[SetId];

function useTypedAction<
  SetId extends keyof ActionRegistry,
  ActionId extends keyof SetActions<SetId>
>(
  setId: SetId,
  actionId: ActionId
): (params: SetActions<SetId>[ActionId]['params']) => Promise<SetActions<SetId>[ActionId]['result']>;
```

---

## Implementation Roadmap

### Phase 1: Core Primitives (Weeks 1-3)

- [ ] Scope engine with hierarchy + ABAC
- [ ] Configuration resolver (file defaults only)
- [ ] Event bus with visibility controls
- [ ] Action registry and definition API
- [ ] Mount resolution pipeline

### Phase 2: Viewer/Action Pattern (Weeks 4-5)

- [ ] defineActions API
- [ ] Action execution context
- [ ] useAction, useActionState hooks
- [ ] Action access control integration

### Phase 3: Persistence Layer (Weeks 6-7)

- [ ] Persistence provider interface
- [ ] Azure Storage provider
- [ ] Azure SQL provider (Prisma)
- [ ] Config cache layer
- [ ] Admin API endpoints

### Phase 4: AI Tools (Weeks 8-10)

- [ ] AI tool registry
- [ ] Action → AI tool transformation
- [ ] AI tool gating (set/capability/feature levels)
- [ ] MCP server implementation
- [ ] useAiTools, useAiToolSchema hooks
- [ ] Capability documentation (CapabilityDocs, defineDocs, buildAiSystemPrompt) — v0.2.1

### Phase 5: Capability Sets (Weeks 11-12)

- [ ] defineCapabilitySet API
- [ ] Controller lifecycle management
- [ ] Set-level actions and state
- [ ] Internal/public/controller event routing
- [ ] Cross-set event subscriptions with fallback

### Phase 6: Developer Experience (Weeks 13-14)

- [ ] CLI: scaffold capability, scaffold set, scaffold action
- [ ] TypeScript codegen for action/event types
- [ ] DevTools integration (action inspector, AI tool tester)
- [ ] Documentation generator from manifests

### Phase 7: Admin UI Components (Weeks 15-16)

- [ ] Config editor components
- [ ] AI tool enable/disable UI
- [ ] Scope/access visualizer
- [ ] Blue/green variant switcher
- [ ] AI tool usage analytics dashboard