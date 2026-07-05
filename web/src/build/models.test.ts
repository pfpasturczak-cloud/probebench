import { describe, it, expect } from 'vitest'
import { KNOWN_MODELS } from './models'

describe('KNOWN_MODELS', () => {
  it('offers DeepSeek V4 Pro and Flash as selectable models', () => {
    expect(KNOWN_MODELS).toContain('deepseek/deepseek-v4-pro-20260423')
    expect(KNOWN_MODELS).toContain('deepseek/deepseek-v4-flash-20260423')
  })
})
