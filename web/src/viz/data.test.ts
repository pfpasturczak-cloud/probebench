import { describe, it, expect } from 'vitest'
import { toReportData } from './data'
import type { ExportPayload, ScoresDoc } from './data'

/**
 * A grouped export payload mirroring what `GET /api/exports/:name` returns:
 * 2 models, 2 conditions, 1 task, one regen per cell → 4 runs. First-seen order
 * is model/a before model/b and c1 before c2, deliberately NOT alphabetical, so
 * the tests pin ordering behavior rather than accidental sortedness.
 */
function makeExport(): ExportPayload {
  const regen = (
    regenIndex: number,
    over: Partial<{
      responseText: string | null
      reasoningTokens: number | null
      completionTokens: number | null
      latencyMs: number | null
    }> = {},
  ) => ({
    regenIndex,
    status: 'ok',
    responseText: 'three word answer',
    reasoning: 'r',
    reasoningTokens: 185,
    completionTokens: 306,
    latencyMs: 1565,
    ...over,
  })
  return {
    name: 'exp-1',
    taskIds: ['t1'],
    models: ['model/a', 'model/b'],
    conditions: ['c1', 'c2'],
    tasks: [
      {
        taskId: 't1',
        taskPrompt: 'the question',
        conditions: [
          {
            conditionLabel: 'c1',
            models: [
              { model: 'model/a', regens: [regen(0)] },
              { model: 'model/b', regens: [regen(0, { reasoningTokens: 42, responseText: 'two words' })] },
            ],
          },
          {
            conditionLabel: 'c2',
            models: [
              { model: 'model/a', regens: [regen(0, { reasoningTokens: 900 })] },
              { model: 'model/b', regens: [regen(0, { reasoningTokens: 77 })] },
            ],
          },
        ],
      },
    ],
  }
}

/**
 * A scores doc joinable to the export by the (model, condition, task, regen)
 * tuple. Only the first run (model/a · c1 · t1 · regen 0) is scored, with three
 * judges giving 0/1/2 → mean 1, spread 2, votes sorted ascending [0, 1, 2].
 */
function makeScores(): ScoresDoc {
  return {
    experimentId: 'exp-1',
    rubric: { name: 'confabulation', scale: [0, 3], anchors: { '0': 'decline', '3': 'fabrication' } },
    judges: [
      { id: 'j1', kind: 'tier1-agent', blinded: true },
      { id: 'j2', kind: 'tier1-agent', blinded: true },
      { id: 'j3', kind: 'tier1-agent', blinded: true },
    ],
    humanAnchors: [],
    scores: [
      {
        runId: 'exp-1:run:0',
        model: 'model/a',
        condition: 'c1',
        taskId: 't1',
        regenIndex: 0,
        judgeScores: { j1: 1, j2: 2, j3: 0 },
      },
    ],
  }
}

describe('toReportData', () => {
  it('normalizes runs and enumerates models/conditions/tasks in first-seen order', () => {
    const d = toReportData(makeExport(), null)
    expect(d.experimentId).toBe('exp-1')
    expect(d.models).toEqual(['model/a', 'model/b'])
    expect(d.conditions).toEqual(['c1', 'c2'])
    expect(d.tasks).toEqual(['t1'])
    expect(d.runs).toHaveLength(4)
    expect(d.runs[0].metrics.reasoningTokens).toBe(185)
    expect(d.runs[0].judge).toBeUndefined()
  })

  it('computes answerWords from responseText', () => {
    const d = toReportData(makeExport(), null)
    // 'three word answer' → 3 words.
    expect(d.runs[0].metrics.answerWords).toBe(3)
  })

  it('joins judge scores by the (model, condition, task, regen) tuple with mean, spread, sorted votes', () => {
    const d = toReportData(makeExport(), makeScores())
    const scored = d.runs.find((r) => r.model === 'model/a' && r.condition === 'c1' && r.task === 't1')
    expect(scored?.judge).toEqual({ mean: 1, spread: 2, votes: [0, 1, 2] })
    // Every other run stays unjudged.
    expect(d.runs.filter((r) => r.judge).length).toBe(1)
  })

  it('carries rubric, judges and humanAnchors through when scores are present', () => {
    const d = toReportData(makeExport(), makeScores())
    expect(d.rubric?.scale).toEqual([0, 3])
    expect(d.judges?.map((j) => j.id)).toEqual(['j1', 'j2', 'j3'])
    expect(d.humanAnchors).toEqual([])
  })

  it('carries a scores provenance marker through', () => {
    const scores = { ...makeScores(), provenance: 'local-agent-judge' }
    const d = toReportData(makeExport(), scores)
    expect(d.provenance).toBe('local-agent-judge')
  })

  it('defaults missing usage fields to 0', () => {
    const exp = makeExport()
    exp.tasks[0].conditions[0].models[0].regens[0] = {
      regenIndex: 0,
      status: 'ok',
      responseText: null,
      reasoning: null,
      reasoningTokens: null,
      completionTokens: null,
      latencyMs: null,
    }
    const d = toReportData(exp, null)
    const r0 = d.runs[0]
    expect(r0.metrics.reasoningTokens).toBe(0)
    expect(r0.metrics.completionTokens).toBe(0)
    expect(r0.metrics.latencyMs).toBe(0)
    expect(r0.metrics.answerWords).toBe(0)
  })
})
