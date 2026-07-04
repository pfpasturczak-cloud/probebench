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

export const TaskSchema = z.object({
  id: z.string(),
  category: z.string(),
  prompt: z.string(),
  position: z.int().nonnegative(),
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

export const ExperimentConfigSchema = z.object({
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
