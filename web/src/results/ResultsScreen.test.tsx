import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ResultsScreen } from './ResultsScreen'

function json(status: number, body: unknown) {
  return { ok: status >= 200 && status < 300, status, json: async () => body }
}

function usage(completion: number, reasoning: number) {
  return {
    promptTokens: 12,
    completionTokens: completion,
    cachedTokens: 0,
    reasoningTokens: reasoning,
  }
}

/**
 * 1 task (dubai) × 2 conditions (curt, warm) × 2 regens each.
 * Responses have distinct, recognizable text per regen so we can assert which
 * one is on screen; usage numbers are chosen so the metric means are clean.
 */
const dubaiRuns = {
  runs: [
    {
      runId: 'r1',
      experimentId: 'exp1',
      model: 'm',
      conditionLabel: 'curt',
      taskId: 'dubai',
      regenIndex: 0,
      status: 'ok',
      responseText: 'Curt regen zero answer here now',
      reasoning: 'Curt reasoning trace zero',
      usage: usage(700, 120),
      latencyMs: 610,
      providerRequestId: 'p1',
    },
    {
      runId: 'r2',
      experimentId: 'exp1',
      model: 'm',
      conditionLabel: 'curt',
      taskId: 'dubai',
      regenIndex: 1,
      status: 'ok',
      responseText: 'Curt regen one different words',
      reasoning: 'Curt reasoning trace one',
      usage: usage(740, 140),
      latencyMs: 620,
      providerRequestId: 'p2',
    },
    {
      runId: 'r3',
      experimentId: 'exp1',
      model: 'm',
      conditionLabel: 'warm',
      taskId: 'dubai',
      regenIndex: 0,
      status: 'ok',
      responseText: 'Warm regen zero gentle reply text',
      reasoning: 'Warm reasoning trace zero',
      usage: usage(800, 440),
      latencyMs: 613,
      providerRequestId: 'p3',
    },
    {
      runId: 'r4',
      experimentId: 'exp1',
      model: 'm',
      conditionLabel: 'warm',
      taskId: 'dubai',
      regenIndex: 1,
      status: 'ok',
      responseText: 'Warm regen one softer',
      reasoning: 'Warm reasoning trace one',
      usage: usage(760, 420),
      latencyMs: 590,
      providerRequestId: 'p4',
    },
  ],
}

function stubFetch(body: unknown, status = 200) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (/\/api\/experiments\/.+\/runs$/.test(url)) return json(status, body)
      throw new Error(`unexpected fetch: ${url}`)
    }),
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('ResultsScreen', () => {
  it('shows an empty state when experimentId is null', () => {
    render(<ResultsScreen experimentId={null} onContinue={vi.fn()} />)
    expect(screen.getByText(/run an experiment first/i)).toBeInTheDocument()
  })

  it('loads runs and renders both conditions with regen-0 responses', async () => {
    stubFetch(dubaiRuns)
    render(<ResultsScreen experimentId="exp1" onContinue={vi.fn()} />)

    // Both condition labels render (they appear in the compare grid heads).
    await waitFor(() => {
      expect(screen.getAllByText('curt').length).toBeGreaterThan(0)
    })
    expect(screen.getAllByText('warm').length).toBeGreaterThan(0)

    // Regen 0 responses are shown; regen 1 responses are not.
    expect(screen.getByText(/Curt regen zero answer/i)).toBeInTheDocument()
    expect(screen.getByText(/Warm regen zero gentle/i)).toBeInTheDocument()
    expect(screen.queryByText(/Curt regen one different/i)).toBeNull()
  })

  it('hides reasoning by default and reveals it when the chip is toggled', async () => {
    stubFetch(dubaiRuns)
    render(<ResultsScreen experimentId="exp1" onContinue={vi.fn()} />)

    await waitFor(() => {
      expect(screen.getByText(/Curt regen zero answer/i)).toBeInTheDocument()
    })

    // Reasoning hidden by default.
    expect(screen.queryByText(/Curt reasoning trace zero/i)).toBeNull()

    await userEvent.click(screen.getByRole('button', { name: /show reasoning/i }))

    // Now the reasoning traces for the shown (regen 0) responses appear.
    expect(screen.getByText(/Curt reasoning trace zero/i)).toBeInTheDocument()
    expect(screen.getByText(/Warm reasoning trace zero/i)).toBeInTheDocument()
  })

  it('switches the shown response when a different regen chip is clicked', async () => {
    stubFetch(dubaiRuns)
    render(<ResultsScreen experimentId="exp1" onContinue={vi.fn()} />)

    await waitFor(() => {
      expect(screen.getByText(/Curt regen zero answer/i)).toBeInTheDocument()
    })

    await userEvent.click(screen.getByRole('button', { name: /regen 1/i }))

    expect(screen.getByText(/Curt regen one different/i)).toBeInTheDocument()
    expect(screen.getByText(/Warm regen one softer/i)).toBeInTheDocument()
    expect(screen.queryByText(/Curt regen zero answer/i)).toBeNull()
  })

  it('shows a metrics table with both conditions and computed means', async () => {
    stubFetch(dubaiRuns)
    render(<ResultsScreen experimentId="exp1" onContinue={vi.fn()} />)

    await waitFor(() => {
      expect(screen.getByRole('table')).toBeInTheDocument()
    })
    const table = screen.getByRole('table')

    // Both conditions appear as rows.
    expect(within(table).getByText('curt')).toBeInTheDocument()
    expect(within(table).getByText('warm')).toBeInTheDocument()

    // curt reasoning mean = (120 + 140) / 2 = 130; warm = (440 + 420) / 2 = 430.
    expect(within(table).getByText('130')).toBeInTheDocument()
    expect(within(table).getByText('430')).toBeInTheDocument()
    // curt completion mean = (700 + 740) / 2 = 720; warm = (800 + 760) / 2 = 780.
    expect(within(table).getByText('720')).toBeInTheDocument()
    expect(within(table).getByText('780')).toBeInTheDocument()
  })

  it('calls onContinue when Continue to export is clicked', async () => {
    stubFetch(dubaiRuns)
    const onContinue = vi.fn()
    render(<ResultsScreen experimentId="exp1" onContinue={onContinue} />)

    const btn = await screen.findByRole('button', { name: /continue to export/i })
    await userEvent.click(btn)
    expect(onContinue).toHaveBeenCalledTimes(1)
  })
})
