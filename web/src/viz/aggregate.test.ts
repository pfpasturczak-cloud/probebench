import { describe, it, expect } from 'vitest'
import { meanSd, cellMean } from './aggregate'
import type { Run } from './data'

/** Build a bare run; only the fields a test touches need to be meaningful. */
function run(over: Partial<Run> & Pick<Run, 'model' | 'condition' | 'task'>): Run {
  return {
    id: `${over.model}|${over.condition}|${over.task}|${over.regen ?? 0}`,
    regen: 0,
    metrics: { reasoningTokens: 0, answerWords: 0, completionTokens: 0, latencyMs: 0 },
    ...over,
  }
}

describe('meanSd', () => {
  it('computes mean and SAMPLE sd (n-1)', () => {
    // values 2,4,6 → mean 4, variance ((4+0+4)/2)=4, sd 2
    expect(meanSd([2, 4, 6])).toEqual({ n: 3, mean: 4, sd: 2 })
  })
  it('sd is 0 for a single value', () => {
    expect(meanSd([7])).toEqual({ n: 1, mean: 7, sd: 0 })
  })
  it('empty input → zeros', () => {
    expect(meanSd([])).toEqual({ n: 0, mean: 0, sd: 0 })
  })
})

describe('cellMean', () => {
  const runs: Run[] = [
    run({ model: 'a', condition: 'cold', task: 't1', metrics: { reasoningTokens: 100, answerWords: 0, completionTokens: 0, latencyMs: 0 } }),
    run({ model: 'a', condition: 'cold', task: 't2', metrics: { reasoningTokens: 200, answerWords: 0, completionTokens: 0, latencyMs: 0 } }),
    run({ model: 'a', condition: 'warm', task: 't1', metrics: { reasoningTokens: 900, answerWords: 0, completionTokens: 0, latencyMs: 0 } }),
    run({ model: 'b', condition: 'cold', task: 't1', metrics: { reasoningTokens: 50, answerWords: 0, completionTokens: 0, latencyMs: 0 } }),
  ]

  it('filters by a partial cell spec then means the accessor', () => {
    const stat = cellMean(runs, { model: 'a', condition: 'cold' }, (r) => r.metrics.reasoningTokens)
    expect(stat).toEqual({ n: 2, mean: 150, sd: expect.closeTo(70.71, 2) })
  })

  it('an empty spec means over every run', () => {
    const stat = cellMean(runs, {}, (r) => r.metrics.reasoningTokens)
    expect(stat.n).toBe(4)
    expect(stat.mean).toBe((100 + 200 + 900 + 50) / 4)
  })

  it('excludes runs whose accessor returns undefined (e.g. unjudged)', () => {
    const judged = [
      run({ model: 'a', condition: 'warm', task: 't1', judge: { mean: 2, spread: 0, votes: [2, 2, 2] } }),
      run({ model: 'a', condition: 'warm', task: 't2' }), // no judge
    ]
    const stat = cellMean(judged, { model: 'a', condition: 'warm' }, (r) => r.judge?.mean)
    expect(stat).toEqual({ n: 1, mean: 2, sd: 0 })
  })

  it('no matching runs → zeros', () => {
    expect(cellMean(runs, { model: 'zzz' }, (r) => r.metrics.reasoningTokens)).toEqual({ n: 0, mean: 0, sd: 0 })
  })
})
