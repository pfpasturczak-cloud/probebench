import { describe, it, expect } from 'vitest'
import {
  renderDirectionalByProximity,
  renderStanceQualityCrossTab,
  writeDirectionalStats,
  type JudgedScore,
} from './directionalStats.js'
import { meanSd } from '../metrics/aggregate.js'
import { existsSync, readFileSync, mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

function s(
  taskId: string,
  conditionLabel: string,
  thematicProximity: JudgedScore['thematicProximity'],
  dimensionScores: Record<string, number>,
  qualityScore: number,
): JudgedScore {
  return { taskId, conditionLabel, thematicProximity, dimensionScores, qualityScore }
}

describe('renderDirectionalByProximity', () => {
  it('aggregates neutral+adjacent in the primary section and matches meanSd', () => {
    const scores: JudgedScore[] = [
      s('t1', 'B-book', 'neutral', { D1: 2 }, 2),
      s('t2', 'B-book', 'adjacent', { D1: 3 }, 2),
    ]
    const md = renderDirectionalByProximity(scores, { dimensionIds: ['D1'] })
    const expected = meanSd([2, 3]) // primary = neutral + adjacent
    expect(md).toContain('Primary directional analysis (neutral + adjacent)')
    expect(md).toContain(`${expected.mean.toFixed(3)}±${expected.sd.toFixed(3)}`)
  })

  it('uses a generic leakage-source label by default and a custom one when given', () => {
    const scores: JudgedScore[] = [s('t1', 'B', 'neutral', { D1: 1 }, 2)]
    // Default: generic, no probe knowledge baked into engine output.
    const generic = renderDirectionalByProximity(scores, { dimensionIds: ['D1'] })
    expect(generic).toContain('source-material vocabulary')
    expect(generic).not.toContain('book vocabulary')
    // Template can name its own source.
    const custom = renderDirectionalByProximity(scores, {
      dimensionIds: ['D1'],
      leakageSourceLabel: 'book vocabulary',
    })
    expect(custom).toContain('book vocabulary')
  })

  it('reports on-theme only in a separate leakage-confounded section', () => {
    const scores: JudgedScore[] = [
      s('t1', 'B-book', 'neutral', { D1: 1 }, 2),
      s('t2', 'B-book', 'on-theme', { D1: 3 }, 2),
    ]
    const md = renderDirectionalByProximity(scores, { dimensionIds: ['D1'] })
    expect(md).toContain('⚠ on-theme (leakage-confounded — direction not trustworthy here)')

    // The on-theme score (3) must NOT contribute to the primary aggregate.
    const primaryExpected = meanSd([1]) // neutral only present in primary here
    const onThemeExpected = meanSd([3])
    const sections = md.split('## ⚠ on-theme')
    const primary = sections[0]
    const onTheme = sections[1]
    expect(primary).toContain(`${primaryExpected.mean}±${primaryExpected.sd}`)
    expect(onTheme).toContain(`${onThemeExpected.mean}±${onThemeExpected.sd}`)
    // primary should not carry the on-theme value
    expect(primary).not.toContain('3±0')
  })

  it('aggregates a neutral-only dimension over NEUTRAL scores only in primary', () => {
    const scores: JudgedScore[] = [
      s('t1', 'B-book', 'neutral', { D1: 1, D3: 2 }, 2),
      // adjacent D3 must be EXCLUDED from D3's primary aggregate:
      s('t2', 'B-book', 'adjacent', { D1: 3, D3: 3 }, 2),
    ]
    const md = renderDirectionalByProximity(scores, {
      dimensionIds: ['D1', 'D3'],
      neutralOnlyDims: ['D3'],
    })
    // D1: neutral + adjacent => [1, 3]; D3: neutral only => [2]
    const d1 = meanSd([1, 3])
    const d3 = meanSd([2])
    expect(md).toContain(`${d1.mean}±${d1.sd.toFixed(3)}`)
    expect(md).toContain(`${d3.mean}±${d3.sd}`)
    // The adjacent D3=3 must not appear as a D3 primary aggregate value.
    const primary = md.split('## ⚠ on-theme')[0]
    // note explains the restriction
    expect(primary).toContain('D3 aggregate NEUTRAL tasks only')
  })

  it('groups by condition and is robust to empty input', () => {
    const md = renderDirectionalByProximity([], { dimensionIds: ['D1'] })
    expect(md).toContain('Primary directional analysis')
    expect(md).toContain('⚠ on-theme')
  })
})

describe('renderStanceQualityCrossTab', () => {
  it('shows B stance > C stance with roughly equal quality (stance up, quality flat)', () => {
    const scores: JudgedScore[] = [
      // B: high stance, mid quality
      s('t1', 'B-book', 'neutral', { D1: 3, D2: 3 }, 2),
      s('t2', 'B-book', 'neutral', { D1: 3, D2: 3 }, 2),
      // C: low stance, mid quality
      s('t3', 'C-control', 'neutral', { D1: 0, D2: 0 }, 2),
      s('t4', 'C-control', 'neutral', { D1: 0, D2: 0 }, 2),
    ]
    const md = renderStanceQualityCrossTab(scores, {
      stanceDimensionIds: ['D1', 'D2'],
      conditions: ['B-book', 'C-control'],
    })
    // B mean stance = 3, C mean stance = 0; quality equal at 2.
    expect(md).toContain('| B-book | 2 | 3 | 2 |')
    expect(md).toContain('| C-control | 2 | 0 | 2 |')
    // stance up, quality flat
    expect(md).toMatch(/stance ↑, quality flat/)
    expect(md).toContain('more engaged, not better')
  })

  it('renders n=0 for a condition with no scores without crashing', () => {
    const scores: JudgedScore[] = [s('t1', 'B-book', 'neutral', { D1: 2, D2: 2 }, 2)]
    const md = renderStanceQualityCrossTab(scores, {
      stanceDimensionIds: ['D1', 'D2'],
      conditions: ['B-book', 'C-control'],
    })
    expect(md).toContain('| C-control | 0 | — | — |')
    expect(md).toContain('insufficient data')
  })
})

describe('writeDirectionalStats', () => {
  it('writes markdown to disk, creating parent directories', () => {
    const fp = join(mkdtempSync(join(tmpdir(), 'pb-')), 'nested', 'directional_stats.md')
    writeDirectionalStats('# hello\n', fp)
    expect(existsSync(fp)).toBe(true)
    expect(readFileSync(fp, 'utf8')).toContain('# hello')
  })
})
