import { describe, it, expect } from 'vitest'
import { CHARTS, chartById, assertUniqueIds } from './index'
import type { ChartModule } from './types'
import type { ReportData } from '../data'

/** An empty dataset — no models, conditions, tasks or runs. */
const EMPTY: ReportData = { experimentId: 'x', models: [], conditions: [], tasks: [], runs: [] }

function fakeChart(id: string): ChartModule {
  return {
    meta: { id, title: id, requires: () => ({ ok: true }) },
    render: () => () => {},
  }
}

describe('chart registry', () => {
  it('registers charts under unique ids', () => {
    const ids = CHARTS.map((c) => c.meta.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('looks a chart up by id, or returns undefined', () => {
    if (CHARTS.length > 0) {
      const first = CHARTS[0]
      expect(chartById(first.meta.id)).toBe(first)
    }
    expect(chartById('no-such-chart')).toBeUndefined()
  })

  it('every registered chart declares its requirements against empty data with a reason', () => {
    for (const chart of CHARTS) {
      const req = chart.meta.requires(EMPTY)
      expect(req.ok).toBe(false)
      if (!req.ok) expect(req.reason.length).toBeGreaterThan(0)
    }
  })

  it('assertUniqueIds throws on a duplicate id', () => {
    expect(() => assertUniqueIds([fakeChart('dup'), fakeChart('dup')])).toThrow(/dup/)
  })

  it('assertUniqueIds passes distinct ids', () => {
    expect(() => assertUniqueIds([fakeChart('a'), fakeChart('b')])).not.toThrow()
  })
})
