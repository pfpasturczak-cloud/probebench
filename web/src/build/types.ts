// UI-friendly, fully-editable authoring state for the probe registrar.
// Text fields use '' for "empty" (not null/undefined) so they bind directly to
// controlled inputs; deriveConfig() coerces '' -> null where the server wants it.

export type Proximity = 'neutral' | 'adjacent' | 'on-theme'

export interface DraftCondition {
  /** Client-side uid, stable across edits — used for React keys only. */
  id: string
  label: string
  documents: string[]
  /** Token count of the attached document — display only, not sent to the server. */
  documentTokens: number | null
  systemPrompt: string
  prefix: string
  suffix: string
}

export interface DraftTask {
  /** Client-side uid — used for React keys only. */
  id: string
  /** The task id the server config uses (config `tasks[].id`). */
  taskId: string
  category: string
  prompt: string
  proximity: Proximity | ''
  qualityCriteria: string
  /** Empty string means "no override"; otherwise a stringified integer. */
  regensOverride: string
}

export interface DraftModel {
  id: string
  selected: boolean
}

export interface ProbeDraft {
  name: string
  description: string
  conditions: DraftCondition[]
  tasks: DraftTask[]
  models: DraftModel[]
  regens: number
  maxTokens: number
  temperature: number
  spendCeilingUsd: number
}

// ---------------------------------------------------------------------------
// The config shape the server consumes (POST /api/estimate, /api/freeze).
// ---------------------------------------------------------------------------

export interface ConfigModel {
  id: string
  seed?: number
}

export interface ConfigCondition {
  label: string
  documents: string[]
  systemPrompt: string | null
  prefix: string | null
  suffix: string | null
}

export interface ConfigTaskOverrides {
  regens?: number
  temperature?: number
  topP?: number
  seed?: number
}

export interface ConfigTask {
  id: string
  category: string
  prompt: string
  position: number
  thematicProximity?: Proximity
  overrides?: ConfigTaskOverrides
}

export interface ConfigParams {
  temperature: number
  maxTokens: number
  topP?: number
}

export interface DerivedConfig {
  name: string
  description: string
  models: ConfigModel[]
  conditions: ConfigCondition[]
  tasks: ConfigTask[]
  regens: number
  params: ConfigParams
  spendCeilingUsd: number
  validators: { rule: string; args?: object }[]
  metrics: { module: string; args?: object }[]
}

export interface Estimate {
  worstCaseUsd: number
  cachedUsd: number
  runCount: number
}
