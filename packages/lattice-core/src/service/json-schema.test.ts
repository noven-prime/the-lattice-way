import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import { paramsSchemaToJsonSchema, zodToJsonSchema } from './json-schema.js';

describe('paramsSchemaToJsonSchema', () => {
  it('keeps the inner type of optional fields and leaves them out of required', () => {
    const schema = z.object({
      title: z.string().min(1).describe('Task title'),
      done: z.boolean().optional(),
      priority: z.number().int().default(3),
      note: z.string().nullable(),
    });
    expect(paramsSchemaToJsonSchema(schema)).toEqual({
      type: 'object',
      properties: {
        title: { type: 'string', minLength: 1, description: 'Task title' },
        done: { type: 'boolean' },
        priority: { type: 'integer', default: 3 },
        note: { type: ['string', 'null'] },
      },
      required: ['title', 'note'],
    });
  });

  it('describes enums, arrays, nested objects and records', () => {
    const schema = z.object({
      status: z.enum(['open', 'closed']),
      tags: z.array(z.string()).optional(),
      owner: z.object({ id: z.string(), email: z.string().email().optional() }),
      meta: z.record(z.number()),
    });
    const result = paramsSchemaToJsonSchema(schema);
    expect(result.properties.status).toEqual({ type: 'string', enum: ['open', 'closed'] });
    expect(result.properties.tags).toEqual({ type: 'array', items: { type: 'string' } });
    expect(result.properties.owner).toEqual({
      type: 'object',
      properties: { id: { type: 'string' }, email: { type: 'string', format: 'email' } },
      required: ['id'],
    });
    expect(result.properties.meta).toEqual({ type: 'object', additionalProperties: { type: 'number' } });
    expect(result.required).toEqual(['status', 'owner', 'meta']);
  });

  it('unwraps refined object schemas', () => {
    const schema = z
      .object({ from: z.number(), to: z.number() })
      .refine((v) => v.from <= v.to);
    expect(paramsSchemaToJsonSchema(schema)).toEqual({
      type: 'object',
      properties: { from: { type: 'number' }, to: { type: 'number' } },
      required: ['from', 'to'],
    });
  });

  it('returns an empty object schema for non-object input', () => {
    expect(paramsSchemaToJsonSchema(undefined)).toEqual({ type: 'object', properties: {} });
    expect(paramsSchemaToJsonSchema(z.string())).toEqual({ type: 'object', properties: {} });
  });
});

describe('zodToJsonSchema', () => {
  it('handles unions, literals and native enums', () => {
    enum Level {
      Low,
      High,
    }
    expect(zodToJsonSchema(z.union([z.string(), z.number()]))).toEqual({
      anyOf: [{ type: 'string' }, { type: 'number' }],
    });
    expect(zodToJsonSchema(z.literal('x'))).toEqual({ type: 'string', const: 'x' });
    expect(zodToJsonSchema(z.nativeEnum(Level))).toEqual({ type: 'number', enum: [0, 1] });
  });
});
