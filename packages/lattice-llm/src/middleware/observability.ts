import type { LlmMiddleware } from './types.js';

export interface ObservabilitySpan {
  end(attrs?: Record<string, unknown>): void;
  setAttribute(key: string, value: unknown): void;
  recordException(err: unknown): void;
}

export interface ObservabilityTracer {
  startSpan(name: string, attrs?: Record<string, unknown>): ObservabilitySpan;
}

export interface ObservabilityMiddlewareOptions {
  tracer: ObservabilityTracer;
}

/**
 * Emits an OpenTelemetry-style span per LLM call. Applications wire their own
 * tracer implementation (OTel SDK, Sentry, etc.).
 */
export function createObservabilityMiddleware(
  opts: ObservabilityMiddlewareOptions
): LlmMiddleware {
  return {
    id: 'observability',
    order: 60,
    async apply(ctx, next) {
      const span = opts.tracer.startSpan('llm.chat', {
        'llm.adapter': ctx.adapter.id,
        'llm.tier': ctx.options.tier ?? 'balanced',
        'llm.capability_id': ctx.options.capabilityId,
        'llm.action_id': ctx.options.actionId,
        'llm.trace_id': ctx.options.traceId,
      });
      try {
        const result = await next(ctx.options);
        span.end({
          'llm.model': result.model,
          'llm.input_tokens': result.inputTokens,
          'llm.output_tokens': result.outputTokens,
          'llm.stop_reason': result.stopReason,
          'llm.latency_ms': result.latencyMs,
        });
        return result;
      } catch (err) {
        span.recordException(err);
        span.end({ 'llm.error': true });
        throw err;
      }
    },
  };
}
