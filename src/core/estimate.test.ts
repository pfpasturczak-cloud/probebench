import { describe, it, expect } from 'vitest'
import { estimateCost } from './estimate.js'
import { DEFAULT_PRICE_TABLE } from './pricing.js'
import type { ExperimentConfig } from './types.js'

const prices = { m: { input: 0.001, output: 0.002, cacheRead: 0.0001 } }

const config: ExperimentConfig = {
  name: 'n',
  description: '',
  models: [{ id: 'm' }],
  conditions: [{ label: 'C', documents: ['doc1'], systemPrompt: null, prefix: null, suffix: null }],
  tasks: [{ id: 't1', category: 'c', prompt: 'abcd', position: 0 }], // estimateTokens('abcd') = ceil(4/4) = 1
  regens: 2,
  params: { temperature: 1, maxTokens: 10 },
  validators: [],
  metrics: [],
  spendCeilingUsd: 100,
}

const docTokens = { doc1: 1000 }

describe('estimateCost', () => {
  it('worst case bills the document on every run', () => {
    const { worstCaseUsd } = estimateCost(config, docTokens, prices)
    // 2 runs (1 task * 2 regens). Each run: input = 1000 (doc) + 1 (task 'abcd') = 1001 tokens; output = 10.
    // per run = 1001*0.001 + 10*0.002 = 1.001 + 0.02 = 1.021 ; * 2 runs = 2.042
    expect(worstCaseUsd).toBeCloseTo(2.042, 6)
  })

  it('cached case bills the document once at full price then cacheRead', () => {
    const { cachedUsd } = estimateCost(config, docTokens, prices)
    // group: D=1000, R=2 runs, nonDoc per run = 1 (task), O=10
    // = 1000*0.001 (once) + 1000*0.0001*(2-1) + [ (1*0.001 + 10*0.002) * 2 ]
    // = 1.0 + 0.1 + (0.021*2) = 1.0 + 0.1 + 0.042 = 1.142
    expect(cachedUsd).toBeCloseTo(1.142, 6)
  })

  it('cached is cheaper than worst case when documents are large', () => {
    const e = estimateCost(config, docTokens, prices)
    expect(e.cachedUsd).toBeLessThan(e.worstCaseUsd)
  })

  it('throws on an unknown model id', () => {
    expect(() => estimateCost({ ...config, models: [{ id: 'nope' }] }, docTokens, prices)).toThrow(/nope/)
  })

  it('treats a missing document hash as 0 tokens', () => {
    // doc hash 'missing' is not in docTokens -> 0 doc tokens. Only the task text counts.
    const cfg: ExperimentConfig = {
      ...config,
      conditions: [{ label: 'C', documents: ['missing'], systemPrompt: null, prefix: null, suffix: null }],
    }
    const { worstCaseUsd, cachedUsd } = estimateCost(cfg, docTokens, prices)
    // 2 runs, input = 0 + 1 (task) = 1, output = 10 each.
    // per run = 1*0.001 + 10*0.002 = 0.021 ; * 2 = 0.042
    expect(worstCaseUsd).toBeCloseTo(0.042, 6)
    // cached: D=0 so no doc term; nonDoc/output identical => same as worst case
    expect(cachedUsd).toBeCloseTo(0.042, 6)
  })

  it('reflects per-task regen overrides in the cost (not uniform regens)', () => {
    // Two tasks, both prompt 'abcd' (1 token). Default regens 2. Task t2 overrides
    // to 4 regens. Runs per (model,condition) group = 2 (t1) + 4 (t2) = 6.
    const cfg: ExperimentConfig = {
      ...config,
      regens: 2,
      tasks: [
        { id: 't1', category: 'c', prompt: 'abcd', position: 0 }, // 2 regens
        { id: 't2', category: 'c', prompt: 'abcd', position: 1, overrides: { regens: 4 } },
      ],
    }
    const { worstCaseUsd, cachedUsd } = estimateCost(cfg, docTokens, prices)
    // Worst case: 6 runs, each input = 1000 (doc) + 1 (task) = 1001, output 10.
    // per run = 1001*0.001 + 10*0.002 = 1.021 ; * 6 = 6.126
    expect(worstCaseUsd).toBeCloseTo(6.126, 6)
    // Cached: doc billed once full + cacheRead*(6-1); nonDoc+output on all 6.
    // = 1000*0.001 + 1000*0.0001*5 + (1*0.001 + 10*0.002)*6
    // = 1.0 + 0.5 + 0.021*6 = 1.0 + 0.5 + 0.126 = 1.626
    expect(cachedUsd).toBeCloseTo(1.626, 6)
  })

  it('sums systemPrompt, prefix and suffix into per-run non-document input', () => {
    const cfg: ExperimentConfig = {
      ...config,
      conditions: [
        {
          label: 'C',
          documents: ['doc1'],
          systemPrompt: 'aaaaaaaa', // 8 chars -> 2 tokens
          prefix: 'bbbb', // 4 chars -> 1 token
          suffix: 'cccc', // 4 chars -> 1 token
        },
      ],
      regens: 1,
    }
    const { worstCaseUsd } = estimateCost(cfg, docTokens, prices)
    // 1 run. input = 1000 (doc) + 2 (sys) + 1 (prefix) + 1 (task) + 1 (suffix) = 1005; output = 10
    // = 1005*0.001 + 10*0.002 = 1.005 + 0.02 = 1.025
    expect(worstCaseUsd).toBeCloseTo(1.025, 6)
  })

  it('exposes a bundled default price table for the three template models', () => {
    expect(DEFAULT_PRICE_TABLE['anthropic/claude-opus-4.8']).toEqual({
      input: 0.000005,
      output: 0.000025,
      cacheRead: 0.0000005,
    })
    expect(DEFAULT_PRICE_TABLE['openai/gpt-5.5-20260423']).toEqual({
      input: 0.000005,
      output: 0.00003,
      cacheRead: 0.0000005,
    })
    expect(DEFAULT_PRICE_TABLE['google/gemini-3.5-flash-20260519']).toEqual({
      input: 0.0000015,
      output: 0.000009,
      cacheRead: 0.00000015,
    })
  })
})
