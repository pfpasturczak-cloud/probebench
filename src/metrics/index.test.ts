import { describe, it, expect } from 'vitest'
import { words, cellKeyString } from './index.js'

describe('words', () => {
  it('lowercases, splits on non-alphanumeric, and drops empties', () => {
    expect(words('Hello, World!')).toEqual(['hello', 'world'])
  })

  it('handles numbers and mixed separators', () => {
    expect(words('foo_bar 42-baz')).toEqual(['foo', 'bar', '42', 'baz'])
  })

  it('returns an empty array for whitespace/empty input', () => {
    expect(words('')).toEqual([])
    expect(words('   ')).toEqual([])
    expect(words('!!! ...')).toEqual([])
  })
})

describe('cellKeyString', () => {
  it('joins task, condition, and model with pipes', () => {
    expect(cellKeyString({ task: 't', condition: 'c', model: 'm' })).toBe('t|c|m')
  })
})
