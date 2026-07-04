import type { ExperimentConfig, ValidatorRef } from '../core/types.js'
import { lengthMatch } from './lengthMatch.js'
import {
  minRegens,
  requirePositiveControlTask,
  requireSpendCeiling,
  requireDirectionalRubric,
} from './rules.js'

/** Whether a failing verdict merely warns or hard-blocks the freeze. */
export type ValidatorLevel = 'warn' | 'block'

/** The outcome of running a single validator against a config. */
export interface ValidatorVerdict {
  ok: boolean
  level?: ValidatorLevel
  message?: string
  rule: string
}

/** Everything a validator may need beyond the config it is validating. */
export interface ValidatorContext {
  config: ExperimentConfig
  /** Token count for a given document content-hash (looked up from the DB / docs). */
  docTokens: (hash: string) => number
}

export type ValidatorFn = (ref: ValidatorRef, ctx: ValidatorContext) => ValidatorVerdict

/**
 * Registry of rule name → validator. Registering a new rigor rule is a single
 * line here plus its implementation — the freeze gate needs no changes.
 */
const registry: Record<string, ValidatorFn> = {
  'length-match': lengthMatch,
  'min-regens': minRegens,
  'require-positive-control-task': requirePositiveControlTask,
  'require-spend-ceiling': requireSpendCeiling,
  'require-directional-rubric': requireDirectionalRubric,
}

/**
 * Run every named validator, returning one verdict per ref (order preserved).
 *
 * Fail-closed: a ref naming a rule that isn't registered yields a blocking
 * verdict rather than silently passing. A template must not be able to name a
 * validator that doesn't exist and slip through the gate.
 */
export function runValidators(refs: ValidatorRef[], ctx: ValidatorContext): ValidatorVerdict[] {
  return refs.map((ref) => {
    const fn = registry[ref.rule]
    if (fn === undefined) {
      return { ok: false, level: 'block', message: `unknown validator rule: ${ref.rule}`, rule: ref.rule }
    }
    return fn(ref, ctx)
  })
}

/**
 * Throw if any verdict is a `block`, listing every blocking message. Warnings
 * are not thrown — only blocks prevent a freeze.
 */
export function assertNoBlockers(verdicts: ValidatorVerdict[]): void {
  const blockers = verdicts.filter((v) => !v.ok && v.level === 'block')
  if (blockers.length === 0) return
  const lines = blockers.map((v) => `- [${v.rule}] ${v.message ?? 'blocked'}`)
  throw new Error(`validator(s) blocked freeze:\n${lines.join('\n')}`)
}
