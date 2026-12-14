/**
 * Mount Module
 *
 * Surface/Experience resolution and capability mounting.
 */

export { MountResolver } from './MountResolver.js';
export type {
  MountResolverConfig,
  MountChangeEvent,
  MountChangeCallback,
  Unsubscribe,
} from './MountResolver.js';

export type {
  SurfaceDefinition,
  ExperienceDefinition,
  MountPoint,
  CapabilityMountConfig,
  MountedCapability,
  MountResolutionContext,
  MountResolutionResult,
  CapabilityManifest,
  FeatureManifest,
  EventsConfig,
  EventDeclaration,
  EventSubscriptionDeclaration,
  CapabilityAIConfig,
  // Documentation types
  CapabilityDocs,
  DocSection,
  ActionDoc,
  ContextualTip,
} from './types.js';

export { defineDocs, validateDocs } from './defineDocs.js';
