import { z } from 'zod'

/** Open-ended argument bag passed to validators/metrics by name. */
const ArgsSchema = z.record(z.string(), z.unknown())

export const ModelRefSchema = z.object({
  id: z.string(),
  seed: z.number().optional(),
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
  position: z.int(),
})

export const ParamsSchema = z.object({
  temperature: z.number(),
  maxTokens: z.int().positive(),
  topP: z.number().optional(),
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
