/**
 * Zod → JSON Schema conversion for action parameter schemas.
 *
 * Used by the MCP and AI adapters to describe action inputs to tool callers.
 * The conversion is duck-typed on `_def.typeName`, so it works whichever copy
 * of zod 3 the consuming app installed and does not make zod a hard dependency
 * of lattice-core.
 *
 * Wrapper types (optional, nullable, default, effects/refine/transform,
 * branded, readonly, catch, pipeline, lazy) are unwrapped to the type they
 * wrap, so `z.boolean().optional()` is described as a boolean that is not
 * required, rather than as a string.
 */

/** A JSON Schema fragment. */
export type JsonSchema = Record<string, unknown>;

/** The JSON Schema for an object of action parameters. */
export interface JsonObjectSchema {
  type: 'object';
  properties: Record<string, JsonSchema>;
  required?: string[];
  [key: string]: unknown;
}

interface ZodLike {
  _def?: ZodDef;
  isOptional?: () => boolean;
  description?: string;
}

interface ZodDef {
  typeName?: string;
  description?: string;
  innerType?: ZodLike;
  schema?: ZodLike;
  type?: ZodLike;
  getter?: () => ZodLike;
  in?: ZodLike;
  shape?: () => Record<string, ZodLike>;
  values?: unknown;
  value?: unknown;
  options?: ZodLike[] | Map<unknown, ZodLike>;
  valueType?: ZodLike;
  items?: ZodLike[];
  defaultValue?: () => unknown;
  checks?: Array<{ kind: string; value?: unknown; regex?: RegExp }>;
}

const MAX_DEPTH = 20;

function isZodLike(value: unknown): value is ZodLike {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as ZodLike)._def === 'object' &&
    typeof (value as ZodLike)._def?.typeName === 'string'
  );
}

/**
 * Whether a zod field may be left out of its parent object.
 */
function isOptionalField(field: ZodLike): boolean {
  if (typeof field.isOptional === 'function') {
    try {
      return field.isOptional();
    } catch {
      // fall through to the structural check
    }
  }
  const typeName = field._def?.typeName;
  return typeName === 'ZodOptional' || typeName === 'ZodDefault';
}

function applyChecks(schema: JsonSchema, def: ZodDef, kind: 'string' | 'number' | 'array'): void {
  for (const check of def.checks ?? []) {
    if (kind === 'string') {
      if (check.kind === 'min') schema.minLength = check.value;
      else if (check.kind === 'max') schema.maxLength = check.value;
      else if (check.kind === 'length') {
        schema.minLength = check.value;
        schema.maxLength = check.value;
      } else if (check.kind === 'email') schema.format = 'email';
      else if (check.kind === 'url') schema.format = 'uri';
      else if (check.kind === 'uuid') schema.format = 'uuid';
      else if (check.kind === 'datetime') schema.format = 'date-time';
      else if (check.kind === 'regex' && check.regex) schema.pattern = check.regex.source;
    } else if (kind === 'number') {
      const inclusive = (check as { inclusive?: boolean }).inclusive !== false;
      if (check.kind === 'int') schema.type = 'integer';
      else if (check.kind === 'min') {
        schema[inclusive ? 'minimum' : 'exclusiveMinimum'] = check.value;
      } else if (check.kind === 'max') {
        schema[inclusive ? 'maximum' : 'exclusiveMaximum'] = check.value;
      }
    }
  }
}

