import type { ExperimentConfig } from '../core/types.js'

/**
 * One cell of the experiment matrix — the identity of a single run BEFORE it is
 * ordered or persisted. A RunSpec is uniquely identified by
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
 * innermost. No randomization and no persistence happen here.
 *
 * A task may raise or lower its own regen count via `overrides.regens`; absent
 * that, the experiment-level `config.regens` applies. So the per-task regen span
 * varies, but every (model, condition, task, regenIndex) tuple is still unique.
 */
export function expandMatrix(config: ExperimentConfig): RunSpec[] {
  const specs: RunSpec[] = []
  for (const model of config.models) {
    for (const condition of config.conditions) {
      for (const task of config.tasks) {
        const regens = task.overrides?.regens ?? config.regens
        for (let regenIndex = 0; regenIndex < regens; regenIndex++) {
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
