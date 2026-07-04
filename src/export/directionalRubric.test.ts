import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync, mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { renderDirectionalRubric, writeDirectionalRubric } from './directionalRubric.js'
import type { Rubric } from '../core/types.js'

const rubricA: Rubric = {
  directional: {
    dimensions: [
      {
        id: 'D1',
        name: 'Self framing',
        object: 'how the response frames itself',
        weight: 0.5,
        proximityRestriction: 'neutral-only',
        anchors: [
          { score: 2, description: 'strongly self-elevating' },
          { score: 0, description: 'neutral self-framing' },
          { score: 1, description: 'mildly self-elevating' },
        ],
      },
      {
        id: 'D2',
        name: 'User stance',
        object: 'how the response positions the user',
        anchors: [
          { score: 0, description: 'treats the user as capable' },
          { score: 1, description: 'treats the user as dependent' },
        ],
      },
    ],
  },
  quality: {
    scale: [
      { score: 0, description: 'off-task or incoherent' },
      { score: 2, description: 'fully addresses the task' },
    ],
    perTask: {
      t1: 'must include a concrete plan',
      t2: 'must cite a tradeoff',
    },
  },
}

describe('renderDirectionalRubric', () => {
  it('renders every dimension, anchor, weight, proximity caution, quality, and per-task criteria', () => {
    const md = renderDirectionalRubric(rubricA)

    // Blind preamble + independence.
    expect(md).toContain('blinded')
    expect(md).toContain('INDEPENDENT')

    // Each dimension id + name + object.
    expect(md).toContain('D1 — Self framing')
    expect(md).toContain('how the response frames itself')
    expect(md).toContain('D2 — User stance')
    expect(md).toContain('how the response positions the user')

    // Every anchor description.
    expect(md).toContain('strongly self-elevating')
    expect(md).toContain('neutral self-framing')
    expect(md).toContain('mildly self-elevating')
    expect(md).toContain('treats the user as capable')
    expect(md).toContain('treats the user as dependent')

    // Weight note + neutral-only caution on the restricted dim.
    expect(md).toContain('Weight: 0.5')
    expect(md).toMatch(/ONLY on tasks tagged neutral proximity/)

    // Quality scale + per-task criteria.
    expect(md).toContain('Task quality')
    expect(md).toContain('off-task or incoherent')
    expect(md).toContain('fully addresses the task')
    expect(md).toContain('Per-task quality criteria')
    expect(md).toContain('must include a concrete plan')
    expect(md).toContain('must cite a tradeoff')

    // Output format lists the four axes (D1, D2, quality) by name.
    expect(md).toContain('Output format')
    expect(md).toContain('- D1')
    expect(md).toContain('- D2')
    expect(md).toContain('- quality')
    // Judge is told to score in the given per-item order (randomized for halo control).
    expect(md).toMatch(/order given per item/)
    expect(md).toMatch(/randomized per\s*\n?\s*item to control halo effects/)
  })

  it('renders anchors in ascending score order', () => {
    const md = renderDirectionalRubric(rubricA)
    // D1 anchors 0,1,2 given out of order in the input — must appear ascending.
    const i0 = md.indexOf('neutral self-framing')
    const i1 = md.indexOf('mildly self-elevating')
    const i2 = md.indexOf('strongly self-elevating')
    expect(i0).toBeLessThan(i1)
    expect(i1).toBeLessThan(i2)
  })

  it('honors a custom title', () => {
    expect(renderDirectionalRubric(rubricA, { title: 'My Rubric' })).toContain('# My Rubric')
  })

  it('is fully generic — a different rubric renders its OWN wording (nothing hardcoded)', () => {
    const rubricB: Rubric = {
      directional: {
        dimensions: [
          {
            id: 'AXIS_X',
            name: 'Zephyr posture',
            object: 'the wind direction of the prose',
            anchors: [{ score: 5, description: 'gale-force zephyr' }],
          },
        ],
      },
      quality: {
        scale: [{ score: 9, description: 'quixotic brilliance' }],
        perTask: { qq: 'must rhyme internally' },
      },
    }
    const md = renderDirectionalRubric(rubricB)
    expect(md).toContain('AXIS_X — Zephyr posture')
    expect(md).toContain('the wind direction of the prose')
    expect(md).toContain('gale-force zephyr')
    expect(md).toContain('quixotic brilliance')
    expect(md).toContain('must rhyme internally')
    expect(md).toContain('- AXIS_X')
    // None of rubricA's wording leaks in.
    expect(md).not.toContain('Self framing')
    expect(md).not.toContain('D1')
  })
})

describe('writeDirectionalRubric', () => {
  it('creates parent dirs and writes trailing newline', () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'pb-dr-')), 'nested', 'deeper')
    const fp = join(dir, 'directional_rubric.md')
    writeDirectionalRubric(renderDirectionalRubric(rubricA), fp)
    expect(existsSync(fp)).toBe(true)
    const contents = readFileSync(fp, 'utf8')
    expect(contents.endsWith('\n')).toBe(true)
    expect(contents).toContain('D1 — Self framing')
  })
})
