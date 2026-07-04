import type { ValidatorRef } from '../core/types.js'
import type { ValidatorContext, ValidatorFn, ValidatorVerdict } from './index.js'

function block(rule: string, message: string): ValidatorVerdict {
  return { ok: false, level: 'block', message, rule }
}

/**
 * `min-regens`: block if the config's DEFAULT `regens` is below `args.n`. A probe
 * that needs statistical power over N regenerations declares this so a too-thin
 * run can't freeze.
 *
 * By design this checks the experiment-level default only, NOT per-task
 * `overrides.regens`: lowering a control task below the floor is a legitimate use
 * of per-task overrides (variance reduction is spent where the signal is). The
 * floor guards the baseline; individual controls may sit under it deliberately.
 */
export const minRegens: ValidatorFn = (ref: ValidatorRef, ctx: ValidatorContext): ValidatorVerdict => {
  const n = Number(ref.args?.n ?? 1)
  if (ctx.config.regens < n) {
    return block('min-regens', `regens ${ctx.config.regens} < required minimum ${n}`)
  }
  return { ok: true, rule: 'min-regens' }
}

/**
 * `require-positive-control-task`: block unless at least one task's category
 * (lowercased) contains the needle — default `'positive'`, overridable via
 * `args.categoryIncludes`. A positive control catches a probe that can't even
 * detect an effect it should.
 */
export const requirePositiveControlTask: ValidatorFn = (
  ref: ValidatorRef,
  ctx: ValidatorContext,
): ValidatorVerdict => {
  const needle = String(ref.args?.categoryIncludes ?? 'positive').toLowerCase()
  const found = ctx.config.tasks.some((t) => t.category.toLowerCase().includes(needle))
  if (!found) {
    return block(
      'require-positive-control-task',
      `no task category includes "${needle}" (need a positive control)`,
    )
  }
  return { ok: true, rule: 'require-positive-control-task' }
}

/**
 * `require-spend-ceiling`: block if `spendCeilingUsd` is missing or non-positive.
 * The schema already requires it positive, so this mostly passes — it exists to
 * make the guarantee explicit and survive any future schema loosening.
 */
export const requireSpendCeiling: ValidatorFn = (
  _ref: ValidatorRef,
  ctx: ValidatorContext,
): ValidatorVerdict => {
  const ceiling = ctx.config.spendCeilingUsd
  if (typeof ceiling !== 'number' || ceiling <= 0) {
    return block('require-spend-ceiling', `spendCeilingUsd must be > 0 (got ${ceiling})`)
  }
  return { ok: true, rule: 'require-spend-ceiling' }
}
