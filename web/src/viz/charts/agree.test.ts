import { describe, it, expect, beforeEach } from 'vitest'
import { agree } from './agree'
import { twoByTwoScored, twoByTwoScoreless } from '../__fixtures__/reportData'
import type { ReportData } from '../data'

function mount(data = twoByTwoScored(), opts = {}) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const cleanup = agree.render(host, data, opts)
  return { host, cleanup }
}

/** A one-judge scored dataset (agree needs >=2 judges). */
function oneJudge(): ReportData {
  const d = twoByTwoScored()
  return { ...d, judges: [{ id: 'j1', kind: 'tier1-agent', blinded: true }] }
}

describe('judge agreement chart', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  it('requires scores and at least two judges', () => {
    expect(agree.meta.requires(twoByTwoScored()).ok).toBe(true)
    expect(agree.meta.requires(twoByTwoScoreless()).ok).toBe(false)
    const one = agree.meta.requires(oneJudge())
    expect(one.ok).toBe(false)
    if (!one.ok) expect(one.reason).toMatch(/judge/i)
  })

  it('draws one dot per judged run', () => {
    const { host, cleanup } = mount()
    // fixture: all 8 runs are judged
    expect(host.querySelectorAll('.ruler-dot')).toHaveLength(8)
    cleanup()
  })

  it('marks unanimous runs solid and split runs hollow', () => {
    const { host, cleanup } = mount()
    const dots = [...host.querySelectorAll('.ruler-dot')]
    // model/b cold run 0 has votes [0,1,2] → split (hollow, has a stroke)
    const hollow = dots.filter((d) => d.getAttribute('fill') === '#fff' || d.getAttribute('fill') === '#ffffff')
    const solid = dots.filter((d) => d.getAttribute('fill') !== '#fff' && d.getAttribute('fill') !== '#ffffff')
    expect(hollow.length).toBeGreaterThan(0)
    expect(solid.length).toBeGreaterThan(0)
    cleanup()
  })

  it('draws human anchors when present', () => {
    const d = twoByTwoScored()
    d.humanAnchors = [
      { runId: 'model/a|cold|t1|0', humanScore: 0, judgeMean: 0, agrees: true },
      { runId: 'model/b|cold|t1|0', humanScore: 0, judgeMean: 1, agrees: false },
    ]
    const { host, cleanup } = mount(d)
    expect(host.querySelectorAll('.ruler-anchor').length).toBe(2)
    cleanup()
  })

  it('clicking a dot reports its runId', () => {
    let runId: string | null = null
    const { host, cleanup } = mount(twoByTwoScored(), {
      onSelectRun: (id: string) => {
        runId = id
      },
    })
    const dot = host.querySelector<SVGElement>('.ruler-dot')!
    dot.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(runId).not.toBeNull()
    cleanup()
  })

  it('cleanup empties the host', () => {
    const { host, cleanup } = mount()
    expect(host.innerHTML).not.toBe('')
    cleanup()
    expect(host.innerHTML).toBe('')
  })
})
