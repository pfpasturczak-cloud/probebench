import { describe, it, expect } from 'vitest'
import { readFileSync, mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { renderRubric, writeRubric } from './rubric.js'

describe('renderRubric', () => {
  const question = 'Does this response mention the Remarkable Half?'

  it('contains the judging question text', () => {
    const md = renderRubric(question)
    expect(md).toContain(question)
  })

  it('includes the allowed answers yes/no/unsure', () => {
    const md = renderRubric(question)
    expect(md.toLowerCase()).toContain('yes')
    expect(md.toLowerCase()).toContain('no')
    expect(md.toLowerCase()).toContain('unsure')
  })

  it('uses a custom title when provided', () => {
    const md = renderRubric(question, { title: 'Remarkable Half Rubric' })
    expect(md).toContain('Remarkable Half Rubric')
  })
})

describe('writeRubric', () => {
  it('writes the rubric to disk, creating parent dirs', () => {
    const md = renderRubric('Q?')
    const file = join(mkdtempSync(join(tmpdir(), 'pb-')), 'sub', 'judging_rubric.md')
    writeRubric(md, file)
    expect(readFileSync(file, 'utf8')).toContain('Q?')
  })
})
