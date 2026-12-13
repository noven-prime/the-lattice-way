/**
 * Zod-first action definition.
 *
 * `defineAction` closes the param-typing gap left by the object-literal
 * `defineActions` style. With `defineActions`, an action's `params` is a hand-
 * written JSON-Schema and the handler's `params` argument is `any` — you only get
 * type safety by declaring a *second*, parallel zod schema and `safeParse`-ing it
 * inside `execute`.
 *
 * `defineAction` collapses that to a single source of truth: declare one zod
 * `paramsSchema` and you get
 *   1. a fully **inferred** handler — `params` is `z.infer<typeof paramsSchema>`,
 *   2. the JSON-Schema `params` field (consumed by AI tooling, the admin UI, and
 *      manifest-push) **generated** from that schema, and
 *   3. runtime **validation + coercion + defaults** applied before `execute` runs
 *      (a failure throws an `ActionError('VALIDATION_ERROR')`).
 *
 * The result is a plain {@link ActionDefinition}, so it composes unchanged with
 * `defineActions`, `actionsToArray`, the registry, and the runtime.
 *
 * @example
 * ```typescript
 * const listUsers = defineAction({
 *   id: 'listUsers',
 *   name: 'List Users',
 *   description: 'List users with optional filtering.',
 *   access: { scopes: ['admin'] },
 *   ai: { readOnly: true },
 *   paramsSchema: z.object({
 *     limit: z.coerce.number().int().min(1).max(200).default(25),
 *     search: z.string().optional(),
 *   }),
 *   execute: async (params, ctx) => {
 *     //          ^? { limit: number; search?: string }
 *     return { users: [], total: 0 };
 *   },
 * });
 * ```
 */

import { z } from 'zod';
import type {
  ActionAIConfig,
  ActionContext,
  ActionDefinition,
  ActionParamsSchema,
  ActionResultSchema,
  JSONSchemaProperty,
} from './types.js';
import { ActionError } from './types.js';
import type { AccessRequirement } from '../access/types.js';

/**
 * Config for {@link defineAction}. Mirrors {@link ActionDefinition} but `params`
 * is a zod schema (`paramsSchema`) that drives the handler type, the generated
 * JSON-Schema, and runtime validation.
 */
export interface ZodActionConfig<TSchema extends z.ZodType, TResult> {
  /** Unique identifier for this action. */
  id: string;
  /** Human-readable name. */
  name: string;
  /** Description for humans and AI. */
  description: string;
  /**
   * Zod schema for params. Inferred into the handler's `params`, converted to the
   * JSON-Schema `params` field, and used to validate + coerce input at runtime.
   */
  paramsSchema?: TSchema;
  /** Result schema (descriptive; not enforced). */
  result?: ActionResultSchema<TResult>;
  /** Access requirements for this action. */
  access?: AccessRequirement;
  /** AI tool configuration. */
  ai?: ActionAIConfig<z.infer<TSchema>, TResult>;
  /** Pre-execution gate IDs, resolved by the registry before `execute`. */
  gates?: string[];
  /** The action implementation. `params` is fully typed from `paramsSchema`. */
  execute: (params: z.infer<TSchema>, context: ActionContext) => Promise<TResult>;
}

/**
 * Define a single action with a zod-typed params schema. See the module doc for
 * the rationale and an example.
 */
export function defineAction<
  TSchema extends z.ZodType = z.ZodTypeAny,
  TResult = unknown,
>(config: ZodActionConfig<TSchema, TResult>): ActionDefinition<z.infer<TSchema>, TResult> {
  const { paramsSchema } = config;
  const params = paramsSchema ? zodToParamsSchema(paramsSchema) : undefined;

  const execute = async (
    rawParams: z.infer<TSchema>,
    context: ActionContext,
  ): Promise<TResult> => {
    let parsed = rawParams;
    if (paramsSchema) {
      const result = paramsSchema.safeParse(rawParams);
      if (!result.success) {
        const message = result.error.issues
          .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
          .join('; ');
        throw new ActionError('VALIDATION_ERROR', message, result.error.issues);
      }
      parsed = result.data as z.infer<TSchema>;
    }
    return config.execute(parsed, context);
  };

  return {
    id: config.id,
    name: config.name,
    description: config.description,
    ...(params ? { params } : {}),
    ...(config.result ? { result: config.result } : {}),
    ...(config.access ? { access: config.access } : {}),
    ...(config.ai ? { ai: config.ai } : {}),
    ...(config.gates ? { gates: config.gates } : {}),
    execute,
  } as ActionDefinition<z.infer<TSchema>, TResult>;
}

/**
 * Convert a zod schema into lattice's JSON-Schema subset
 * ({@link ActionParamsSchema}) for AI tooling, the admin UI, and manifest-push.
 *
 * Handles the constructs capability params actually use: objects, strings,
 * numbers, booleans, enums, native enums, literals, arrays, and the
 * optional/nullable/default/effects wrappers. Anything unrecognized degrades to
 * `{ type: 'string' }` — a harmless hint, since `defineAction` validates with the
 * real zod schema at runtime regardless.
 */
