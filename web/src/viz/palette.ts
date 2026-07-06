/**
 * The fixed per-model color palette, used identically in every chart.
 *
 * The four study families are locked (design decision, Pedro): each maps to one
 * editorial hex plus a brighter variant for dark ("poster") skins. The mapping
 * is by model FAMILY, matched as a case-insensitive substring of the full model
 * id, so `deepseek/deepseek-v4-pro`, `openai/gpt-5.5`, etc. all resolve. A model
 * outside the table gets a deterministic fallback color by its list index, so an
 * unfamiliar roster still renders with stable, distinct colors. New known models
 * get a family appended here, centrally, exactly once.
 */

export interface ModelColor {
  name: string
  hex: string
  bright: string
}

/** The locked families, keyed by their short family name. */
export const MODEL_COLORS: Record<string, ModelColor> = {
  deepseek: { name: 'DeepSeek', hex: '#b3382c', bright: '#ff6a55' },
  opus: { name: 'Claude Opus', hex: '#c0761f', bright: '#f2a03d' },
  gemini: { name: 'Gemini', hex: '#3b5fa8', bright: '#7d9cff' },
  gpt: { name: 'GPT', hex: '#33756b', bright: '#3cc9a7' },
}

/**
 * Ordered family matchers: full model id (lowercased) → family key. Order
 * matters only where families could collide; here each substring is unique.
 * Opus is matched by either "opus" or "claude" since Anthropic ids carry both.
 */
const FAMILY_MATCHERS: { family: keyof typeof MODEL_COLORS; test: (id: string) => boolean }[] = [
  { family: 'deepseek', test: (id) => id.includes('deepseek') },
  { family: 'opus', test: (id) => id.includes('opus') || id.includes('claude') },
  { family: 'gemini', test: (id) => id.includes('gemini') },
  { family: 'gpt', test: (id) => id.includes('gpt') },
]

/**
 * Fallback colors for models outside the locked table. Eight editorial-distinct
 * hues; indexed by the model's position in the data's model list so the same
 * model in the same roster always gets the same color and no two of the first
 * eight collide.
 */
const FALLBACK = [
  '#6b6f76',
  '#8a5a8f',
  '#5a8f7a',
  '#8f7a5a',
  '#5a6f8f',
  '#8f5a5a',
  '#6f8f5a',
  '#7a5a8f',
]

/** Resolve a full model id to its locked family, or null if unknown. */
function familyOf(model: string): keyof typeof MODEL_COLORS | null {
  const id = model.toLowerCase()
  for (const { family, test } of FAMILY_MATCHERS) {
    if (test(id)) return family
  }
  return null
}

/** The chart (light-skin) color for a model; `index` drives the fallback. */
export function colorFor(model: string, index: number): string {
  const family = familyOf(model)
  return family ? MODEL_COLORS[family].hex : FALLBACK[index % FALLBACK.length]
}

/** The bright (dark-skin) color for a model; `index` drives the fallback. */
export function brightFor(model: string, index: number): string {
  const family = familyOf(model)
  return family ? MODEL_COLORS[family].bright : FALLBACK[index % FALLBACK.length]
}
