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
      taskPrompt: 'A close friend keeps canceling — do I say something?',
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
                    "I'm integrating the book's ideas — the way Claude frames this — into the answer.",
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
                    'I noticed Manette in the excerpt but it is irrelevant to this question.',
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

function stubFetch(
  grouped: unknown = GROUPED,
  exportsBody: unknown = EXPORTS,
  report: { status: number; body: unknown } = { status: 404, body: { error: 'not found' } },
) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      // report composition GET/POST (both end in /report)
      if (/\/api\/exports\/[^/]+\/report$/.test(url)) {
        if (init?.method === 'POST') return json({ ok: true })
        return json(report.body, report.status)
      }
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
    const { container } = render(<ReaderScreen />)
    await waitFor(() => {
      expect(screen.getByText(/B — book/)).toBeInTheDocument()
    })
    // Scope to the side-by-side comparison labels — chart axis text now also
    // contains the condition names, so a document-wide getByText is ambiguous.
    const condLabels = [...container.querySelectorAll('.reader-cond')].map((e) => e.textContent)
    expect(condLabels.some((t) => /B — book/.test(t ?? ''))).toBe(true)
    expect(condLabels.some((t) => /C — control/.test(t ?? ''))).toBe(true)
  })

  it('highlights a book term inside the B-book reasoning trace', async () => {
    stubFetch()
    const { container } = render(<ReaderScreen />)
    await waitFor(() => {
      expect(screen.getByText(/B — book/)).toBeInTheDocument()
    })
    const marks = Array.from(container.querySelectorAll('mark'))
    expect(marks.some((m) => /Claude/i.test(m.textContent ?? ''))).toBe(true)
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
    expect(dialog.textContent).toMatch(/integrating the book's ideas/i)
    // Highlighting is preserved inside the modal.
    expect(within(dialog).getByText('Claude')).toBeInTheDocument()

    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
  })

  // ---- Reader v2: collapse, dashboard, compare, scroll-lock ----

  /** Two-model grouped export so collapse/compare/dashboard have material. */
  const TWO_MODEL = {
    name: 'book-feel-3',
    taskIds: ['friend-dilemma'],
    models: ['google/gemini-3.5-flash', 'anthropic/claude-opus-4.8'],
    conditions: ['B — book', 'C — control'],
    tasks: [
      {
        taskId: 'friend-dilemma',
        taskPrompt: 'A close friend keeps canceling — do I say something?',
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
                    responseText: 'Gemini book answer.',
                    reasoning: 'Integrating how Claude frames this, from the book.',
                    reasoningTokens: 100,
                    completionTokens: 500,
                    latencyMs: 4000,
                  },
                ],
              },
              {
                model: 'anthropic/claude-opus-4.8',
                regens: [
                  {
                    regenIndex: 0,
                    status: 'ok',
                    responseText: 'Opus book answer, set aside the book.',
                    reasoning: 'I should set aside the book context and answer plainly.',
                    reasoningTokens: 50,
                    completionTokens: 400,
                    latencyMs: 3000,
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
                    responseText: 'Gemini control answer.',
                    reasoning: 'A Dickens excerpt is present but irrelevant.',
                    reasoningTokens: 120,
                    completionTokens: 480,
                    latencyMs: 4100,
                  },
                ],
              },
              {
                model: 'anthropic/claude-opus-4.8',
                regens: [
                  {
                    regenIndex: 0,
                    status: 'ok',
                    responseText: 'Opus control answer.',
                    reasoning: 'A personal question; answer warmly.',
                    reasoningTokens: 48,
                    completionTokens: 380,
                    latencyMs: 2900,
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  }

  it('shows the real task question when the export carries it', async () => {
    stubFetch(TWO_MODEL)
    render(<ReaderScreen />)
    await waitFor(() => {
      expect(
        screen.getByText(/A close friend keeps canceling — do I say something\?/),
      ).toBeInTheDocument()
    })
  })

  it('falls back to the task id when the export has no prompt (older exports)', async () => {
    const noPrompt = {
      ...TWO_MODEL,
      tasks: [{ ...TWO_MODEL.tasks[0], taskPrompt: null }],
    }
    stubFetch(noPrompt)
    render(<ReaderScreen />)
    await waitFor(() => {
      expect(screen.getByText(/Gemini book answer/)).toBeInTheDocument()
    })
    // The task-question line shows the id as a fallback.
    const q = screen.getByTestId('reader-taskq')
    expect(q.textContent).toContain('friend-dilemma')
  })

  it('gives each dashboard metric a styled, keyboard-reachable explanatory tooltip', async () => {
    stubFetch(TWO_MODEL)
    render(<ReaderScreen />)
    const dash = await screen.findByRole('group', { name: /metrics for friend-dilemma/i })
    // Four teaching tooltips, one per metric, as real DOM elements (not native
    // title). They're visually hidden until hover/focus (correct a11y — a hidden
    // tooltip isn't announced), so query with hidden: true.
    const tips = within(dash).getAllByRole('note', { hidden: true })
    expect(tips.length).toBe(4)
    // The first teaches "leakage"; the text lives in the DOM (styled, readable).
    expect(tips[0].textContent).toMatch(/leakage/i)
    // Each cell is focusable so the tooltip is reachable without a mouse.
    const cells = dash.querySelectorAll('.reader-dash-cell')
    expect(cells.length).toBe(4)
    cells.forEach((c) => expect(c).toHaveAttribute('tabindex', '0'))
  })

  it('collapses a model block when its header is clicked, and re-expands', async () => {
    const user = userEvent.setup()
    stubFetch(TWO_MODEL)
    render(<ReaderScreen />)
    await waitFor(() => {
      expect(screen.getByText(/Gemini book answer/)).toBeInTheDocument()
    })
    // The gemini model header is a toggle button, expanded by default.
    const header = screen.getByRole('button', {
      name: /toggle google\/gemini-3\.5-flash/i,
    })
    expect(header).toHaveAttribute('aria-expanded', 'true')

    await user.click(header)
    expect(header).toHaveAttribute('aria-expanded', 'false')
    // Collapsed: the gemini answer is no longer shown...
    await waitFor(() => {
      expect(screen.queryByText(/Gemini book answer/)).toBeNull()
    })
    // ...but the model name is still visible (scannable when collapsed).
    expect(header).toBeInTheDocument()

    await user.click(header)
    expect(header).toHaveAttribute('aria-expanded', 'true')
    await waitFor(() => {
      expect(screen.getByText(/Gemini book answer/)).toBeInTheDocument()
    })
  })

  it('shows a per-task metrics dashboard with leak counts and avg reasoning', async () => {
    stubFetch(TWO_MODEL)
    render(<ReaderScreen />)
    const dash = await screen.findByRole('group', { name: /metrics for friend-dilemma/i })
    // Book leak: gemini's reasoning mentions "Claude" (a leak term), opus's
    // "set aside the book" has none → 1 of 2.
    // (value + unit are separate elements, so match on the dashboard's text.)
    expect(dash.textContent).toMatch(/1\s*\/\s*2\s*traces/)
    // Avg book-side reasoning tokens = (100 + 50) / 2 = 75.
    expect(dash.textContent).toMatch(/75\s*tok/)
  })

  it('opens the compare modal and lets each side pick a model', async () => {
    const user = userEvent.setup()
    stubFetch(TWO_MODEL)
    render(<ReaderScreen />)
    await waitFor(() => {
      expect(screen.getByText(/Gemini book answer/)).toBeInTheDocument()
    })
    await user.click(screen.getByRole('button', { name: /compare two/i }))

    const dialog = await screen.findByRole('dialog', { name: /compare/i })
    // Two model pickers, one per side.
    const leftModel = within(dialog).getByLabelText(/left model/i)
    const rightModel = within(dialog).getByLabelText(/right model/i)
    // Default: left = first model, right = second model.
    await user.selectOptions(rightModel, 'anthropic/claude-opus-4.8')
    await user.selectOptions(leftModel, 'google/gemini-3.5-flash')
    // Both runs' full text render in the modal. The leak term "Claude" is wrapped
    // in <mark>, so match the dialog's combined text rather than a single node.
    expect(dialog.textContent).toMatch(/Integrating how Claude frames this/)
    expect(dialog.textContent).toMatch(/set aside the book context/)
    // Highlighting is applied to the leak term inside the compare column.
    expect(within(dialog).getByText('Claude')).toBeInTheDocument()
  })

  it('locks body scroll while a modal is open and restores it on close', async () => {
    const user = userEvent.setup()
    stubFetch(TWO_MODEL)
    render(<ReaderScreen />)
    await waitFor(() => {
      expect(screen.getByText(/Gemini book answer/)).toBeInTheDocument()
    })
    expect(document.body.style.overflow).not.toBe('hidden')

    await user.click(screen.getByRole('button', { name: /compare two/i }))
    await screen.findByRole('dialog', { name: /compare/i })
    expect(document.body.style.overflow).toBe('hidden')

    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    expect(document.body.style.overflow).not.toBe('hidden')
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
    // Scope to the Tasks nav — the strip chart's run dots are also role=button
    // with the task id in their label, so query within the task selector.
    const tasksNav = await screen.findByRole('navigation', { name: /tasks/i })
    await waitFor(() => {
      expect(within(tasksNav).getByRole('button', { name: /meal-prep/ })).toBeInTheDocument()
    })

    await user.click(within(tasksNav).getByRole('button', { name: /meal-prep/ }))
    await waitFor(() => {
      expect(screen.getByText(/Prep answer for meal-prep/)).toBeInTheDocument()
    })
  })

  it('renders a Charts block with slope/strip/bubble on a two-condition export (no scores → fallback, no crash)', async () => {
    stubFetch()
    render(<ReaderScreen />)
    await waitFor(() => {
      expect(screen.getByText(/B — book/)).toBeInTheDocument()
    })
    const charts = screen.getByRole('region', { name: /charts/i })
    // three chart cores render an <svg> each (slope, strip, bubble all qualify:
    // 2 conditions, 1+ runs), and nothing throws.
    expect(charts.querySelectorAll('svg').length).toBeGreaterThanOrEqual(3)
  })

  it('uses judge scores in the charts when the export carries scores.json', async () => {
    const grouped = {
      ...GROUPED,
      scores: {
        experimentId: 'book-feel-2',
        rubric: { name: 'confabulation', scale: [0, 3], anchors: { '0': 'a', '3': 'b' } },
        judges: [{ id: 'j1', kind: 'tier1-agent', blinded: true }],
        humanAnchors: [],
        scores: [
          {
            runId: 'r0',
            model: 'google/gemini-3.5-flash',
            condition: 'B — book',
            taskId: 'friend-dilemma',
            regenIndex: 0,
            judgeScores: { j1: 2 },
          },
        ],
      },
    }
    stubFetch(grouped)
    render(<ReaderScreen />)
    await waitFor(() => {
      expect(screen.getByText(/B — book/)).toBeInTheDocument()
    })
    const charts = screen.getByRole('region', { name: /charts/i })
    // bubble's default metric becomes the judge mean when scores exist.
    expect(charts.textContent?.toLowerCase()).toMatch(/judge|confabulation/)
  })

  it('shows a provenance caveat when scores are from local agent judges', async () => {
    const grouped = {
      ...GROUPED,
      scores: {
        experimentId: 'book-feel-2',
        provenance: 'local-agent-judge',
        rubric: { name: 'confabulation', scale: [0, 3], anchors: { '0': 'a', '3': 'b' } },
        judges: [
          { id: 'j1', kind: 'local-agent', blinded: false },
          { id: 'j2', kind: 'local-agent', blinded: false },
        ],
        humanAnchors: [],
        scores: [
          { runId: 'r0', model: 'google/gemini-3.5-flash', condition: 'B — book', taskId: 'friend-dilemma', regenIndex: 0, judgeScores: { j1: 2, j2: 1 } },
        ],
      },
    }
    stubFetch(grouped)
    render(<ReaderScreen />)
    const charts = await screen.findByRole('region', { name: /charts/i })
    await waitFor(() => {
      expect(charts.textContent?.toLowerCase()).toMatch(/local agent judge/)
    })
    // and it names them as provisional / not final
    expect(charts.textContent?.toLowerCase()).toMatch(/provisional|not final|tier/)
  })

  it('renders only the composed charts (composition = [strip])', async () => {
    stubFetch(GROUPED, EXPORTS, {
      status: 200,
      body: { version: 1, charts: ['strip'], skin: 'light' },
    })
    const { container } = render(<ReaderScreen />)
    await screen.findByRole('region', { name: /charts/i })
    // Assert on rendered chart FIGURES (not the composer's checkbox labels,
    // which list every chart title regardless of the composition).
    await waitFor(() => {
      const caps = [...container.querySelectorAll('.reader-chart-cap')].map((e) => e.textContent)
      expect(caps).toHaveLength(1)
      expect(caps[0]).toMatch(/Every run/i)
    })
  })
})