export function zodToParamsSchema(schema: z.ZodType): ActionParamsSchema {
  const root = unwrapEffects(schema);
  if (!(root instanceof z.ZodObject)) {
    // Non-object params are unusual for actions; expose an open object.
    return { type: 'object', properties: {} };
  }

  const shape = root.shape as Record<string, z.ZodTypeAny>;
  const properties: Record<string, JSONSchemaProperty> = {};
  const required: string[] = [];

  for (const [key, field] of Object.entries(shape)) {
    const { property, optional } = describeField(field);
    // A field whose shape we can't faithfully project to JSON-Schema (unions,
    // intersections, lazy, etc.) is OMITTED from the hint rather than mis-typed.
    // The runtime param-check (`validateActionParams`) is type-strict, so a wrong
    // `type` would false-reject valid input; omitting lets it skip the field while
    // the real zod schema still validates it inside `execute`.
    if (!property) continue;
    properties[key] = property;
    if (!optional) required.push(key);
  }

  return { type: 'object', properties, ...(required.length ? { required } : {}) };
}

/** Peel transform/refine/preprocess wrappers off the top of a schema. */
function unwrapEffects(schema: z.ZodTypeAny): z.ZodTypeAny {
  let current = schema;
  for (let i = 0; i < 16 && current instanceof z.ZodEffects; i += 1) {
    current = current._def.schema;
  }
  return current;
}

/**
 * Reduce a single object field to a JSON-Schema property plus whether it is
 * optional (drives the parent's `required` list). Peels optional/nullable/
 * default/effects wrappers, carrying through any `.default()` and `.describe()`.
 */
function describeField(field: z.ZodTypeAny): { property: JSONSchemaProperty | undefined; optional: boolean } {
  let current = field;
  let optional = false;
  let defaultValue: unknown;
  let description = current._def.description;

  for (let i = 0; i < 16; i += 1) {
    if (current instanceof z.ZodOptional) {
      optional = true;
      current = current.unwrap();
    } else if (current instanceof z.ZodNullable) {
      current = current.unwrap();
    } else if (current instanceof z.ZodDefault) {
      optional = true;
      defaultValue = current._def.defaultValue();
      current = current._def.innerType;
    } else if (current instanceof z.ZodEffects) {
      current = current._def.schema;
    } else {
      break;
    }
    description = description ?? current._def.description;
  }

  const property = baseProperty(current);
  if (property) {
    if (description) property.description = description;
    if (defaultValue !== undefined) property.default = defaultValue;
  }
  return { property, optional };
}

/**
 * Map an (already-unwrapped) zod type to a JSON-Schema property, or `undefined`
 * when the type has no faithful JSON-Schema projection (so the caller omits it
 * from the hint rather than mis-typing it).
 */
function baseProperty(type: z.ZodTypeAny): JSONSchemaProperty | undefined {
  if (type instanceof z.ZodString) {
    const property: JSONSchemaProperty = { type: 'string' };
    for (const check of type._def.checks) {
      if (check.kind === 'min') property.minLength = check.value;
      else if (check.kind === 'max') property.maxLength = check.value;
      else if (check.kind === 'regex') property.pattern = check.regex.source;
    }
    return property;
  }
  if (type instanceof z.ZodNumber) {
    const property: JSONSchemaProperty = { type: 'number' };
    for (const check of type._def.checks) {
      if (check.kind === 'min') property.minimum = check.value;
      else if (check.kind === 'max') property.maximum = check.value;
    }
    return property;
  }
  if (type instanceof z.ZodBoolean) return { type: 'boolean' };
  if (type instanceof z.ZodEnum) return { type: 'string', enum: [...type._def.values] };
  if (type instanceof z.ZodNativeEnum) {
    return { type: 'string', enum: Object.values(type._def.values) };
  }
  if (type instanceof z.ZodLiteral) {
    const value = type._def.value;
    const literalType: JSONSchemaProperty['type'] =
      typeof value === 'number' ? 'number' : typeof value === 'boolean' ? 'boolean' : 'string';
    return { type: literalType, enum: [value] };
  }
  if (type instanceof z.ZodArray) {
    const items = baseProperty(unwrapEffects(type._def.type));
    return { type: 'array', ...(items ? { items } : {}) };
  }
  if (type instanceof z.ZodObject) {
    const nested = zodToParamsSchema(type);
    return {
      type: 'object',
      properties: nested.properties,
      ...(nested.required ? { required: nested.required } : {}),
    };
  }
  // A record is a string-keyed object; a tuple is an array; a date arrives as an
  // ISO string over the wire. The runtime check only compares the top-level type,
  // so these accurate hints let it accept valid input (previously they fell
  // through to `{ type: 'string' }` and false-rejected objects/arrays).
  if (type instanceof z.ZodRecord) return { type: 'object' };
  if (type instanceof z.ZodTuple) return { type: 'array' };
  if (type instanceof z.ZodDate) return { type: 'string' };
  // Unions, intersections, lazy, unknown, any, … have no faithful single-type
  // projection. Omit the field from the hint (return undefined) rather than
  // mis-type it; the real zod schema in `execute` stays the authoritative validator.
  return undefined;
}
