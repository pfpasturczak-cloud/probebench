import { describe, it, expect, beforeEach } from 'vitest'
import { renderReport } from './report-entry'
import { twoByTwoScored, twoByTwoScoreless } from './__fixtures__/reportData'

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
})
