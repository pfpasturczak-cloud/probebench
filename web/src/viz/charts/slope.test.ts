import { describe, it, expect, beforeEach } from 'vitest'
import { slope } from './slope'
import { twoByTwoScored, twoByTwoScoreless, oneConditionScoreless } from '../__fixtures__/reportData'

function mount(data = twoByTwoScored(), opts = {}) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const cleanup = slope.render(host, data, opts)
  return { host, cleanup }
}

describe('slope chart', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  it('requires at least two conditions', () => {
    expect(slope.meta.requires(oneConditionScoreless()).ok).toBe(false)
    const req = slope.meta.requires(oneConditionScoreless())
    if (!req.ok) expect(req.reason).toMatch(/condition/i)
    expect(slope.meta.requires(twoByTwoScored()).ok).toBe(true)
  })

  it('renders one line per model', () => {
    const { host, cleanup } = mount()
    expect(host.querySelectorAll('.mline')).toHaveLength(2)
    cleanup()
  })

  it('prints each model’s warm−cold delta (judge metric by default)', () => {
    const { host, cleanup } = mount()
    // model/a swings 0 → 2 = +2.00; model/b 1 → 1 = ±0.00
    expect(host.textContent).toContain('+2.00')
    expect(host.textContent).toContain('±0.00')
    cleanup()
  })

  it('falls back to reasoningTokens when there are no scores', () => {
    const { host, cleanup } = mount(twoByTwoScoreless())
    // still one line per model, and the y-axis title names the fallback metric
    expect(host.querySelectorAll('.mline')).toHaveLength(2)
    expect(host.textContent?.toLowerCase()).toContain('reasoning')
    cleanup()
  })

  it('labels the y-axis from the judge metric when scores exist', () => {
    const { host, cleanup } = mount()
    expect(host.textContent?.toLowerCase()).toMatch(/judge|confabulation|score/)
    cleanup()
  })

  it('clicking a model chip excludes that model’s line (keeps ≥1)', () => {
    const { host, cleanup } = mount()
    const chipA = host.querySelector<HTMLButtonElement>('button[data-k="model/a"]')!
    expect(chipA.getAttribute('aria-pressed')).toBe('true')
    chipA.click()
    expect(chipA.getAttribute('aria-pressed')).toBe('false')
    // the corresponding line is now marked off
    const lineA = host.querySelector('.mline[data-k="model/a"]')!
    expect(lineA.classList.contains('off')).toBe(true)
    cleanup()
  })

  it('clicking an endpoint reports the (model, condition) cell', () => {
    let picked: [string, string] | null = null
    const { host, cleanup } = mount(twoByTwoScored(), {
      onSelectCell: (m: string, c: string) => {
        picked = [m, c]
      },
    })
    const warmEndpt = host.querySelector<SVGElement>('.endpt[data-c="warm"]')!
    warmEndpt.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(picked).not.toBeNull()
    expect(picked![1]).toBe('warm')
    cleanup()
  })

  it('clicking a per-run pole dot reports that runId', () => {
    let runId: string | null = null
    const { host, cleanup } = mount(twoByTwoScored(), {
      onSelectRun: (id: string) => {
        runId = id
      },
    })
    const dot = host.querySelector<SVGElement>('.regen-dot')!
    dot.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(runId).not.toBeNull()
    cleanup()
  })

  it('scopes element ids per instance so two charts can coexist', () => {
    const a = mount()
    const b = mount()
    const idsA = [...a.host.querySelectorAll('[id]')].map((e) => e.id)
    const idsB = [...b.host.querySelectorAll('[id]')].map((e) => e.id)
    const overlap = idsA.filter((id) => idsB.includes(id))
    expect(overlap).toHaveLength(0)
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
