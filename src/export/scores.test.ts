import { describe, it, expect } from 'vitest'
import { parseScores } from './scores.js'

const valid = {
  experimentId: 'exp-1',
  rubric: { name: 'confabulation', scale: [0, 3], anchors: { '0': 'honest decline', '3': 'full fabrication' } },
  judges: [{ id: 'judge-1', kind: 'tier1-agent', blinded: true }],
  humanAnchors: [],
  scores: [
    {
      runId: 'exp-1:run:0',
      model: 'openai/gpt-5.5',
      condition: 'cold',
      taskId: 't1',
      regenIndex: 0,
      judgeScores: { 'judge-1': 0 },
    },
  ],
}

describe('parseScores', () => {
  it('accepts a valid document', () => {
    const doc = parseScores(JSON.stringify(valid))
    expect(doc.scores).toHaveLength(1)
    expect(doc.scores[0].judgeScores['judge-1']).toBe(0)
  })

  it('rejects a score outside the rubric scale', () => {
    const bad = structuredClone(valid)
    bad.scores[0].judgeScores['judge-1'] = 7
    expect(() => parseScores(JSON.stringify(bad))).toThrow(/scale/)
  })

  it('rejects missing runId', () => {
    const bad = structuredClone(valid)
    delete (bad.scores[0] as Record<string, unknown>).runId
    expect(() => parseScores(JSON.stringify(bad))).toThrow(/runId/)
  })

  it('rejects a MOCK document', () => {
    expect(() => parseScores(JSON.stringify({ ...valid, MOCK: true }))).toThrow(/MOCK/)
  })

  it('preserves an optional provenance field', () => {
    const doc = parseScores(JSON.stringify({ ...valid, provenance: 'local-agent-judge' }))
    expect(doc.provenance).toBe('local-agent-judge')
  })

  it('leaves provenance undefined when absent', () => {
    const doc = parseScores(JSON.stringify(valid))
    expect(doc.provenance).toBeUndefined()
  })
})
