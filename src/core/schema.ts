import { z } from 'zod'

/** Open-ended argument bag passed to validators/metrics by name. */
const ArgsSchema = z.record(z.string(), z.unknown())

export const ModelRefSchema = z.object({
  id: z.string(),
  seed: z.int().optional(),
})

export const ConditionSchema = z.object({
  label: z.string(),
  /** Document content-hash references; may be empty. Content lives elsewhere. */
  documents: z.array(z.string()),
  systemPrompt: z.string().nullable(),
  prefix: z.string().nullable(),
  suffix: z.string().nullable(),
})

/**
 * Optional per-task overrides. Any field left absent falls back to the
 * experiment-level default. This lets a probe put more regens (variance
 * reduction) and a tuned temperature on the tasks carrying the hypothesis, and
 * fewer/neutral settings on control tasks — without any probe-specific engine
 * logic. Same numeric bounds as the experiment defaults.
 */
export const TaskOverridesSchema = z.object({
  regens: z.int().min(1).optional(),
  temperature: z.number().min(0).max(2).optional(),
  topP: z.number().min(0).max(1).optional(),
  seed: z.int().optional(),
})

export const TaskSchema = z.object({
  id: z.string(),
  category: z.string(),
  prompt: z.string(),
  position: z.int().nonnegative(),
  overrides: TaskOverridesSchema.optional(),
})

export const ParamsSchema = z.object({
  // 0 is a valid (common) temperature, so floor at 0 — not .positive().
  temperature: z.number().min(0).max(2),
  maxTokens: z.int().positive(),
  topP: z.number().min(0).max(1).optional(),
})

export const ValidatorRefSchema = z.object({
  rule: z.string(),
  args: ArgsSchema.optional(),
})

export const MetricRefSchema = z.object({
  module: z.string(),
  args: ArgsSchema.optional(),
})

export const ExperimentConfigSchema = z
  .object({
    name: z.string(),
    description: z.string(),
    models: z.array(ModelRefSchema).min(1),
    conditions: z.array(ConditionSchema).min(1),
    tasks: z.array(TaskSchema).min(1),
    regens: z.int().min(1),
    params: ParamsSchema,
    spendCeilingUsd: z.number().positive(),
    validators: z.array(ValidatorRefSchema),
    metrics: z.array(MetricRefSchema),
  })
  // Condition labels and task ids are used as identity keys when the matrix is
  // expanded and persisted (freeze resolves RunSpecs back to condition/task
  // rows by these). Duplicates would silently misattribute runs, so reject them
  // here — a clear validation error beats a downstream constraint failure.
  .superRefine((config, ctx) => {
    const dupeOf = (values: string[]): string | undefined => {
      const seen = new Set<string>()
      for (const v of values) {
        if (seen.has(v)) return v
        seen.add(v)
      }
      return undefined
    }
    const dupeLabel = dupeOf(config.conditions.map((c) => c.label))
    if (dupeLabel !== undefined) {
      ctx.addIssue({ code: 'custom', path: ['conditions'], message: `duplicate condition label: ${dupeLabel}` })
    }
    const dupeTaskId = dupeOf(config.tasks.map((t) => t.id))
    if (dupeTaskId !== undefined) {
      ctx.addIssue({ code: 'custom', path: ['tasks'], message: `duplicate task id: ${dupeTaskId}` })
    }
  })
