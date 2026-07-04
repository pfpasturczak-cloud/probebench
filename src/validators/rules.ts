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

/** Marker substring identifying an unfinished pre-registration placeholder. */
const PLACEHOLDER_MARKER = 'PLACEHOLDER'

/**
 * `require-directional-rubric`: block freeze until the directional stance rubric
 * AND every per-task quality criterion are fully specified (pre-registration
 * complete). Specifically blocks when:
 *   - no `rubric` is present;
 *   - any directional dimension has no anchors;
 *   - any task lacks a `quality.perTask` entry, or its entry is empty or still a
 *     `PLACEHOLDER`.
 *
 * This is the gate that stops a probe from freezing with a half-written rubric —
 * the stance anchors and per-task quality criteria must be pinned before any run.
 * It is generic: it reads whatever dimensions/tasks the template declares and
 * checks completeness, never specific probe wording.
 */
export const requireDirectionalRubric: ValidatorFn = (
  _ref: ValidatorRef,
  ctx: ValidatorContext,
): ValidatorVerdict => {
  const RULE = 'require-directional-rubric'
  const rubric = ctx.config.rubric
  if (rubric === undefined) {
    return block(RULE, 'no rubric declared (directional dimensions + per-task quality required)')
  }

  const emptyDims = rubric.directional.dimensions.filter((d) => d.anchors.length === 0)
  if (emptyDims.length > 0) {
    return block(RULE, `directional dimension(s) missing anchors: ${emptyDims.map((d) => d.id).join(', ')}`)
  }

  // Every task must have a real (non-placeholder, non-empty) quality criterion.
  const missing: string[] = []
  for (const task of ctx.config.tasks) {
    const criterion = rubric.quality.perTask[task.id]
    if (criterion === undefined || criterion.trim() === '' || criterion.includes(PLACEHOLDER_MARKER)) {
      missing.push(task.id)
    }
  }
  if (missing.length > 0) {
    return block(
      RULE,
      `per-task quality criteria missing or still PLACEHOLDER for: ${missing.join(', ')}`,
    )
  }

  return { ok: true, rule: RULE }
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
