import { describe, it, expect, beforeEach } from 'vitest'
import { radar, computeAxes } from './radar'
import { twoByTwoScored, twoByTwoScoreless, oneConditionScoreless } from '../__fixtures__/reportData'

function mount(data = twoByTwoScored(), opts = {}) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const cleanup = radar.render(host, data, opts)
  return { host, cleanup }
}

describe('radar chart', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  it('requires at least one run', () => {
    expect(radar.meta.requires(twoByTwoScored()).ok).toBe(true)
    expect(radar.meta.requires({ experimentId: 'x', models: [], conditions: [], tasks: [], runs: [] }).ok).toBe(false)
  })

  it('draws one small-multiple radar per model', () => {
    const { host, cleanup } = mount()
    // each radar has an .rshape polygon; 2 models in fixture (+ overlay = more)
    const smallMultiples = host.querySelectorAll('.pb-radar-small svg')
    expect(smallMultiples).toHaveLength(2)
    cleanup()
  })

  it('renders a two-model overlay with a model picker', () => {
    const { host, cleanup } = mount()
    expect(host.querySelector('.pb-radar-overlay svg')).toBeTruthy()
    const chips = host.querySelectorAll('.pb-chip')
    expect(chips.length).toBe(2) // one per model
    cleanup()
  })

  it('cleanup empties the host', () => {
    const { host, cleanup } = mount()
    expect(host.innerHTML).not.toBe('')
    cleanup()
    expect(host.innerHTML).toBe('')
  })
})

describe('computeAxes (pure)', () => {
  it('includes the swing axis only with scores AND >=2 conditions', () => {
    expect(computeAxes(twoByTwoScored()).some((a) => a.key === 'swing')).toBe(true)
    // scoreless → no swing
    expect(computeAxes(twoByTwoScoreless()).some((a) => a.key === 'swing')).toBe(false)
    // scored but one condition → no swing
    const scoredOneCond = { ...twoByTwoScored(), conditions: ['cold'], runs: twoByTwoScored().runs.filter((r) => r.condition === 'cold') }
    expect(computeAxes(scoredOneCond).some((a) => a.key === 'swing')).toBe(false)
  })

  it('always includes the raw-metric axes', () => {
    const axes = computeAxes(oneConditionScoreless()).map((a) => a.key)
    expect(axes).toEqual(expect.arrayContaining(['verbosity', 'deliberation', 'speed', 'steadiness']))
  })

  it('normalizes each axis to [0,1] across models', () => {
    const axes = computeAxes(twoByTwoScored())
    for (const a of axes) {
      for (const m of ['model/a', 'model/b']) {
        const v = a.norm(a.value(m))
        expect(v).toBeGreaterThanOrEqual(0)
        expect(v).toBeLessThanOrEqual(1)
      }
    }
  })
})
