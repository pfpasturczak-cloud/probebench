import type { ExperimentConfig } from '../core/types.js'

/**
 * One cell of the experiment matrix — the identity of a single run BEFORE it is
 * ordered (Task 7) or persisted (Task 8). A RunSpec is uniquely identified by
 * the tuple (model, conditionLabel, taskId, regenIndex).
 */
export interface RunSpec {
  /** Model id (from ModelRef.id). */
  model: string
  /** Condition label (from Condition.label). */
  conditionLabel: string
  /** Task id (from Task.id). */
  taskId: string
  /** 0-based regeneration index, in [0, config.regens). */
  regenIndex: number
}

/**
 * Expand an experiment config into its full matrix of runs:
 * models × conditions × tasks × regens.
 *
 * Emits exactly one RunSpec per combination in a deterministic, fixed nesting
 * order: models outermost, then conditions, then tasks, then regenIndex
 * innermost. No randomization (Task 7) and no persistence (Task 8) happen here.
 */
export function expandMatrix(config: ExperimentConfig): RunSpec[] {
  const specs: RunSpec[] = []
  for (const model of config.models) {
    for (const condition of config.conditions) {
      for (const task of config.tasks) {
        for (let regenIndex = 0; regenIndex < config.regens; regenIndex++) {
          specs.push({
            model: model.id,
            conditionLabel: condition.label,
            taskId: task.id,
            regenIndex,
          })
        }
      }
    }
  }
  return specs
}
