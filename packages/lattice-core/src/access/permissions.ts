/**
 * Permission Matching
 *
 * Helpers for evaluating `capability:action[:level]` permission strings with
 * wildcard support (`*`, `capability:*`) and a read/write/full authority
 * ladder. Used by the AccessEngine to enforce role-resolved permissions, and
 * exported for consumers that want to check permissions directly.
 */

import type { PermissionLevel } from './types.js';

/** Permission authority levels, ordered from least to most. */
export const PERMISSION_LEVEL_HIERARCHY: PermissionLevel[] = [
  'none',
  'read',
  'write',
  'full',
];

/**
 * Does `actual` grant at least the authority of `required`?
 */
export function hasPermissionLevel(
  actual: PermissionLevel,
  required: PermissionLevel
): boolean {
  return (
    PERMISSION_LEVEL_HIERARCHY.indexOf(actual) >=
    PERMISSION_LEVEL_HIERARCHY.indexOf(required)
  );
}

function isPermissionLevel(value: string | undefined): value is PermissionLevel {
  return (
    value === 'none' || value === 'read' || value === 'write' || value === 'full'
  );
}

interface ParsedPermission {
  capability: string;
  /** Action name, or '*' for capability-wide. */
  action: string;
  level?: PermissionLevel;
}

function parsePermission(perm: string): ParsedPermission {
  const [capability, action, level] = perm.split(':');
  return {
    capability: capability ?? '',
    action: action ?? '*',
    level: isPermissionLevel(level) ? level : undefined,
  };
}

/**
 * Does a single granted permission satisfy a single required permission?
 *
 * - `*` grants everything.
 * - `capability:*` grants every action within that capability.
 * - A granted permission with no `:level` is treated as `full` authority.
 * - A required permission with no `:level` is satisfied by any level.
 */
export function matchesPermission(granted: string, required: string): boolean {
  if (granted === '*') return true;

  const g = parsePermission(granted);
  const r = parsePermission(required);

  if (g.capability !== r.capability) return false;
  if (g.action !== '*' && g.action !== r.action) return false;

  if (r.level) {
    return hasPermissionLevel(g.level ?? 'full', r.level);
  }
  return true;
}

/**
 * Does any granted permission satisfy the required permission?
 */
export function hasPermission(granted: string[], required: string): boolean {
  return granted.some((g) => matchesPermission(g, required));
}

/**
 * Is the required permission allowed given allow and deny lists? Deny wins.
 */
export function isPermitted(
  allow: string[],
  deny: string[] | undefined,
  required: string
): boolean {
  if (!hasPermission(allow, required)) return false;
  if (deny && deny.length > 0 && hasPermission(deny, required)) return false;
  return true;
}
