import { words } from './index.js'

/**
 * Basic size of a response: raw character count and tokenized word count.
 *
 * `chars` is `text.length` (UTF-16 code units); `words` uses the shared
 * tokenizer so it matches every other lexical metric.
 */
export function responseLength(text: string): { chars: number; words: number } {
  return { chars: text.length, words: words(text).length }
}
