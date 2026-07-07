import { describe, it, expect, beforeEach } from 'vitest'
import { renderReport, renderReportFromExport } from './report-entry'
import { twoByTwoScored, twoByTwoScoreless } from './__fixtures__/reportData'
import type { ExportPayload } from './data'

/** A grouped export payload (server shape): 2 conditions, 1 model, 1 task. */
function rawExport(): ExportPayload {
  const regen = (rt: number) => ({
    regenIndex: 0,
    status: 'ok',
    responseText: 'a b c',
    reasoning: 'r',
    reasoningTokens: rt,
    completionTokens: 100,
    latencyMs: 500,
  })
  return {
    name: 'exp-1',
    taskIds: ['t1'],
    models: ['model/a'],
    conditions: ['cold', 'warm'],
    tasks: [
      {
        taskId: 't1',
        taskPrompt: 'q',
        conditions: [
          { conditionLabel: 'cold', models: [{ model: 'model/a', regens: [regen(100)] }] },
          { conditionLabel: 'warm', models: [{ model: 'model/a', regens: [regen(300)] }] },
        ],
      },
    ],
  }
}

function host() {
  const el = document.createElement('div')
  document.body.appendChild(el)
  return el
}

describe('renderReport', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  it('renders one chart block per composed id, in order', () => {
    const el = host()
    renderReport(el, twoByTwoScored(), { charts: ['strip', 'slope'], skin: 'light' })
    const caps = [...el.querySelectorAll('.pb-report-cap')].map((c) => c.textContent)
    expect(caps).toHaveLength(2)
    // order follows the composition
    expect(caps[0]).toMatch(/every run/i) // strip
    expect(caps[1]).toMatch(/swing/i) // slope
    expect(el.querySelectorAll('svg').length).toBeGreaterThanOrEqual(2)
  })

  it('applies the requested skin to the report root', () => {
    const el = host()
    renderReport(el, twoByTwoScored(), { charts: ['strip'], skin: 'dark' })
    expect(el.querySelector('.pb-report')?.classList.contains('pb-report-dark')).toBe(true)
  })

  it('skips a composed id that is not a registered chart', () => {
    const el = host()
    renderReport(el, twoByTwoScored(), { charts: ['strip', 'not-a-chart'], skin: 'light' })
    expect(el.querySelectorAll('.pb-report-cap')).toHaveLength(1)
  })

  it('skips a chart whose requirements the data does not meet', () => {
    const el = host()
    // slope needs >=2 conditions; give it a scoreless one-condition dataset
    const oneCond = { ...twoByTwoScoreless(), conditions: ['cold'], runs: twoByTwoScoreless().runs.filter((r) => r.condition === 'cold') }
    renderReport(el, oneCond, { charts: ['slope', 'strip'], skin: 'light' })
    const caps = [...el.querySelectorAll('.pb-report-cap')].map((c) => c.textContent)
    // slope dropped (needs 2 conditions), strip kept
    expect(caps).toHaveLength(1)
    expect(caps[0]).toMatch(/every run/i)
  })

  it('returns a cleanup that empties the host', () => {
    const el = host()
    const cleanup = renderReport(el, twoByTwoScored(), { charts: ['strip'], skin: 'light' })
    expect(el.innerHTML).not.toBe('')
    cleanup()
    expect(el.innerHTML).toBe('')
  })

  it('marks charts inview so entrance animations reach their final (visible) state', () => {
    // In the app an IntersectionObserver adds .inview on scroll; the standalone
    // export has no scrolling, so the runtime must reveal charts on load or the
    // animated marks (slope lines, strip dots) stay at opacity 0.
    const el = host()
    renderReport(el, twoByTwoScored(), { charts: ['slope', 'strip'], skin: 'light' })
    const charts = [...el.querySelectorAll('.pb-chart')]
    expect(charts.length).toBeGreaterThan(0)
    expect(charts.every((c) => c.classList.contains('inview'))).toBe(true)
  })

  it('shows the provenance caveat when the data is from local agent judges', () => {
    const el = host()
    const data = { ...twoByTwoScored(), provenance: 'local-agent-judge' }
    renderReport(el, data, { charts: ['strip'], skin: 'light' })
    expect(el.textContent?.toLowerCase()).toMatch(/local agent judge/)
  })

  it('renderReportFromExport normalizes a raw export payload and renders', () => {
    const el = host()
    renderReportFromExport(el, rawExport(), null, { charts: ['slope', 'strip'], skin: 'light' })
    const caps = [...el.querySelectorAll('.pb-report-cap')].map((c) => c.textContent)
    expect(caps).toHaveLength(2) // slope (2 conditions) + strip both render
    expect(el.querySelectorAll('svg').length).toBeGreaterThanOrEqual(2)
  })
})
