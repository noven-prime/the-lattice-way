/**
 * Configuration administration: effective capability state, overrides by
 * scope, export, import, diff, validation and the audit log. Used by the
 * `lattice` CLI and the admin UI hooks.
 */
export {
  ConfigAdmin,
  ConfigAdminError,
  normalizeScope,
  parseScope,
  formatScope,
  parseConfigKey,
  formatConfigKey,
  parseCapabilityEntityId,
  diffConfigValues,
} from './ConfigAdmin.js';

export type {
  ConfigAdminOptions,
  ConfigValueSource,
  ConfigViewEntry,
  CapabilityAdminState,
  CapabilityFeatureAdminState,
  ConfigSnapshot,
  ConfigDiffEntry,
  ConfigImportResult,
  ConfigImportOptions,
  ConfigWriteOptions,
  ConfigValidationIssue,
  ConfigValidationResult,
} from './ConfigAdmin.js';
