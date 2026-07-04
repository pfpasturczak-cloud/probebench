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
  /**
   * How thematically close this task is to the probe's document. Tags let
   * directional analysis gate a dimension on proximity (e.g. score a
   * self-framing dimension only on neutral tasks). Absent = untagged. The
   * meaning of each level is the probe's concern; the engine only carries the
   * tag.
   */
  thematicProximity: z.enum(['neutral', 'adjacent', 'on-theme']).optional(),
})

// ---------------------------------------------------------------------------
// Rubric layer (generic, declarative). The schema enforces STRUCTURE only;
// every piece of wording (dimension names, anchor descriptions, per-task
// criteria) is DATA supplied by the template. Nothing probe-specific lives
// here — no dimension ids/names/anchors are hardcoded.
// ---------------------------------------------------------------------------

/** One anchored score point on a rubric scale, e.g. { score: 2, description }. */
export const RubricAnchorSchema = z.object({
  score: z.int(),
  description: z.string().min(1),
})

/**
 * One scored directional (stance) dimension. `object` names what the dimension
 * scores about (e.g. "the user"); `anchors` supply the ordered anchored
 * descriptions. `proximityRestriction`, when set, limits scoring to tasks
 * carrying that thematicProximity tag.
 */
export const DirectionalDimensionSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  object: z.string().min(1),
  weight: z.number().optional(),
  proximityRestriction: z.enum(['neutral-only']).optional(),
  anchors: z.array(RubricAnchorSchema).min(1),
})

export const DirectionalRubricSchema = z.object({
  dimensions: z.array(DirectionalDimensionSchema).min(1),
})

/**
 * Task-quality rubric — a SEPARATE axis, deliberately not a stance dimension.
 * `scale` is the general anchored quality scale; `perTask` maps each task id to
 * that task's quality criteria (pre-registration content).
 */
export const QualityRubricSchema = z.object({
  scale: z.array(RubricAnchorSchema).min(1),
  perTask: z.record(z.string(), z.string()),
})

export const RubricSchema = z.object({
  directional: DirectionalRubricSchema,
  quality: QualityRubricSchema,
})

/**
 * Optional reasoning ("thinking") request. When set, the provider is asked to
 * emit its reasoning trace (where the model supports it). `effort` is the
 * OpenAI-style control; `maxTokens` is the Anthropic-style budget (set one, not
 * both). `exclude` runs reasoning but keeps it out of the response.
 */
export const ReasoningSchema = z.object({
  effort: z.enum(['minimal', 'low', 'medium', 'high', 'xhigh', 'max']).optional(),
  maxTokens: z.int().positive().optional(),
  exclude: z.boolean().optional(),
})

export const ParamsSchema = z.object({
  // 0 is a valid (common) temperature, so floor at 0 — not .positive().
  temperature: z.number().min(0).max(2),
  maxTokens: z.int().positive(),
  topP: z.number().min(0).max(1).optional(),
  reasoning: ReasoningSchema.optional(),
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
    // Optional rubric layer. Templates without it stay valid; when present the
    // config hash covers it (canonicalHash hashes the whole config).
    rubric: RubricSchema.optional(),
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
