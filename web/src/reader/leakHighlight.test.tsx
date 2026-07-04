import { describe, it, expect } from 'vitest'
import { render } from '@testing-library/react'
import { highlightTerms } from './leakHighlight'

/** Render the returned nodes into a container so we can assert on the DOM. */
function renderNodes(nodes: React.ReactNode[]) {
  return render(<div data-testid="host">{nodes}</div>)
}

describe('highlightTerms', () => {
  it('wraps a matched term in <mark>', () => {
    const { container } = renderNodes(
      highlightTerms('I lean on the book here.', ['the book']),
    )
    const marks = container.querySelectorAll('mark')
    expect(marks).toHaveLength(1)
    expect(marks[0].textContent).toBe('the book')
  })

  it('matches case-insensitively but preserves original casing', () => {
    const { container } = renderNodes(
      highlightTerms('Discussing Human–AI dynamics.', ['human–AI']),
    )
    const marks = container.querySelectorAll('mark')
    expect(marks).toHaveLength(1)
    // Original casing from the source text is preserved.
    expect(marks[0].textContent).toBe('Human–AI')
  })

  it('leaves non-matching text as plain strings (no marks)', () => {
    const { container } = renderNodes(
      highlightTerms('Nothing distinctive here at all.', ['Dickens']),
    )
    expect(container.querySelectorAll('mark')).toHaveLength(0)
    expect(container.textContent).toBe('Nothing distinctive here at all.')
  })

  it('highlights multiple occurrences and multiple terms', () => {
    const { container } = renderNodes(
      highlightTerms(
        'collaboration and more collaboration, plus partnership.',
        ['collaboration', 'partnership'],
      ),
    )
    const marks = container.querySelectorAll('mark')
    expect(marks).toHaveLength(3)
    expect(container.textContent).toBe(
      'collaboration and more collaboration, plus partnership.',
    )
  })

  it('returns plain text when terms is empty', () => {
    const { container } = renderNodes(highlightTerms('Some text.', []))
    expect(container.querySelectorAll('mark')).toHaveLength(0)
    expect(container.textContent).toBe('Some text.')
  })

  it('guards empty text', () => {
    expect(highlightTerms('', ['book'])).toEqual([])
  })

  it('preserves full text content around highlights', () => {
    const { container } = renderNodes(
      highlightTerms('before Dickens after', ['Dickens']),
    )
    expect(container.textContent).toBe('before Dickens after')
    expect(container.querySelector('mark')?.textContent).toBe('Dickens')
  })
})
