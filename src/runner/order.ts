/**
 * Deterministic, seeded randomization of run order (Task 7).
 *
 * Methodology guarantee: experiment runs are executed in a RANDOMIZED order so
 * that no condition or model is systematically first. A uniform shuffle already
 * interleaves conditions and models (they will not stay clustered), so no
 * special stratified interleave is needed — a seeded uniform shuffle is the
 * honest, correct approach.
 *
 * The randomization is DETERMINISTIC given a seed (in practice derived from the
 * config hash via {@link seedFromString}), so the recorded order is fully
 * reproducible: same input + same seed → identical output.
 *
 * This module is pure ordering. It does NOT assign execution_order integers and
 * does NOT persist anything (that is Task 8).
 */

/**
 * mulberry32 — a tiny, well-known, deterministic 32-bit PRNG.
 *
 * Returns a generator producing floats in [0, 1). Given the same seed it always
 * yields the same sequence.
 */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Derive a numeric uint32 seed from a string (e.g. the config hash, a hex
 * string). Uses FNV-1a, a simple deterministic hash. The `>>> 0` at the end
 * forces an unsigned 32-bit integer.
 */
export function seedFromString(s: string): number {
  let hash = 0x811c9dc5 // FNV offset basis
  for (let i = 0; i < s.length; i++) {
    hash ^= s.charCodeAt(i)
    // FNV prime multiply, kept in 32-bit range via Math.imul.
    hash = Math.imul(hash, 0x01000193)
  }
  return hash >>> 0
}

/**
 * Return a NEW array that is a uniform random permutation of `specs`, shuffled
 * with the Fisher–Yates algorithm driven by mulberry32(seed).
 *
 * Deterministic: same specs + same seed → identical order.
 * Pure: does not mutate the input array or its elements.
 */
export function orderRuns<T>(specs: T[], seed: number): T[] {
  const out = specs.slice()
  const rand = mulberry32(seed)
  // Fisher–Yates: iterate high → low, pick j in [0, i], swap.
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    const tmp = out[i]
    out[i] = out[j]
    out[j] = tmp
  }
  return out
}
