import type { SchemaChange } from "./diff-types.js";
import { sortKeys } from "./hash.js";
import type { JSONSchema } from "./types.js";

/**
 * Canonical JSON for structural comparison, independent of key order.
 *
 * @param value - Any JSON-compatible value.
 * @returns Stable string form.
 */
export function canonical(value: unknown): string {
  return JSON.stringify(sortKeys(value));
}

/**
 * Checks that a value is a schema object, not a boolean schema, null or other malformed input.
 *
 * @param value - Any value found where a schema is expected.
 * @returns True if the value is a plain object.
 */
function isSchemaObject(value: unknown): value is JSONSchema {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Checks whether a change in `required` is already reported by property-level changes.
 *
 * A name that enters or leaves `required` is reported through its property:
 * as an added or removed property, or as a requiredness change when the
 * property exists on both sides and the caller reports those.
 *
 * @param before - The old schema.
 * @param after - The new schema.
 * @param sharedCovered - Whether requiredness changes of properties present on both sides are reported.
 * @returns True if every difference in `required` has a reported change.
 */
function requiredExplained(before: JSONSchema, after: JSONSchema, sharedCovered: boolean): boolean {
  const beforeRequired = requiredOf(before);
  const afterRequired = requiredOf(after);
  const beforeProps = propertiesOf(before);
  const afterProps = propertiesOf(after);
  return [...beforeRequired, ...afterRequired].every((name) => {
    if (beforeRequired.has(name) === afterRequired.has(name)) return true;
    const inBefore = Object.hasOwn(beforeProps, name);
    const inAfter = Object.hasOwn(afterProps, name);
    return inBefore !== inAfter || (sharedCovered && inBefore && inAfter);
  });
}

/**
 * Reports every keyword that differs between two schemas and that no rule classified.
 *
 * The rules compare a fixed set of keywords. Checking per keyword, rather
 * than once per tool, means a classified change cannot hide an unclassified
 * one next to it (for example a new parameter description behind a newly
 * added optional parameter).
 *
 * @param toolName - The tool name.
 * @param path - Path of the schema being compared.
 * @param before - The old schema.
 * @param after - The new schema.
 * @param changes - The changes the rules already produced for this schema.
 * @param sharedRequiredCovered - Whether requiredness changes of shared properties are among `changes`.
 * @returns One warning per unexplained keyword.
 */
function unclassifiedKeywords(
  toolName: string,
  path: string,
  before: JSONSchema,
  after: JSONSchema,
  changes: SchemaChange[],
  sharedRequiredCovered = true,
): SchemaChange[] {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const result: SchemaChange[] = [];
  for (const key of keys) {
    if (canonical(before[key]) === canonical(after[key])) continue;
    const keyPath = `${path}.${key}`;
    const explained =
      key === "required"
        ? requiredExplained(before, after, sharedRequiredCovered)
        : changes.some(
            (c) =>
              c.path === keyPath ||
              c.path?.startsWith(`${keyPath}.`) === true ||
              // Only the type and enum rules report at the schema's own path; their id suffix
              // names the keyword. Restricted to those two so no other keyword can match by prefix.
              ((key === "type" || key === "enum") &&
                c.path === path &&
                c.id.slice(c.id.lastIndexOf(".") + 1).startsWith(key)),
          );
    if (explained) continue;
    result.push({
      id: `tool.${toolName}.${keyPath}.unclassified`,
      category: "tool",
      name: toolName,
      severity: "warning",
      type: "modified",
      message: `"${key}" changed at ${path} in ${toolName} in a way the diff engine does not classify`,
      path: keyPath,
      before: before[key],
      after: after[key],
    });
  }
  return result;
}

/**
 * Reads a schema's `properties` as a record, tolerating malformed input.
 *
 * @param schema - The schema.
 * @returns The properties record, empty when absent or not an object.
 */
function propertiesOf(schema: JSONSchema): Record<string, JSONSchema> {
  const props = schema.properties as unknown;
  return props !== null && typeof props === "object" && !Array.isArray(props)
    ? (props as Record<string, JSONSchema>)
    : {};
}

/**
 * Reads a schema's `required` list, tolerating malformed input.
 *
 * @param schema - The schema.
 * @returns The required property names, empty when absent or not an array.
 */
function requiredOf(schema: JSONSchema): Set<string> {
  const req = schema.required as unknown;
  return new Set(Array.isArray(req) ? req.filter((r): r is string => typeof r === "string") : []);
}

/**
 * Reads a schema's `enum` list, tolerating malformed input.
 *
 * @param schema - The schema.
 * @returns The enum values, or undefined when absent or not an array.
 */
function enumOf(schema: JSONSchema): unknown[] | undefined {
  const e = schema.enum as unknown;
  return Array.isArray(e) ? e : undefined;
}

/**
 * Normalizes a JSON Schema `type` field to an array of strings for comparison.
 *
 * @param type - The type value from a JSON Schema (string, array, or undefined).
 * @returns A sorted array of type strings.
 */
function normalizeType(type: unknown): string[] {
  if (type === undefined) return [];
  if (typeof type === "string") return [type];
  if (Array.isArray(type)) return [...type].sort();
  return [];
}

/**
 * Checks if type `b` is a strict widening of type `a` (all of `a`'s types are in `b`, but `b` has more).
 *
 * An empty array means no `type` keyword, which accepts every type.
 *
 * @param a - The original type array.
 * @param b - The new type array.
 * @returns True if `b` accepts strictly more than `a`.
 */
function isTypeWidened(a: string[], b: string[]): boolean {
  if (a.length === 0) return false;
  if (b.length === 0) return true;
  if (b.length <= a.length) return false;
  return a.every((t) => b.includes(t));
}

/**
 * Checks if type `b` is a strict narrowing of type `a` (all of `b`'s types are in `a`, but `a` has more).
 *
 * An empty array means no `type` keyword, which accepts every type.
 *
 * @param a - The original type array.
 * @param b - The new type array.
 * @returns True if `b` accepts strictly less than `a`.
 */
function isTypeNarrowed(a: string[], b: string[]): boolean {
  return isTypeWidened(b, a);
}

/**
 * Compares a numeric constraint and determines if it was made stricter or more lenient.
 * For "min" constraints, increasing is stricter. For "max" constraints, decreasing is stricter.
 *
 * @param beforeVal - The old constraint value.
 * @param afterVal - The new constraint value.
 * @param direction - Whether the constraint is a "min" or "max" type.
 * @returns "stricter" | "lenient" | null
 */
function compareConstraint(
  beforeVal: unknown,
  afterVal: unknown,
  direction: "min" | "max",
): "stricter" | "lenient" | null {
  if (beforeVal === afterVal) return null;
  if (typeof beforeVal !== "number" && typeof afterVal !== "number") return null;

  const before = typeof beforeVal === "number" ? beforeVal : undefined;
  const after = typeof afterVal === "number" ? afterVal : undefined;

  // Constraint added (was unset, now has a value)
  if (before === undefined && after !== undefined) return "stricter";
  // Constraint removed (had a value, now unset)
  if (before !== undefined && after === undefined) return "lenient";
  // Both are numbers — compare based on direction
  if (before === undefined || after === undefined) return null;

  const diff = after - before;
  if (diff === 0) return null;
  // For "min": higher = stricter; for "max": lower = stricter
  const isStricter = direction === "min" ? diff > 0 : diff < 0;
  return isStricter ? "stricter" : "lenient";
}

/** Constraint definitions for numeric JSON Schema keywords. */
const CONSTRAINT_KEYWORDS: Array<{ key: string; direction: "min" | "max"; label: string }> = [
  { key: "minimum", direction: "min", label: "minimum" },
  { key: "maximum", direction: "max", label: "maximum" },
  { key: "minLength", direction: "min", label: "minLength" },
  { key: "maxLength", direction: "max", label: "maxLength" },
  { key: "minItems", direction: "min", label: "minItems" },
  { key: "maxItems", direction: "max", label: "maxItems" },
];

/**
 * Detects type changes for a single property between two schema versions.
 *
 * @param toolName - The tool name.
 * @param propPath - The full property path.
 * @param prop - The property name.
 * @param beforeProp - The old property schema.
 * @param afterProp - The new property schema.
 * @returns Array of type-related schema changes.
 */
function diffPropertyType(
  toolName: string,
  propPath: string,
  prop: string,
  beforeProp: JSONSchema,
  afterProp: JSONSchema,
): SchemaChange[] {
  const beforeType = normalizeType(beforeProp.type);
  const afterType = normalizeType(afterProp.type);
  if (JSON.stringify(beforeType) === JSON.stringify(afterType)) return [];

  if (isTypeWidened(beforeType, afterType)) {
    return [
      {
        id: `tool.${toolName}.${propPath}.typeWidened`,
        category: "tool",
        name: toolName,
        severity: "safe",
        type: "modified",
        message: `Parameter "${prop}" type widened from ${beforeType.join(" | ")} to ${afterType.join(" | ") || "any"}`,
        path: propPath,
        before: beforeProp.type,
        after: afterProp.type,
      },
    ];
  }

  if (isTypeNarrowed(beforeType, afterType)) {
    return [
      {
        id: `tool.${toolName}.${propPath}.typeNarrowed`,
        category: "tool",
        name: toolName,
        severity: "breaking",
        type: "modified",
        message: `Parameter "${prop}" type narrowed from ${beforeType.join(" | ") || "any"} to ${afterType.join(" | ")}`,
        path: propPath,
        before: beforeProp.type,
        after: afterProp.type,
      },
    ];
  }

  return [
    {
      id: `tool.${toolName}.${propPath}.typeChanged`,
      category: "tool",
      name: toolName,
      severity: "breaking",
      type: "modified",
      message: `Parameter "${prop}" type changed from ${beforeType.join(" | ") || "unspecified"} to ${afterType.join(" | ") || "unspecified"}`,
      path: propPath,
      before: beforeProp.type,
      after: afterProp.type,
    },
  ];
}

/**
 * Detects enum value changes for a single property.
 *
 * @param toolName - The tool name.
 * @param propPath - The full property path.
 * @param prop - The property name.
 * @param beforeProp - The old property schema.
 * @param afterProp - The new property schema.
 * @returns Array of enum-related schema changes.
 */
function diffPropertyEnum(
  toolName: string,
  propPath: string,
  prop: string,
  beforeProp: JSONSchema,
  afterProp: JSONSchema,
): SchemaChange[] {
  const beforeEnum = enumOf(beforeProp);
  const afterEnum = enumOf(afterProp);
  if (!beforeEnum && !afterEnum) return [];
  if (!beforeEnum && afterEnum) {
    // Any value was accepted before; now only the listed ones are.
    return [
      {
        id: `tool.${toolName}.${propPath}.enumAdded`,
        category: "tool",
        name: toolName,
        severity: "breaking",
        type: "modified",
        message: `Parameter "${prop}" is now restricted to an enum in ${toolName}`,
        path: propPath,
        before: undefined,
        after: afterEnum,
      },
    ];
  }
  if (beforeEnum && !afterEnum) {
    return [
      {
        id: `tool.${toolName}.${propPath}.enumRemoved`,
        category: "tool",
        name: toolName,
        severity: "safe",
        type: "modified",
        message: `Parameter "${prop}" is no longer restricted to an enum in ${toolName}`,
        path: propPath,
        before: beforeEnum,
        after: undefined,
      },
    ];
  }
  if (!beforeEnum || !afterEnum) return [];

  const changes: SchemaChange[] = [];
  const beforeSet = new Set(beforeEnum.map((v) => JSON.stringify(v)));
  const afterSet = new Set(afterEnum.map((v) => JSON.stringify(v)));
  const removed = [...beforeSet].filter((v) => !afterSet.has(v));
  const added = [...afterSet].filter((v) => !beforeSet.has(v));

  if (removed.length > 0) {
    changes.push({
      id: `tool.${toolName}.${propPath}.enumValuesRemoved`,
      category: "tool",
      name: toolName,
      severity: "breaking",
      type: "modified",
      message: `Enum values removed from "${prop}": ${removed.map((v) => JSON.parse(v)).join(", ")}`,
      path: propPath,
      before: beforeEnum,
      after: afterEnum,
    });
  }
  if (added.length > 0) {
    changes.push({
      id: `tool.${toolName}.${propPath}.enumValuesAdded`,
      category: "tool",
      name: toolName,
      severity: "safe",
      type: "modified",
      message: `Enum values added to "${prop}": ${added.map((v) => JSON.parse(v)).join(", ")}`,
      path: propPath,
      before: beforeEnum,
      after: afterEnum,
    });
  }

  return changes;
}

/**
 * Detects metadata changes (description, default, format) for a single property.
 *
 * @param toolName - The tool name.
 * @param propPath - The full property path.
 * @param prop - The property name.
 * @param beforeProp - The old property schema.
 * @param afterProp - The new property schema.
 * @returns Array of metadata-related schema changes.
 */
function diffPropertyMetadata(
  toolName: string,
  propPath: string,
  prop: string,
  beforeProp: JSONSchema,
  afterProp: JSONSchema,
): SchemaChange[] {
  const changes: SchemaChange[] = [];

  // Added and removed descriptions count too: a new description is new text for the model.
  if (beforeProp.description !== afterProp.description) {
    changes.push({
      id: `tool.${toolName}.${propPath}.descriptionChanged`,
      category: "tool",
      name: toolName,
      severity: "warning",
      type: "modified",
      message: `Parameter "${prop}" description changed in ${toolName}`,
      path: `${propPath}.description`,
      before: beforeProp.description,
      after: afterProp.description,
    });
  }

  if (JSON.stringify(beforeProp.default) !== JSON.stringify(afterProp.default)) {
    changes.push({
      id: `tool.${toolName}.${propPath}.defaultChanged`,
      category: "tool",
      name: toolName,
      severity: "warning",
      type: "modified",
      message: `Parameter "${prop}" default changed in ${toolName}`,
      path: `${propPath}.default`,
      before: beforeProp.default,
      after: afterProp.default,
    });
  }

  if (beforeProp.format !== afterProp.format) {
    // A format is an input constraint: adding or changing one rejects values
    // that were accepted before; removing one accepts more.
    const removed = afterProp.format === undefined;
    changes.push({
      id: `tool.${toolName}.${propPath}.${removed ? "formatRemoved" : "formatChanged"}`,
      category: "tool",
      name: toolName,
      severity: removed ? "safe" : "breaking",
      type: "modified",
      message: removed
        ? `Parameter "${prop}" format "${beforeProp.format}" was removed`
        : beforeProp.format
          ? `Parameter "${prop}" format changed from "${beforeProp.format}" to "${afterProp.format}"`
          : `Parameter "${prop}" format "${afterProp.format}" was added`,
      path: `${propPath}.format`,
      before: beforeProp.format,
      after: afterProp.format,
    });
  }

  return changes;
}

/**
 * Detects numeric constraint changes for a single property.
 *
 * @param toolName - The tool name.
 * @param propPath - The full property path.
 * @param prop - The property name.
 * @param beforeProp - The old property schema.
 * @param afterProp - The new property schema.
 * @returns Array of constraint-related schema changes.
 */
function diffPropertyConstraints(
  toolName: string,
  propPath: string,
  prop: string,
  beforeProp: JSONSchema,
  afterProp: JSONSchema,
): SchemaChange[] {
  const changes: SchemaChange[] = [];

  for (const { key, direction, label } of CONSTRAINT_KEYWORDS) {
    const result = compareConstraint(beforeProp[key], afterProp[key], direction);
    if (result === "stricter") {
      changes.push({
        id: `tool.${toolName}.${propPath}.${key}Stricter`,
        category: "tool",
        name: toolName,
        severity: "breaking",
        type: "modified",
        message: `Parameter "${prop}" ${label} made stricter in ${toolName}`,
        path: `${propPath}.${key}`,
        before: beforeProp[key],
        after: afterProp[key],
      });
    } else if (result === "lenient") {
      changes.push({
        id: `tool.${toolName}.${propPath}.${key}Lenient`,
        category: "tool",
        name: toolName,
        severity: "safe",
        type: "modified",
        message: `Parameter "${prop}" ${label} made more lenient in ${toolName}`,
        path: `${propPath}.${key}`,
        before: beforeProp[key],
        after: afterProp[key],
      });
    }
  }

  return changes;
}

/**
 * Detects value-restricting keyword changes (`pattern`, `const`) for a single property.
 *
 * Adding or changing one rejects inputs that were valid before, so it is
 * breaking; removing one is safe.
 *
 * @param toolName - The tool name.
 * @param propPath - The full property path.
 * @param prop - The property name.
 * @param beforeProp - The old property schema.
 * @param afterProp - The new property schema.
 * @returns Array of restriction-related schema changes.
 */
function diffPropertyRestrictions(
  toolName: string,
  propPath: string,
  prop: string,
  beforeProp: JSONSchema,
  afterProp: JSONSchema,
): SchemaChange[] {
  const changes: SchemaChange[] = [];

  for (const key of ["pattern", "const"] as const) {
    const before = beforeProp[key];
    const after = afterProp[key];
    if (JSON.stringify(before) === JSON.stringify(after)) continue;
    const removed = after === undefined;
    const added = before === undefined;
    const suffix = removed ? "Removed" : added ? "Added" : "Changed";
    changes.push({
      id: `tool.${toolName}.${propPath}.${key}${suffix}`,
      category: "tool",
      name: toolName,
      severity: removed ? "safe" : "breaking",
      type: "modified",
      message: `Parameter "${prop}" ${key} was ${suffix.toLowerCase()} in ${toolName}`,
      path: `${propPath}.${key}`,
      before,
      after,
    });
  }

  return changes;
}

/**
 * Detects array `items` changes for a single property.
 *
 * Constraining items where none were constrained, or changing or narrowing
 * their type, rejects element values that were valid before (breaking);
 * removing or widening is safe.
 *
 * @param toolName - The tool name.
 * @param propPath - The full property path.
 * @param prop - The property name.
 * @param beforeProp - The old property schema.
 * @param afterProp - The new property schema.
 * @param schemaKind - "inputSchema" or "outputSchema".
 * @returns Array of items-related schema changes.
 */
function diffPropertyItems(
  toolName: string,
  propPath: string,
  prop: string,
  beforeProp: JSONSchema,
  afterProp: JSONSchema,
  schemaKind: "inputSchema" | "outputSchema",
): SchemaChange[] {
  const beforeItems = beforeProp["items"] as JSONSchema | undefined;
  const afterItems = afterProp["items"] as JSONSchema | undefined;
  const itemsPath = `${propPath}.items`;

  if (beforeItems === undefined && afterItems !== undefined) {
    return [
      {
        id: `tool.${toolName}.${propPath}.itemsAdded`,
        category: "tool",
        name: toolName,
        severity: "breaking",
        type: "modified",
        message: `Parameter "${prop}" array items are now constrained in ${toolName}`,
        path: itemsPath,
        before: undefined,
        after: afterItems,
      },
    ];
  }
  if (beforeItems !== undefined && afterItems === undefined) {
    return [
      {
        id: `tool.${toolName}.${propPath}.itemsRemoved`,
        category: "tool",
        name: toolName,
        severity: "safe",
        type: "modified",
        message: `Parameter "${prop}" array items are no longer constrained in ${toolName}`,
        path: itemsPath,
        before: beforeItems,
        after: undefined,
      },
    ];
  }
  if (beforeItems === undefined || afterItems === undefined) return [];
  // Boolean and tuple forms have no rules; the caller reports them as unclassified.
  if (!isSchemaObject(beforeItems) || !isSchemaObject(afterItems)) return [];
  // Elements are schemas like any other, so an array of objects gets the same rules as a parameter.
  return diffSubschema(toolName, itemsPath, `${prop}[]`, beforeItems, afterItems, schemaKind);
}

/**
 * Applies every keyword rule to one schema: a property, or the `items` of an array.
 *
 * @param toolName - The tool name.
 * @param path - The full path of the schema.
 * @param label - The name shown in messages (the property name, or `name[]` for items).
 * @param before - The old schema.
 * @param after - The new schema.
 * @param schemaKind - "inputSchema" or "outputSchema".
 * @returns Array of detected schema changes, exhaustive for this schema.
 */
function diffSubschema(
  toolName: string,
  path: string,
  label: string,
  before: JSONSchema,
  after: JSONSchema,
  schemaKind: "inputSchema" | "outputSchema",
): SchemaChange[] {
  const changes: SchemaChange[] = [
    ...diffPropertyType(toolName, path, label, before, after),
    ...diffPropertyEnum(toolName, path, label, before, after),
    ...diffPropertyMetadata(toolName, path, label, before, after),
    ...diffPropertyConstraints(toolName, path, label, before, after),
    ...diffPropertyRestrictions(toolName, path, label, before, after),
    ...diffPropertyItems(toolName, path, label, before, after, schemaKind),
    // Nested properties, `required` and `additionalProperties`, whatever the `type` says.
    ...diffStructure(toolName, before, after, schemaKind, path),
  ];
  changes.push(...unclassifiedKeywords(toolName, path, before, after, changes));
  return changes;
}

/**
 * Detects all modifications to a single property that exists in both schemas.
 *
 * @param toolName - The tool name.
 * @param prop - The property name.
 * @param basePath - The base path prefix.
 * @param beforeProp - The old property schema.
 * @param afterProp - The new property schema.
 * @param beforeRequired - Set of required properties in the old schema.
 * @param afterRequired - Set of required properties in the new schema.
 * @param schemaKind - "inputSchema" or "outputSchema".
 * @returns Array of detected schema changes for this property.
 */
function diffPropertyModifications(
  toolName: string,
  prop: string,
  basePath: string,
  beforeProp: JSONSchema,
  afterProp: JSONSchema,
  beforeRequired: Set<string>,
  afterRequired: Set<string>,
  schemaKind: "inputSchema" | "outputSchema",
): SchemaChange[] {
  const changes: SchemaChange[] = [];
  const propPath = `${basePath}.properties.${prop}`;

  // Requiredness changed
  const wasBefore = beforeRequired.has(prop);
  const isAfter = afterRequired.has(prop);
  if (!wasBefore && isAfter) {
    changes.push({
      id: `tool.${toolName}.${propPath}.requiredAdded`,
      category: "tool",
      name: toolName,
      severity: "breaking",
      type: "modified",
      message: `Parameter "${prop}" in ${toolName} became required`,
      path: propPath,
      before: "optional",
      after: "required",
    });
  } else if (wasBefore && !isAfter) {
    changes.push({
      id: `tool.${toolName}.${propPath}.requiredRemoved`,
      category: "tool",
      name: toolName,
      severity: "warning",
      type: "modified",
      message: `Parameter "${prop}" in ${toolName} is no longer required`,
      path: propPath,
      before: "required",
      after: "optional",
    });
  }

  return [
    ...changes,
    ...diffSubschema(toolName, propPath, prop, beforeProp, afterProp, schemaKind),
  ];
}

/**
 * Detects additionalProperties changes between two schemas.
 *
 * @param toolName - The tool name.
 * @param basePath - The base path prefix.
 * @param beforeSchema - The old schema.
 * @param afterSchema - The new schema.
 * @returns Array of additionalProperties-related changes.
 */
function diffAdditionalProperties(
  toolName: string,
  basePath: string,
  beforeSchema: JSONSchema,
  afterSchema: JSONSchema,
): SchemaChange[] {
  const beforeAdditional = beforeSchema.additionalProperties;
  const afterAdditional = afterSchema.additionalProperties;
  if (beforeAdditional === afterAdditional) return [];

  if (afterAdditional === false && (beforeAdditional === true || beforeAdditional === undefined)) {
    return [
      {
        id: `tool.${toolName}.${basePath}.additionalProperties.restricted`,
        category: "tool",
        name: toolName,
        severity: "breaking",
        type: "modified",
        message: `additionalProperties changed to false in ${toolName} ${basePath}`,
        path: `${basePath}.additionalProperties`,
        before: beforeAdditional ?? true,
        after: false,
      },
    ];
  }

  if ((afterAdditional === true || afterAdditional === undefined) && beforeAdditional === false) {
    return [
      {
        id: `tool.${toolName}.${basePath}.additionalProperties.relaxed`,
        category: "tool",
        name: toolName,
        severity: "safe",
        type: "modified",
        message: `additionalProperties changed to allowed in ${toolName} ${basePath}`,
        path: `${basePath}.additionalProperties`,
        before: false,
        after: afterAdditional ?? true,
      },
    ];
  }

  return [];
}

/**
 * Detects parameters that were added in the new schema.
 *
 * @param toolName - The tool name.
 * @param basePath - The base path prefix.
 * @param afterProps - The new schema properties.
 * @param beforePropNames - Set of property names in the old schema.
 * @param afterRequired - Set of required properties in the new schema.
 * @returns Array of added-parameter changes.
 */
function diffAddedProperties(
  toolName: string,
  basePath: string,
  afterProps: Record<string, JSONSchema>,
  beforePropNames: Set<string>,
  afterRequired: Set<string>,
): SchemaChange[] {
  const changes: SchemaChange[] = [];
  for (const prop of Object.keys(afterProps)) {
    if (beforePropNames.has(prop)) continue;
    const isRequired = afterRequired.has(prop);
    changes.push({
      id: `tool.${toolName}.${basePath}.${prop}.added`,
      category: "tool",
      name: toolName,
      severity: isRequired ? "breaking" : "safe",
      type: "added",
      message: isRequired
        ? `Required parameter "${prop}" was added to ${toolName}`
        : `Optional parameter "${prop}" was added to ${toolName}`,
      path: `${basePath}.properties.${prop}`,
      after: afterProps[prop],
    });
  }
  return changes;
}

/**
 * Detects parameters that were removed from the old schema.
 *
 * @param toolName - The tool name.
 * @param basePath - The base path prefix.
 * @param beforeProps - The old schema properties.
 * @param afterPropNames - Set of property names in the new schema.
 * @param beforeRequired - Set of required properties in the old schema.
 * @returns Array of removed-parameter changes.
 */
function diffRemovedProperties(
  toolName: string,
  basePath: string,
  beforeProps: Record<string, JSONSchema>,
  afterPropNames: Set<string>,
  beforeRequired: Set<string>,
): SchemaChange[] {
  const changes: SchemaChange[] = [];
  for (const prop of Object.keys(beforeProps)) {
    if (afterPropNames.has(prop)) continue;
    const wasRequired = beforeRequired.has(prop);
    changes.push({
      id: `tool.${toolName}.${basePath}.${prop}.removed`,
      category: "tool",
      name: toolName,
      severity: wasRequired ? "warning" : "warning",
      type: "removed",
      message: wasRequired
        ? `Required parameter "${prop}" was removed from ${toolName}`
        : `Optional parameter "${prop}" was removed from ${toolName}`,
      path: `${basePath}.properties.${prop}`,
      before: beforeProps[prop],
    });
  }
  return changes;
}

/**
 * Diffs two JSON Schemas for a single tool's input or output and produces SchemaChange entries.
 *
 * Exhaustive: every keyword that differs is either classified by a rule or
 * reported as an unclassified warning.
 *
 * @param toolName - The tool name (for change IDs and messages).
 * @param beforeSchema - The old schema.
 * @param afterSchema - The new schema.
 * @param schemaKind - "inputSchema" or "outputSchema".
 * @param basePath - The base path prefix for nested recursion.
 * @returns Array of detected schema changes.
 */
export function diffSchemas(
  toolName: string,
  beforeSchema: JSONSchema,
  afterSchema: JSONSchema,
  schemaKind: "inputSchema" | "outputSchema",
  basePath: string = schemaKind,
): SchemaChange[] {
  const changes = diffStructure(toolName, beforeSchema, afterSchema, schemaKind, basePath);
  changes.push(...unclassifiedKeywords(toolName, basePath, beforeSchema, afterSchema, changes));
  return changes;
}

/**
 * Diffs the object structure of two schemas: properties, `required` and `additionalProperties`.
 *
 * @param toolName - The tool name (for change IDs and messages).
 * @param beforeSchema - The old schema.
 * @param afterSchema - The new schema.
 * @param schemaKind - "inputSchema" or "outputSchema".
 * @param basePath - The path of the schema being compared.
 * @returns Array of detected schema changes.
 */
function diffStructure(
  toolName: string,
  beforeSchema: JSONSchema,
  afterSchema: JSONSchema,
  schemaKind: "inputSchema" | "outputSchema",
  basePath: string,
): SchemaChange[] {
  const beforeProps = propertiesOf(beforeSchema);
  const afterProps = propertiesOf(afterSchema);
  const beforeRequired = requiredOf(beforeSchema);
  const afterRequired = requiredOf(afterSchema);
  const beforePropNames = new Set(Object.keys(beforeProps));
  const afterPropNames = new Set(Object.keys(afterProps));

  const changes: SchemaChange[] = [
    ...diffAddedProperties(toolName, basePath, afterProps, beforePropNames, afterRequired),
    ...diffRemovedProperties(toolName, basePath, beforeProps, afterPropNames, beforeRequired),
  ];

  // Parameter modifications (present in both)
  for (const prop of Object.keys(beforeProps)) {
    if (!afterPropNames.has(prop)) continue;
    const beforeProp: unknown = beforeProps[prop];
    const afterProp: unknown = afterProps[prop];
    if (!isSchemaObject(beforeProp) || !isSchemaObject(afterProp)) {
      // Boolean schemas and malformed values have no rules, but a difference must still show.
      if (canonical(beforeProp) !== canonical(afterProp)) {
        changes.push({
          id: `tool.${toolName}.${basePath}.properties.${prop}.unclassified`,
          category: "tool",
          name: toolName,
          severity: "warning",
          type: "modified",
          message: `Parameter "${prop}" changed in ${toolName} in a way the diff engine does not classify`,
          path: `${basePath}.properties.${prop}`,
          before: beforeProp,
          after: afterProp,
        });
      }
      continue;
    }
    changes.push(
      ...diffPropertyModifications(
        toolName,
        prop,
        basePath,
        beforeProp,
        afterProp,
        beforeRequired,
        afterRequired,
        schemaKind,
      ),
    );
  }

  changes.push(...diffAdditionalProperties(toolName, basePath, beforeSchema, afterSchema));

  return changes;
}

/**
 * Diffs the output schema changes between two tool versions.
 *
 * @param toolName - The tool name.
 * @param beforeOutput - The old output schema (may be undefined).
 * @param afterOutput - The new output schema (may be undefined).
 * @returns Array of detected output schema changes.
 */
export function diffOutputSchema(
  toolName: string,
  beforeOutput: JSONSchema | undefined,
  afterOutput: JSONSchema | undefined,
): SchemaChange[] {
  // Output schema added
  if (beforeOutput === undefined && afterOutput !== undefined) {
    return [
      {
        id: `tool.${toolName}.outputSchema.added`,
        category: "tool",
        name: toolName,
        severity: "safe",
        type: "added",
        message: `Output schema added to ${toolName}`,
        path: "outputSchema",
        after: afterOutput,
      },
    ];
  }

  // Output schema removed
  if (beforeOutput !== undefined && afterOutput === undefined) {
    return [
      {
        id: `tool.${toolName}.outputSchema.removed`,
        category: "tool",
        name: toolName,
        severity: "breaking",
        type: "removed",
        message: `Output schema removed from ${toolName}`,
        path: "outputSchema",
        before: beforeOutput,
      },
    ];
  }

  // Both exist — diff the schemas
  if (beforeOutput === undefined || afterOutput === undefined) return [];

  return diffOutputSchemaFields(toolName, beforeOutput, afterOutput);
}

/**
 * Detects output fields that were added in the new schema.
 *
 * @param toolName - The tool name.
 * @param afterProps - The new output properties.
 * @param beforeProps - The old output properties.
 * @param afterRequired - Set of required properties in the new schema.
 * @returns Array of added-field changes.
 */
function diffAddedOutputFields(
  toolName: string,
  afterProps: Record<string, JSONSchema>,
  beforeProps: Record<string, JSONSchema>,
  afterRequired: Set<string>,
): SchemaChange[] {
  const changes: SchemaChange[] = [];
  for (const prop of Object.keys(afterProps)) {
    if (prop in beforeProps) continue;
    changes.push({
      id: `tool.${toolName}.outputSchema.${prop}.added`,
      category: "tool",
      name: toolName,
      severity: afterRequired.has(prop) ? "warning" : "safe",
      type: "added",
      message: afterRequired.has(prop)
        ? `Required output field "${prop}" added to ${toolName}`
        : `Optional output field "${prop}" added to ${toolName}`,
      path: `outputSchema.properties.${prop}`,
      after: afterProps[prop],
    });
  }
  return changes;
}

/**
 * Detects output fields that were removed from the old schema.
 *
 * @param toolName - The tool name.
 * @param beforeProps - The old output properties.
 * @param afterProps - The new output properties.
 * @param beforeRequired - Set of required properties in the old schema.
 * @returns Array of removed-field changes.
 */
function diffRemovedOutputFields(
  toolName: string,
  beforeProps: Record<string, JSONSchema>,
  afterProps: Record<string, JSONSchema>,
  beforeRequired: Set<string>,
): SchemaChange[] {
  const changes: SchemaChange[] = [];
  for (const prop of Object.keys(beforeProps)) {
    if (prop in afterProps) continue;
    changes.push({
      id: `tool.${toolName}.outputSchema.${prop}.removed`,
      category: "tool",
      name: toolName,
      severity: beforeRequired.has(prop) ? "breaking" : "warning",
      type: "removed",
      message: beforeRequired.has(prop)
        ? `Required output field "${prop}" removed from ${toolName}`
        : `Optional output field "${prop}" removed from ${toolName}`,
      path: `outputSchema.properties.${prop}`,
      before: beforeProps[prop],
    });
  }
  return changes;
}

/**
 * Detects output field type changes between two schemas.
 *
 * @param toolName - The tool name.
 * @param beforeProps - The old output properties.
 * @param afterProps - The new output properties.
 * @returns Array of type-changed field changes.
 */
function diffModifiedOutputFields(
  toolName: string,
  beforeProps: Record<string, JSONSchema>,
  afterProps: Record<string, JSONSchema>,
): SchemaChange[] {
  const changes: SchemaChange[] = [];
  for (const prop of Object.keys(beforeProps)) {
    if (!(prop in afterProps)) continue;
    const bProp: unknown = beforeProps[prop];
    const aProp: unknown = afterProps[prop];
    const bothSchemas = isSchemaObject(bProp) && isSchemaObject(aProp);
    const bType = normalizeType(isSchemaObject(bProp) ? bProp.type : undefined);
    const aType = normalizeType(isSchemaObject(aProp) ? aProp.type : undefined);
    if (bothSchemas && JSON.stringify(bType) !== JSON.stringify(aType)) {
      changes.push({
        id: `tool.${toolName}.outputSchema.${prop}.typeChanged`,
        category: "tool",
        name: toolName,
        severity: "breaking",
        type: "modified",
        message: `Output field "${prop}" type changed in ${toolName}`,
        path: `outputSchema.properties.${prop}`,
        before: bProp.type,
        after: aProp.type,
      });
    }
    // Checked apart from the type, so a type change cannot hide another change on the field.
    const rest = (schema: unknown) =>
      isSchemaObject(schema) ? canonical({ ...schema, type: undefined }) : canonical(schema);
    if (rest(bProp) !== rest(aProp)) {
      changes.push({
        id: `tool.${toolName}.outputSchema.${prop}.unclassified`,
        category: "tool",
        name: toolName,
        severity: "warning",
        type: "modified",
        message: `Output field "${prop}" changed in ${toolName} in a way the diff engine does not classify`,
        path: `outputSchema.properties.${prop}`,
        before: bProp,
        after: aProp,
      });
    }
  }
  return changes;
}

/**
 * Diffs individual fields within two existing output schemas.
 *
 * @param toolName - The tool name.
 * @param beforeOutput - The old output schema.
 * @param afterOutput - The new output schema.
 * @returns Array of field-level output schema changes.
 */
function diffOutputSchemaFields(
  toolName: string,
  beforeOutput: JSONSchema,
  afterOutput: JSONSchema,
): SchemaChange[] {
  const beforeProps = propertiesOf(beforeOutput);
  const afterProps = propertiesOf(afterOutput);
  const beforeRequired = requiredOf(beforeOutput);
  const afterRequired = requiredOf(afterOutput);

  const changes = [
    ...diffAddedOutputFields(toolName, afterProps, beforeProps, afterRequired),
    ...diffRemovedOutputFields(toolName, beforeProps, afterProps, beforeRequired),
    ...diffModifiedOutputFields(toolName, beforeProps, afterProps),
  ];
  // Requiredness changes of fields present on both sides have no rule here, so they are not covered.
  changes.push(
    ...unclassifiedKeywords(toolName, "outputSchema", beforeOutput, afterOutput, changes, false),
  );
  return changes;
}
