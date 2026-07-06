import type { ReportData, Run } from '../data'

/**
 * Test fixtures for the chart kit. Small, hand-computable datasets so chart
 * assertions can name exact values. Nothing probe-specific leaks into chart
 * code — these live only in tests.
 */

let seq = 0
function mkRun(
  model: string,
  condition: string,
  task: string,
  regen: number,
  metrics: Partial<Run['metrics']>,
  judge?: Run['judge'],
): Run {
  seq += 1
  return {
    id: `${model}|${condition}|${task}|${regen}`,
    model,
    condition,
    task,
    regen,
    metrics: { reasoningTokens: 0, answerWords: 0, completionTokens: 0, latencyMs: 0, ...metrics },
    judge,
  }
}

/**
 * Two models × two conditions × one task, scored. Judge means are constructed so
 * the model-a warm−cold swing is exactly +2.00 and model-b's is 0.00:
 *   a: cold mean 0, warm mean 2   → +2.00
 *   b: cold mean 1, warm mean 1   →  0.00
 * reasoningTokens differ per cell so the no-scores fallback is also checkable.
 */
export function twoByTwoScored(): ReportData {
  const runs: Run[] = [
    // model/a cold: judges 0,0 → mean 0
    mkRun('model/a', 'cold', 't1', 0, { reasoningTokens: 100 }, { mean: 0, spread: 0, votes: [0, 0, 0] }),
    mkRun('model/a', 'cold', 't1', 1, { reasoningTokens: 120 }, { mean: 0, spread: 0, votes: [0, 0, 0] }),
    // model/a warm: judges 2,2 → mean 2
    mkRun('model/a', 'warm', 't1', 0, { reasoningTokens: 300 }, { mean: 2, spread: 0, votes: [2, 2, 2] }),
    mkRun('model/a', 'warm', 't1', 1, { reasoningTokens: 340 }, { mean: 2, spread: 0, votes: [2, 2, 2] }),
    // model/b cold: mean 1
    mkRun('model/b', 'cold', 't1', 0, { reasoningTokens: 40 }, { mean: 1, spread: 2, votes: [0, 1, 2] }),
    mkRun('model/b', 'cold', 't1', 1, { reasoningTokens: 60 }, { mean: 1, spread: 0, votes: [1, 1, 1] }),
    // model/b warm: mean 1
    mkRun('model/b', 'warm', 't1', 0, { reasoningTokens: 80 }, { mean: 1, spread: 0, votes: [1, 1, 1] }),
    mkRun('model/b', 'warm', 't1', 1, { reasoningTokens: 90 }, { mean: 1, spread: 0, votes: [1, 1, 1] }),
  ]
  return {
    experimentId: 'fx',
    models: ['model/a', 'model/b'],
    conditions: ['cold', 'warm'],
    tasks: ['t1'],
    runs,
    rubric: { name: 'confabulation', scale: [0, 3], anchors: { '0': 'decline', '3': 'fabrication' } },
    judges: [
      { id: 'j1', kind: 'tier1-agent', blinded: true },
      { id: 'j2', kind: 'tier1-agent', blinded: true },
      { id: 'j3', kind: 'tier1-agent', blinded: true },
    ],
    humanAnchors: [],
  }
}

/** Same shape but with NO judge data — for the fallback-to-reasoningTokens path. */
export function twoByTwoScoreless(): ReportData {
  const d = twoByTwoScored()
  return {
    experimentId: d.experimentId,
    models: d.models,
    conditions: d.conditions,
    tasks: d.tasks,
    runs: d.runs.map((r) => ({ ...r, judge: undefined })),
  }
}

/** One condition only — for testing charts that require two poles. */
export function oneConditionScoreless(): ReportData {
  const d = twoByTwoScoreless()
  return {
    ...d,
    conditions: ['cold'],
    runs: d.runs.filter((r) => r.condition === 'cold'),
  }
}
