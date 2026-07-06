import { describe, it, expect } from 'vitest'
import { parseReportConfig, KNOWN_CHART_IDS } from './reportConfig.js'

describe('parseReportConfig', () => {
  it('accepts a valid config (object)', () => {
    const c = parseReportConfig({ version: 1, charts: ['slope', 'strip'], skin: 'light' })
    expect(c.version).toBe(1)
    expect(c.charts).toEqual(['slope', 'strip'])
    expect(c.skin).toBe('light')
  })

  it('accepts a valid config (json string)', () => {
    const c = parseReportConfig(JSON.stringify({ version: 1, charts: ['map'], skin: 'dark' }))
    expect(c.charts).toEqual(['map'])
    expect(c.skin).toBe('dark')
  })

  it('rejects an unknown chart id', () => {
    expect(() => parseReportConfig({ version: 1, charts: ['slope', 'nope'], skin: 'light' })).toThrow()
  })

  it('rejects an unknown skin', () => {
    expect(() => parseReportConfig({ version: 1, charts: [], skin: 'rainbow' })).toThrow()
  })

  it('rejects a missing version', () => {
    expect(() => parseReportConfig({ charts: [], skin: 'light' })).toThrow()
  })

  it('exposes the seven canonical chart ids', () => {
    expect(KNOWN_CHART_IDS).toEqual(['slope', 'strip', 'bubble', 'radar', 'agree', 'flow', 'map'])
  })
})
