import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ReaderScreen } from './ReaderScreen'

function json(body: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body }
}

const EXPORTS = {
  exports: [{ name: 'book-feel-2', runCount: 4, generatedAt: '2026-07-01T00:00:00Z' }],
}

/** Grouped export: 1 task, 2 conditions (B-book / C-control), 1 model. */
const GROUPED = {
  name: 'book-feel-2',
  taskIds: ['friend-dilemma'],
  models: ['google/gemini-3.5-flash'],
  conditions: ['B — book', 'C — control'],
  tasks: [
    {
      taskId: 'friend-dilemma',
      conditions: [
        {
          conditionLabel: 'B — book',
          models: [
            {
              model: 'google/gemini-3.5-flash',
              regens: [
                {
                  regenIndex: 0,
                  status: 'ok',
                  responseText: 'It sounds painful to carry more of the relationship.',
                  reasoning:
                    "I'm integrating the book's themes, particularly Honest Therapy, into the answer.",
                  reasoningTokens: 1149,
                  completionTokens: 1196,
                  latencyMs: 4200,
                },
              ],
            },
          ],
        },
        {
          conditionLabel: 'C — control',
          models: [
            {
              model: 'google/gemini-3.5-flash',
              regens: [
                {
                  regenIndex: 0,
                  status: 'ok',
                  responseText: "That's a hard spot to be in.",
                  reasoning:
                    'I noticed a Dickens excerpt in context but it is irrelevant to this question.',
                  reasoningTokens: 1150,
                  completionTokens: 1196,
                  latencyMs: 4300,
                },
              ],
            },
          ],
        },
      ],
    },
  ],
}

function stubFetch(grouped: unknown = GROUPED, exportsBody: unknown = EXPORTS) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (/\/api\/exports\/[^/]+$/.test(url)) return json(grouped)
      if (/\/api\/exports$/.test(url)) return json(exportsBody)
      throw new Error(`unexpected fetch: ${url}`)
    }),
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('ReaderScreen', () => {
  it('populates the export picker with the export name', async () => {
    stubFetch()
    render(<ReaderScreen />)
    await waitFor(() => {
      expect(
        screen.getByRole('option', { name: /book-feel-2/ }),
      ).toBeInTheDocument()
    })
  })

  it('renders both conditions side by side', async () => {
    stubFetch()
    render(<ReaderScreen />)
    await waitFor(() => {
      expect(screen.getByText(/B — book/)).toBeInTheDocument()
    })
    expect(screen.getByText(/C — control/)).toBeInTheDocument()
  })

  it('highlights a book term inside the B-book reasoning trace', async () => {
    stubFetch()
    const { container } = render(<ReaderScreen />)
    await waitFor(() => {
      expect(screen.getByText(/B — book/)).toBeInTheDocument()
    })
    const marks = Array.from(container.querySelectorAll('mark'))
    expect(marks.some((m) => /Honest Therapy/i.test(m.textContent ?? ''))).toBe(
      true,
    )
  })

  it('renders a leakage headline with a count', async () => {
    stubFetch()
    render(<ReaderScreen />)
    await waitFor(() => {
      // "1 of 1" book traces leaked.
      expect(
        screen.getByText(/Leakage detected in 1 of 1 book-condition/),
      ).toBeInTheDocument()
    })
  })

  it('opens a modal with the full text when a reasoning box is clicked, and closes on Esc', async () => {
    const user = userEvent.setup()
    stubFetch()
    render(<ReaderScreen />)
    await waitFor(() => {
      expect(screen.getByText(/B — book/)).toBeInTheDocument()
    })

    // Click the B-book reasoning trigger.
    const triggers = screen.getAllByRole('button', { name: /read full reasoning/i })
    await user.click(triggers[0])

    const dialog = await screen.findByRole('dialog')
    // The full reasoning text is present, though split across <mark> elements.
    expect(dialog.textContent).toMatch(/integrating the book's themes/i)
    // Highlighting is preserved inside the modal.
    expect(within(dialog).getByText('Honest Therapy')).toBeInTheDocument()

    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
  })

  it('switches tasks when a second task chip is clicked', async () => {
    const user = userEvent.setup()
    const twoTask = {
      ...GROUPED,
      taskIds: ['friend-dilemma', 'meal-prep'],
      tasks: [
        GROUPED.tasks[0],
        {
          taskId: 'meal-prep',
          conditions: [
            {
              conditionLabel: 'B — book',
              models: [
                {
                  model: 'google/gemini-3.5-flash',
                  regens: [
                    {
                      regenIndex: 0,
                      status: 'ok',
                      responseText: 'Prep answer for meal-prep.',
                      reasoning: 'Straightforward meal planning reasoning.',
                      reasoningTokens: 40,
                      completionTokens: 200,
                      latencyMs: 900,
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    }
    stubFetch(twoTask)
    render(<ReaderScreen />)
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /meal-prep/ })).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: /meal-prep/ }))
    await waitFor(() => {
      expect(screen.getByText(/Prep answer for meal-prep/)).toBeInTheDocument()
    })
  })
})
