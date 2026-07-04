import { describe, it, expect } from 'vitest'
import { readFileSync, mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { computeMetricCells, renderSummaryStats, writeSummaryStats } from './stats.js'
import type { CellKey } from '../metrics/index.js'

describe('computeMetricCells', () => {
  it('aggregates values into mean/sd per (task, condition, model) cell', () => {
    const k = (task: string, condition: string, model: string): CellKey => ({ task, condition, model })
    const items = [
      { key: k('t1', 'control', 'm1'), value: 10 },
      { key: k('t1', 'control', 'm1'), value: 20 },
      { key: k('t1', 'treatment', 'm1'), value: 5 },
    ]
    const cells = computeMetricCells(items)
    expect(cells.size).toBe(2)
    const control = cells.get('t1|control|m1')!
    expect(control.n).toBe(2)
    expect(control.mean).toBe(15)
  })
})

describe('renderSummaryStats', () => {
  const cells = new Map([
    ['t1|control|m1', { n: 2, mean: 15, sd: 7.0710678 }],
    ['t1|treatment|m1', { n: 1, mean: 5, sd: 0 }],
  ])

  it('renders a markdown table per metric with task/condition/model/n/mean/sd rows', () => {
    const md = renderSummaryStats([{ metric: 'responseLength', cells }])
    expect(md).toContain('responseLength')
    // Header columns.
    expect(md).toContain('| task | condition | model | n | mean | sd |')
    // A data row for the control cell.
    expect(md).toMatch(/\|\s*t1\s*\|\s*control\s*\|\s*m1\s*\|\s*2\s*\|/)
    // Values rendered.
    expect(md).toContain('15')
    // Two data rows present.
    const dataRows = md.split('\n').filter((l) => l.includes('| t1 |'))
    expect(dataRows.length).toBe(2)
  })

  it('renders a section per metric when multiple are given', () => {
    const md = renderSummaryStats([
      { metric: 'metricA', cells },
      { metric: 'metricB', cells },
    ])
    expect(md).toContain('metricA')
    expect(md).toContain('metricB')
  })
})

describe('writeSummaryStats', () => {
  it('writes the markdown to disk, creating parent dirs', () => {
    const md = renderSummaryStats([
      { metric: 'm', cells: new Map([['t1|c|m1', { n: 1, mean: 1, sd: 0 }]]) },
    ])
    const file = join(mkdtempSync(join(tmpdir(), 'pb-')), 'sub', 'summary_stats.md')
    writeSummaryStats(md, file)
    expect(readFileSync(file, 'utf8')).toContain('Summary statistics')
  })
})
