import { createHash } from 'node:crypto'

/**
 * Serialize a JSON-serializable value to a deterministic canonical string:
 * object keys are sorted lexicographically at every level, arrays keep their
 * order, and primitives are serialized as JSON.
 *
 * Assumes the input is JSON-serializable (no functions, undefined, Dates,
 * Maps, Sets, etc.) — it hashes validated config objects.
 */
function canonicalize(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    // Primitive: string, number, boolean, or null.
    return JSON.stringify(value)
  }

  if (Array.isArray(value)) {
    // Arrays are ordered — preserve position, canonicalize each element.
    return '[' + value.map(canonicalize).join(',') + ']'
  }

  // Plain object: emit keys in lexicographic order for a stable fingerprint.
  const record = value as Record<string, unknown>
  const keys = Object.keys(record).sort()
  const entries = keys.map((key) => JSON.stringify(key) + ':' + canonicalize(record[key]))
  return '{' + entries.join(',') + '}'
}

/**
 * Produce a stable sha256 fingerprint of a JSON-serializable config value.
 * The same config with keys in a different order hashes identically; any
 * value change (including array reordering) changes the hash.
 */
export function canonicalHash(value: unknown): string {
  return createHash('sha256').update(canonicalize(value)).digest('hex')
}
