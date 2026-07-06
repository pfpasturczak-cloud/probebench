import { describe, it, expect, beforeEach } from 'vitest'
import { strip, zoomViewBox, labelsVisible } from './strip'
import { twoByTwoScored, oneConditionScoreless } from '../__fixtures__/reportData'

function mount(data = twoByTwoScored(), opts = {}) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const cleanup = strip.render(host, data, opts)
  return { host, cleanup }
}

describe('strip chart', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  it('requires at least one run', () => {
    expect(strip.meta.requires(twoByTwoScored()).ok).toBe(true)
    const empty = { experimentId: 'x', models: [], conditions: [], tasks: [], runs: [] }
    expect(strip.meta.requires(empty).ok).toBe(false)
  })

  it('draws one dot per run', () => {
    const { host, cleanup } = mount()
    // fixture has 8 runs
    expect(host.querySelectorAll('.swarm-dot')).toHaveLength(8)
    cleanup()
  })

  it('makes a row per model × condition (all conditions, not just two)', () => {
    const three = oneConditionScoreless() // 1 condition, 2 models → 2 rows
    const { host, cleanup } = mount(three)
    // one row line per (model, condition): 2 models × 1 condition = 2
    const rowLabels = [...host.querySelectorAll('text')].map((t) => t.textContent)
    expect(rowLabels).toContain('cold')
    cleanup()
  })

  it('renders zoom controls (−, +, reset)', () => {
    const { host, cleanup } = mount()
    const labels = [...host.querySelectorAll('button')].map((b) => b.textContent?.trim())
    expect(labels).toEqual(expect.arrayContaining(['−', '+', 'reset']))
    cleanup()
  })

  it('emits a hidden per-dot label for the zoomed-in view', () => {
    const { host, cleanup } = mount()
    const labels = host.querySelectorAll('.sdot-label')
    expect(labels.length).toBe(8)
    // hidden until zoomed in
    expect((labels[0] as SVGElement).style.display).toBe('none')
    cleanup()
  })

  it('clicking a dot reports its runId', () => {
    let runId: string | null = null
    const { host, cleanup } = mount(twoByTwoScored(), {
      onSelectRun: (id: string) => {
        runId = id
      },
    })
    const dot = host.querySelector<SVGElement>('.swarm-dot')!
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

describe('zoomViewBox (pure)', () => {
  const W = 800,
    H = 400

  it('keeps the point under the cursor fixed while zooming in', () => {
    const vb = { x: 0, y: 0, w: W, h: H }
    const sx = 200,
      sy = 100
    const next = zoomViewBox(vb, sx, sy, 2, W, H)
    // world point (sx,sy) maps to the same fraction of the new viewBox
    const fracX = (sx - next.x) / next.w
    const fracXBefore = (sx - vb.x) / vb.w
    expect(fracX).toBeCloseTo(fracXBefore, 6)
  })

  it('clamps zoom-in to ~7× (viewBox never narrower than W/7)', () => {
    let vb = { x: 0, y: 0, w: W, h: H }
    for (let i = 0; i < 40; i++) vb = zoomViewBox(vb, W / 2, H / 2, 2, W, H)
    expect(vb.w).toBeGreaterThanOrEqual(W / 7 - 1e-6)
  })

  it('clamps zoom-out to ~0.9× (viewBox never wider than W/0.9)', () => {
    let vb = { x: 0, y: 0, w: W, h: H }
    for (let i = 0; i < 40; i++) vb = zoomViewBox(vb, W / 2, H / 2, 0.5, W, H)
    expect(vb.w).toBeLessThanOrEqual(W / 0.9 + 1e-6)
  })

  it('preserves aspect ratio', () => {
    const vb = { x: 0, y: 0, w: W, h: H }
    const next = zoomViewBox(vb, 100, 100, 1.5, W, H)
    expect(next.w / next.h).toBeCloseTo(W / H, 6)
  })
})

describe('labelsVisible (pure)', () => {
  it('is false at 1× and true past ~2.4×', () => {
    expect(labelsVisible(1)).toBe(false)
    expect(labelsVisible(2.4)).toBe(true)
    expect(labelsVisible(3)).toBe(true)
  })
})
