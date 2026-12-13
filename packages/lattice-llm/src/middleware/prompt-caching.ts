import type { LlmMiddleware } from './types.js';

/**
 * Enables prompt caching on adapters that support it. When enabled, the
 * adapter layer applies its provider-specific cache_control annotation to the
 * system prompt. If the adapter doesn't support prompt caching, this middleware
 * is a no-op.
 */
export function createPromptCachingMiddleware(): LlmMiddleware {
  return {
    id: 'prompt-caching',
    order: 40,
    async apply(ctx, next) {
      if (!ctx.adapter.capabilities.supportsPromptCaching) {
        return next(ctx.options);
      }
      // Ensure the option is on if the adapter supports it and the caller
      // didn't explicitly opt out.
      const options =
        ctx.options.cacheSystemPrompt === false
          ? ctx.options
          : { ...ctx.options, cacheSystemPrompt: true };
      return next(options);
    },
  };
}