function convert(field: ZodLike, depth: number): JsonSchema {
  const def = field._def;
  if (!def || depth > MAX_DEPTH) return {};

  const description = def.description;
  const withDescription = (schema: JsonSchema): JsonSchema =>
    description && schema.description === undefined ? { ...schema, description } : schema;

  switch (def.typeName) {
    // Wrappers: describe the wrapped type.
    case 'ZodOptional':
    case 'ZodBranded':
    case 'ZodReadonly':
    case 'ZodCatch':
      return withDescription(def.innerType ? convert(def.innerType, depth + 1) : {});
    case 'ZodDefault': {
      const inner = def.innerType ? convert(def.innerType, depth + 1) : {};
      let defaultValue: unknown;
      try {
        defaultValue = def.defaultValue?.();
      } catch {
        defaultValue = undefined;
      }
      return withDescription(
        defaultValue === undefined || typeof defaultValue === 'function'
          ? inner
          : { ...inner, default: defaultValue },
      );
    }
    case 'ZodNullable': {
      const inner = def.innerType ? convert(def.innerType, depth + 1) : {};
      if (typeof inner.type === 'string') {
        return withDescription({ ...inner, type: [inner.type, 'null'] });
      }
      return withDescription({ anyOf: [inner, { type: 'null' }] });
    }
    case 'ZodEffects':
      return withDescription(def.schema ? convert(def.schema, depth + 1) : {});
    case 'ZodPipeline':
      return withDescription(def.in ? convert(def.in, depth + 1) : {});
    case 'ZodLazy':
      return withDescription(def.getter ? convert(def.getter(), depth + 1) : {});

    // Primitives
    case 'ZodString': {
      const schema: JsonSchema = { type: 'string' };
      applyChecks(schema, def, 'string');
      return withDescription(schema);
    }
    case 'ZodNumber': {
      const schema: JsonSchema = { type: 'number' };
      applyChecks(schema, def, 'number');
      return withDescription(schema);
    }
    case 'ZodBigInt':
      return withDescription({ type: 'integer' });
    case 'ZodBoolean':
      return withDescription({ type: 'boolean' });
    case 'ZodDate':
      return withDescription({ type: 'string', format: 'date-time' });
    case 'ZodNull':
      return withDescription({ type: 'null' });
    case 'ZodAny':
    case 'ZodUnknown':
      return withDescription({});

    // Enums and literals
    case 'ZodEnum': {
      const values = Array.isArray(def.values) ? def.values : [];
      return withDescription({ type: 'string', enum: values });
    }
    case 'ZodNativeEnum': {
      const raw = (def.values ?? {}) as Record<string, string | number>;
      // Numeric TS enums carry a reverse mapping (value -> name); drop it.
      const values = Object.entries(raw)
        .filter(([key]) => typeof raw[raw[key] as string] !== 'number')
        .map(([, value]) => value);
      const unique = Array.from(new Set(values));
      const allNumbers = unique.every((v) => typeof v === 'number');
      const allStrings = unique.every((v) => typeof v === 'string');
      return withDescription({
        ...(allNumbers ? { type: 'number' } : allStrings ? { type: 'string' } : {}),
        enum: unique,
      });
    }
    case 'ZodLiteral': {
      const value = def.value;
      const type =
        typeof value === 'string'
          ? 'string'
          : typeof value === 'number'
            ? 'number'
            : typeof value === 'boolean'
              ? 'boolean'
              : undefined;
      return withDescription({ ...(type ? { type } : {}), const: value });
    }

    // Composites
    case 'ZodArray': {
      const schema: JsonSchema = {
        type: 'array',
        items: def.type ? convert(def.type, depth + 1) : {},
      };
      const minLength = (def as { minLength?: { value: number } | null }).minLength;
      const maxLength = (def as { maxLength?: { value: number } | null }).maxLength;
      if (minLength) schema.minItems = minLength.value;
      if (maxLength) schema.maxItems = maxLength.value;
      return withDescription(schema);
    }
    case 'ZodTuple': {
      const items = (def.items ?? []).map((item) => convert(item, depth + 1));
      return withDescription({ type: 'array', items, minItems: items.length, maxItems: items.length });
    }
    case 'ZodSet':
      return withDescription({ type: 'array', uniqueItems: true });
    case 'ZodObject':
      return withDescription(objectToJsonSchema(field, depth));
    case 'ZodRecord':
    case 'ZodMap':
      return withDescription({
        type: 'object',
        additionalProperties: def.valueType ? convert(def.valueType, depth + 1) : {},
      });
    case 'ZodUnion':
    case 'ZodDiscriminatedUnion': {
      const options = def.options instanceof Map ? Array.from(def.options.values()) : def.options ?? [];
      return withDescription({ anyOf: options.map((option) => convert(option, depth + 1)) });
    }
    case 'ZodIntersection': {
      const left = (def as { left?: ZodLike }).left;
      const right = (def as { right?: ZodLike }).right;
      return withDescription({
        allOf: [left ? convert(left, depth + 1) : {}, right ? convert(right, depth + 1) : {}],
      });
    }
    default:
      return withDescription({});
  }
}

function objectToJsonSchema(field: ZodLike, depth: number): JsonObjectSchema {
  const def = field._def as ZodDef;
  const shape =
    typeof def.shape === 'function'
      ? def.shape()
      : ((field as { shape?: Record<string, ZodLike> }).shape ?? {});

  const properties: Record<string, JsonSchema> = {};
  const required: string[] = [];

  for (const [key, value] of Object.entries(shape)) {
    if (!isZodLike(value)) {
      properties[key] = {};
      continue;
    }
    properties[key] = convert(value, depth + 1);
    if (!isOptionalField(value)) {
      required.push(key);
    }
  }

  return {
    type: 'object',
    properties,
    ...(required.length > 0 ? { required } : {}),
  };
}

/**
 * Convert any zod 3 schema to a JSON Schema fragment. Unknown or unsupported
 * types come back as `{}` (any value).
 */
export function zodToJsonSchema(schema: unknown): JsonSchema {
  if (!isZodLike(schema)) return {};
  return convert(schema, 0);
}

/**
 * Describe an action's `paramsSchema` as a JSON Schema object, the shape that
 * MCP tool and LLM tool definitions expect.
 *
 * Wrapped object schemas (for example `z.object({...}).refine(...)` or
 * `.optional()`) are unwrapped. Anything that is not an object schema produces
 * an object schema with no declared properties.
 */
export function paramsSchemaToJsonSchema(schema: unknown): JsonObjectSchema {
  if (!isZodLike(schema)) return { type: 'object', properties: {} };

  let current: ZodLike | undefined = schema;
  for (let i = 0; current && i < MAX_DEPTH; i++) {
    const def: ZodDef = current._def as ZodDef;
    switch (def.typeName) {
      case 'ZodObject': {
        const converted = objectToJsonSchema(current, 0);
        return def.description ? { ...converted, description: def.description } : converted;
      }
      case 'ZodEffects':
        current = def.schema;
        break;
      case 'ZodPipeline':
        current = def.in;
        break;
      case 'ZodLazy':
        current = def.getter?.();
        break;
      case 'ZodOptional':
      case 'ZodNullable':
      case 'ZodDefault':
      case 'ZodBranded':
      case 'ZodReadonly':
      case 'ZodCatch':
        current = def.innerType;
        break;
      default:
        return { type: 'object', properties: {} };
    }
  }
  return { type: 'object', properties: {} };
}
