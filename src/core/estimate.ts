import type { ExperimentConfig } from './types.js'
import type { PriceTable } from './pricing.js'
import { estimateTokens } from './tokens.js'

/** Estimated dollar cost of running an experiment, worst-case vs. cached. */
export interface CostEstimate {
  /** Every run billed fully, no caching. Documents re-billed on each run. */
  worstCaseUsd: number
  /**
   * Documents cached per (model, condition) group: billed once at full input
   * price to warm the cache, then at cache-read price for the rest of the group.
   */
  cachedUsd: number
}

/**
 * Estimate the dollar cost of an experiment BEFORE freezing it, over a given
 * price table. Pure estimation — this does not fetch live prices nor enforce the
 * spend ceiling (the runner does that).
 *
 * The matrix is models × conditions × tasks × regens. For each run:
 *  - input tokens = the condition's document tokens (looked up in `docTokens`;
 *    a missing hash counts as 0) + systemPrompt + prefix + task prompt + suffix.
 *  - output tokens = params.maxTokens (worst-case completion length).
 *
 * worstCaseUsd bills every run's full input and output on every run.
 *
 * cachedUsd assumes the large condition DOCUMENT tokens are cached per
 * (model, condition) group: billed once at full input price (first run warms the
 * cache) and at cacheRead price for the remaining runs in that group. The small,
 * per-task non-document input (systemPrompt/prefix/prompt/suffix) and the output
 * are billed at full price on every run.
 *
 * @throws if a model id in `config.models` is absent from `prices`, so a typo'd
 *   model id fails loudly instead of silently costing $0.
 */
export function estimateCost(
  config: ExperimentConfig,
  docTokens: Record<string, number>,
  prices: PriceTable,
): CostEstimate {
  // Each task runs `overrides.regens ?? config.regens` times, so the number of
  // runs in a (model, condition) group is the SUM of per-task regens — not a
  // uniform tasks × regens. Getting this right is what keeps the estimate honest
  // for templates that add regens to hypothesis tasks.
  const effectiveRegens = (task: ExperimentConfig['tasks'][number]): number =>
    task.overrides?.regens ?? config.regens
  const runsPerGroup = config.tasks.reduce((sum, t) => sum + effectiveRegens(t), 0)
  const outputTokens = config.params.maxTokens

  // Per-task non-document input tokens depend only on the condition text +
  // task prompt, so precompute the per-condition constant parts once.
  let worstCaseUsd = 0
  let cachedUsd = 0

  for (const model of config.models) {
    const price = prices[model.id]
    if (price === undefined) {
      throw new Error(`No pricing for model "${model.id}" in the provided price table`)
    }

    for (const condition of config.conditions) {
      const docTokenCount = condition.documents.reduce((sum, hash) => sum + (docTokens[hash] ?? 0), 0)
      const conditionTextTokens =
        estimateTokens(condition.systemPrompt ?? '') +
        estimateTokens(condition.prefix ?? '') +
        estimateTokens(condition.suffix ?? '')

      // Non-document input, summed over every run in this (model, condition)
      // group (varies per task via the prompt).
      let nonDocInputTokensAcrossRuns = 0
      for (const task of config.tasks) {
        const perRunNonDoc = conditionTextTokens + estimateTokens(task.prompt)
        // repeated once per regen — using this task's effective regen count
        nonDocInputTokensAcrossRuns += perRunNonDoc * effectiveRegens(task)
      }

      const nonDocInputCost = nonDocInputTokensAcrossRuns * price.input
      const outputCost = outputTokens * price.output * runsPerGroup

      // Worst case: document billed at full input price on every run.
      worstCaseUsd += docTokenCount * price.input * runsPerGroup + nonDocInputCost + outputCost

      // Cached: document billed at full price once, cacheRead for the rest.
      const cachedDocCost =
        docTokenCount * price.input + docTokenCount * price.cacheRead * (runsPerGroup - 1)
      cachedUsd += cachedDocCost + nonDocInputCost + outputCost
    }
  }

  return { worstCaseUsd, cachedUsd }
}
