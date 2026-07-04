import type {
  ProbeDraft,
  DerivedConfig,
  ConfigCondition,
  ConfigTask,
  ConfigTaskOverrides,
} from './types'

/** '' -> null, otherwise the trimmed-as-authored value. */
function nullIfEmpty(value: string): string | null {
  return value === '' ? null : value
}

/**
 * Parse a regens override string. Returns a positive integer or undefined when
 * the field is empty or not a valid integer >= 1.
 */
function parseRegensOverride(raw: string): number | undefined {
  if (raw.trim() === '') return undefined
  const n = Number(raw)
  if (!Number.isInteger(n) || n < 1) return undefined
  return n
}

/**
 * Pure mapping from the UI-friendly authoring draft to the config shape the
 * server consumes. No React, no side effects — safe to unit-test directly.
 */
export function deriveConfig(draft: ProbeDraft): DerivedConfig {
  const models = draft.models
    .filter((m) => m.selected)
    .map((m) => ({ id: m.id }))

  const conditions: ConfigCondition[] = draft.conditions.map((c) => ({
    label: c.label,
    documents: c.documents,
    systemPrompt: nullIfEmpty(c.systemPrompt),
    prefix: nullIfEmpty(c.prefix),
    suffix: nullIfEmpty(c.suffix),
  }))

  const tasks: ConfigTask[] = draft.tasks.map((t, index) => {
    const task: ConfigTask = {
      id: t.taskId,
      category: t.category || 'general',
      prompt: t.prompt,
      position: index,
    }

    if (t.proximity !== '') {
      task.thematicProximity = t.proximity
    }

    const regens = parseRegensOverride(t.regensOverride)
    if (regens !== undefined) {
      const overrides: ConfigTaskOverrides = { regens }
      task.overrides = overrides
    }

    return task
  })

  return {
    name: draft.name,
    description: draft.description,
    models,
    conditions,
    tasks,
    regens: draft.regens,
    params: {
      temperature: draft.temperature,
      maxTokens: draft.maxTokens,
    },
    spendCeilingUsd: draft.spendCeilingUsd,
    validators: [],
    metrics: [],
  }
}
