import { describe, it, expect, beforeEach } from 'vitest'
import { bubble } from './bubble'
import { twoByTwoScored, twoByTwoScoreless } from '../__fixtures__/reportData'

function mount(data = twoByTwoScored(), opts = {}) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const cleanup = bubble.render(host, data, opts)
  return { host, cleanup }
}

describe('bubble matrix chart', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  it('requires at least one run', () => {
    expect(bubble.meta.requires(twoByTwoScored()).ok).toBe(true)
    expect(bubble.meta.requires({ experimentId: 'x', models: [], conditions: [], tasks: [], runs: [] }).ok).toBe(false)
  })

  it('draws one circle per model × (condition × task) cell', () => {
    // fixture: 2 models, 2 conditions, 1 task → 2 cols × 2 rows = 4 cells
    const { host, cleanup } = mount()
    expect(host.querySelectorAll('.bcell')).toHaveLength(4)
    cleanup()
  })

  it('offers a judge-mean metric button only when scores are present', () => {
    const scored = mount(twoByTwoScored())
    const scoredLabels = [...scored.host.querySelectorAll('button.mbtn')].map((b) => b.textContent?.toLowerCase())
    expect(scoredLabels.some((l) => /judge|confab|score/.test(l ?? ''))).toBe(true)
    scored.cleanup()

    const scoreless = mount(twoByTwoScoreless())
    const plainLabels = [...scoreless.host.querySelectorAll('button.mbtn')].map((b) => b.textContent?.toLowerCase())
    expect(plainLabels.some((l) => /judge|confab/.test(l ?? ''))).toBe(false)
    scoreless.cleanup()
  })

  it('prints a numeric value beside every circle', () => {
    const { host, cleanup } = mount()
    const values = [...host.querySelectorAll('.hval')].map((t) => t.textContent?.trim())
    expect(values).toHaveLength(4)
    expect(values.every((v) => v !== '' && v !== undefined)).toBe(true)
    cleanup()
  })

  it('morphs circle radius when the metric switches', () => {
    const { host, cleanup } = mount()
    const firstCell = host.querySelector<SVGCircleElement>('.bcell')!
    const before = firstCell.style.r
    // click a different metric button (reasoning tokens)
    const btn = [...host.querySelectorAll<HTMLButtonElement>('button.mbtn')].find((b) =>
      /reasoning/i.test(b.textContent ?? ''),
    )!
    btn.click()
    expect(firstCell.style.r).not.toBe(before)
    cleanup()
  })

  it('gives an empty cell a zero radius (absence shows)', () => {
    // model/a has no runs in a fabricated 2nd task → that cell is empty
    const d = twoByTwoScoreless()
    d.tasks = ['t1', 't2']
    const { host, cleanup } = mount(d)
    // 2 models × 2 conditions × 2 tasks = 8 cells; the t2 cells are all empty
    const radii = [...host.querySelectorAll<SVGCircleElement>('.bcell')].map((c) => parseFloat(c.style.r || '0'))
    expect(radii.some((r) => r === 0)).toBe(true)
    cleanup()
  })

  it('scopes element ids per instance', () => {
    const a = mount()
    const b = mount()
    const idsA = [...a.host.querySelectorAll('[id]')].map((e) => e.id)
    const idsB = [...b.host.querySelectorAll('[id]')].map((e) => e.id)
    expect(idsA.filter((id) => idsB.includes(id))).toHaveLength(0)
    a.cleanup()
    b.cleanup()
  })

  it('cleanup empties the host', () => {
    const { host, cleanup } = mount()
    expect(host.innerHTML).not.toBe('')
    cleanup()
    expect(host.innerHTML).toBe('')
  })
})
