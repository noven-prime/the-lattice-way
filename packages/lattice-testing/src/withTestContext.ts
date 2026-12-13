import type { ExecutionContext, LatticeRegistry } from '@the-lattice-way/core';

/**
 * Run `fn` with a scoped execution context set on the registry. The context
 * is cleared afterward regardless of success.
 */
export async function withTestContext(
  registry: LatticeRegistry,
  ctx: Partial<ExecutionContext>,
  fn: () => Promise<void>
): Promise<void> {
  const merged: ExecutionContext = {
    scope: ctx.scope ?? { type: 'global', id: 'root' },
    permissions: ctx.permissions ?? [],
    userId: ctx.userId ?? 'test-user',
    surface: ctx.surface,
    experience: ctx.experience,
    isAgentInvocation: ctx.isAgentInvocation,
  };
  const prior = registry.hasContext?.() ? registry.getContext() : null;
  // LatticeRegistry exposes setContext via its public API.
  (registry as unknown as { setContext(c: ExecutionContext | null): void }).setContext(merged);
  try {
    await fn();
  } finally {
    (registry as unknown as { setContext(c: ExecutionContext | null): void }).setContext(
      prior
    );
  }
}
