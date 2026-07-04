import { expect, test } from 'vitest'
import { VERSION } from './index.js'

test('exports a version constant', () => {
  expect(VERSION).toBe('0.1.0')
})
