import { readFileSync, appendFileSync } from 'node:fs';

const fn = `
// ── Google Schema Converter ──────────────────────────────
function convertToGoogleSchema(schema: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  if (schema.type && typeof schema.type === 'string') {
    result.type = schema.type.toUpperCase();
  }
  if (schema.properties && typeof schema.properties === 'object') {
    const props = schema.properties as Record<string, Record<string, unknown>>;
    const convertedProps: Record<string, Record<string, unknown>> = {};
    for (const [key, prop] of Object.entries(props)) {
      const cp: Record<string, unknown> = {};
      if (prop.type && typeof prop.type === 'string') cp.type = prop.type.toUpperCase();
      if (prop.description) cp.description = prop.description;
      if (prop.enum) cp.enum = prop.enum;
      convertedProps[key] = cp;
    }
    result.properties = convertedProps;
  }
  if (schema.required && Array.isArray(schema.required)) {
    result.required = schema.required;
  } else if (schema.properties && typeof schema.properties === 'object') {
    const props = schema.properties as Record<string, Record<string, unknown>>;
    const required: string[] = [];
    for (const [key, prop] of Object.entries(props)) {
      if (prop.required === true) required.push(key);
    }
    if (required.length > 0) result.required = required;
  }
  return result;
}
`;

appendFileSync('src/providers/google/index.ts', fn);
console.log('Done');
