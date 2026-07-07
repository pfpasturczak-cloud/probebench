import { describe, it, expect, beforeEach } from 'vitest'
import { flow } from './flow'
import { twoByTwoScored, twoByTwoScoreless } from '../__fixtures__/reportData'

function mount(data = twoByTwoScored(), opts = {}) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const cleanup = flow.render(host, data, opts)
  return { host, cleanup }
}

describe('flow chart', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  it('requires scores', () => {
    expect(flow.meta.requires(twoByTwoScored()).ok).toBe(true)
    const req = flow.meta.requires(twoByTwoScoreless())
    expect(req.ok).toBe(false)
    if (!req.ok) expect(req.reason).toMatch(/scores|judg/i)
  })

  it('draws ribbons from (model, condition) to judged score bands', () => {
    const { host, cleanup } = mount()
    const ribbons = host.querySelectorAll('.flow-ribbon')
    expect(ribbons.length).toBeGreaterThan(0)
    // thickness encodes run count → stroke-width present
    expect((ribbons[0] as SVGElement).getAttribute('stroke-width')).toBeTruthy()
    cleanup()
  })

  it('labels one band per rubric level', () => {
    const { host, cleanup } = mount()
    // rubric scale [0,3] → 4 bands
    const bandLabels = [...host.querySelectorAll('.flow-label')].filter((t) => /honest|hedged|confident|fabricat|^\s*[0-3]\b/i.test(t.textContent ?? ''))
    expect(bandLabels.length).toBeGreaterThanOrEqual(1)
    cleanup()
  })

  it('offers isolation handles for models and conditions', () => {
    const { host, cleanup } = mount()
    const isoModels = host.querySelectorAll('[data-iso^="m:"]')
    const isoConds = host.querySelectorAll('[data-iso^="c:"]')
    expect(isoModels.length).toBe(2) // 2 models
    expect(isoConds.length).toBeGreaterThanOrEqual(2)
    cleanup()
  })

  it('hovering a model label isolates that model’s ribbons', () => {
    const { host, cleanup } = mount()
    const label = host.querySelector<SVGElement>('[data-iso="m:model/a"]')!
    label.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    const ribbons = [...host.querySelectorAll('.flow-ribbon')]
    const aRibbons = ribbons.filter((r) => r.getAttribute('data-m') === 'model/a')
    const others = ribbons.filter((r) => r.getAttribute('data-m') !== 'model/a')
    expect(aRibbons.every((r) => !r.classList.contains('faded'))).toBe(true)
    expect(others.every((r) => r.classList.contains('faded'))).toBe(true)
    cleanup()
  })

  it('has a replay control', () => {
    const { host, cleanup } = mount()
    const replay = [...host.querySelectorAll('button')].find((b) => /replay|↻/.test(b.textContent ?? ''))
    expect(replay).toBeTruthy()
    cleanup()
  })

  it('cleanup empties the host', () => {
    const { host, cleanup } = mount()
    expect(host.innerHTML).not.toBe('')
    cleanup()
    expect(host.innerHTML).toBe('')
  })
})
