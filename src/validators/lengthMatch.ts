import type { Condition, ValidatorRef } from '../core/types.js'
import type { ValidatorContext, ValidatorFn, ValidatorVerdict } from './index.js'

const RULE = 'length-match'

function block(message: string): ValidatorVerdict {
  return { ok: false, level: 'block', message, rule: RULE }
}

/** Sum the token counts of every document referenced by a condition. */
function conditionTokens(cond: Condition, ctx: ValidatorContext): number {
  return cond.documents.reduce((sum, hash) => sum + ctx.docTokens(hash), 0)
}

/**
 * `length-match`: assert that two conditions' documents are within a relative
 * token-length tolerance of one another. This is the Remarkable Half's key
 * rigor rule — condition C's control doc must match condition B's within
 * `tolerance` (a fraction, e.g. 0.1 for 10%) or the freeze is blocked.
 *
 * Blocks (fail-closed) if a named condition doesn't exist or has zero tokens —
 * you cannot length-match against an empty document set, and an empty control
 * is exactly the state that must keep the experiment from freezing.
 */
export const lengthMatch: ValidatorFn = (ref: ValidatorRef, ctx: ValidatorContext): ValidatorVerdict => {
  const labelA = ref.args?.conditionA as string | undefined
  const labelB = ref.args?.conditionB as string | undefined
  const tolerance = ref.args?.tolerance as number | undefined

  if (labelA === undefined || labelB === undefined || tolerance === undefined) {
    return block(
      `length-match requires args conditionA, conditionB, tolerance (got ${JSON.stringify(ref.args)})`,
    )
  }

  const condA = ctx.config.conditions.find((c) => c.label === labelA)
  const condB = ctx.config.conditions.find((c) => c.label === labelB)
  if (condA === undefined) return block(`length-match: condition not found: ${labelA}`)
  if (condB === undefined) return block(`length-match: condition not found: ${labelB}`)

  const tokensA = conditionTokens(condA, ctx)
  const tokensB = conditionTokens(condB, ctx)
  if (tokensA === 0) return block(`length-match: condition ${labelA} has zero document tokens`)
  if (tokensB === 0) return block(`length-match: condition ${labelB} has zero document tokens`)

  const diff = Math.abs(tokensA - tokensB) / Math.max(tokensA, tokensB)
  if (diff <= tolerance) return { ok: true, rule: RULE }

  const pct = (n: number) => `${(n * 100).toFixed(1)}%`
  return block(
    `length mismatch: ${labelA}=${tokensA}t, ${labelB}=${tokensB}t, diff=${pct(diff)} > tol ${pct(tolerance)}`,
  )
}
