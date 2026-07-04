import type { z } from 'zod'
import type {
  ModelRefSchema,
  ConditionSchema,
  TaskSchema,
  TaskOverridesSchema,
  ParamsSchema,
  ValidatorRefSchema,
  MetricRefSchema,
  ExperimentConfigSchema,
  RubricSchema,
  DirectionalRubricSchema,
  DirectionalDimensionSchema,
  QualityRubricSchema,
  RubricAnchorSchema,
} from './schema.js'

export type ModelRef = z.infer<typeof ModelRefSchema>
export type Condition = z.infer<typeof ConditionSchema>
export type Task = z.infer<typeof TaskSchema>
export type TaskOverrides = z.infer<typeof TaskOverridesSchema>
export type Params = z.infer<typeof ParamsSchema>
export type ValidatorRef = z.infer<typeof ValidatorRefSchema>
export type MetricRef = z.infer<typeof MetricRefSchema>
export type ExperimentConfig = z.infer<typeof ExperimentConfigSchema>
export type Rubric = z.infer<typeof RubricSchema>
export type DirectionalRubric = z.infer<typeof DirectionalRubricSchema>
export type DirectionalDimension = z.infer<typeof DirectionalDimensionSchema>
export type QualityRubric = z.infer<typeof QualityRubricSchema>
export type RubricAnchor = z.infer<typeof RubricAnchorSchema>
