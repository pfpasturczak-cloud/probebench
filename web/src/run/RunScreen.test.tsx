import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { RunScreen } from './RunScreen'

function json(status: number, body: unknown) {
  return { ok: status >= 200 && status < 300, status, json: async () => body }
}

const doneStatus = {
  counts: { ok: 2 },
  spendUsd: 0.01,
  ceiling: 1,
  running: false,
}

const twoRuns = {
  runs: [
    {
      conditionLabel: 'curt',
      taskId: 't1',
      regenIndex: 0,
      status: 'ok',
      responseText: 'a',
      reasoning: null,
      usage: {
        promptTokens: 100,
        completionTokens: 562,
        cachedTokens: 0,
        reasoningTokens: 126,
      },
      latencyMs: 610,
    },
    {
      conditionLabel: 'warm',
      taskId: 't1',
      regenIndex: 0,
      status: 'ok',
      responseText: 'b',
      reasoning: null,
      usage: {
        promptTokens: 100,
        completionTokens: 800,
        cachedTokens: 0,
        reasoningTokens: 441,
      },
      latencyMs: 613,
    },
  ],
}

/** Route a mocked fetch by URL + method. */
function routeFetch(handlers: {
  run?: (id: string) => ReturnType<typeof json>
  status?: () => ReturnType<typeof json>
  runs?: () => ReturnType<typeof json>
}) {
  return vi.fn(async (url: string, init?: { method?: string }) => {
    const method = init?.method ?? 'GET'
    if (method === 'POST' && /\/api\/run\//.test(url)) {
      return handlers.run?.('id') ?? json(200, { started: true })
    }
    if (/\/api\/status\//.test(url)) {
      return handlers.status?.() ?? json(200, doneStatus)
    }
    if (/\/api\/experiments\/.+\/runs$/.test(url)) {
      return handlers.runs?.() ?? json(200, twoRuns)
    }
    throw new Error(`unexpected fetch: ${method} ${url}`)
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('RunScreen', () => {
  it('shows an empty state when experimentId is null', () => {
    render(<RunScreen experimentId={null} onViewResults={vi.fn()} />)
    expect(screen.getByText(/freeze an experiment first/i)).toBeInTheDocument()
  })

  it('starts the run, renders progress, spend, the runs table and view-results', async () => {
    const onViewResults = vi.fn()
    vi.stubGlobal(
      'fetch',
      routeFetch({
        run: () => json(200, { started: true }),
        status: () => json(200, doneStatus),
        runs: () => json(200, twoRuns),
      }),
    )

    render(<RunScreen experimentId="exp1" onViewResults={onViewResults} pollIntervalMs={10} />)

    // Progress: 2 / 2 runs complete.
    await waitFor(() => {
      expect(screen.getByText(/2 runs complete/i)).toBeInTheDocument()
    })
    // Spend metrics.
    expect(screen.getByText(/\$0\.0100/)).toBeInTheDocument()
    expect(screen.getByText(/\$1\.00 ceiling/)).toBeInTheDocument()

    // Runs table rows.
    await waitFor(() => {
      expect(screen.getByText('curt')).toBeInTheDocument()
    })
    expect(screen.getByText('warm')).toBeInTheDocument()
    expect(screen.getByText('562')).toBeInTheDocument()
    expect(screen.getByText('610 ms')).toBeInTheDocument()

    // View results button wired.
    const btn = await screen.findByRole('button', { name: /view results/i })
    await userEvent.click(btn)
    expect(onViewResults).toHaveBeenCalledTimes(1)
  })

  it('surfaces view-results (with an incomplete note) when a run halts early', async () => {
    // Stopped (running:false) but not everything ran — e.g. ceiling halt: 4 total,
    // only 2 ok, 2 still pending. The user must still be able to view results.
    const haltedStatus = {
      counts: { ok: 2, pending: 2 },
      spendUsd: 1,
      ceiling: 1,
      running: false,
    }
    const onViewResults = vi.fn()
    vi.stubGlobal(
      'fetch',
      routeFetch({
        run: () => json(200, { started: true }),
        status: () => json(200, haltedStatus),
        runs: () => json(200, twoRuns),
      }),
    )

    render(<RunScreen experimentId="exp1" onViewResults={onViewResults} pollIntervalMs={10} />)

    // The incomplete note explains the halt...
    await waitFor(() => {
      expect(screen.getByText(/not completed/i)).toBeInTheDocument()
    })
    // ...and view-results is still offered.
    const btn = await screen.findByRole('button', { name: /view results/i })
    await userEvent.click(btn)
    expect(onViewResults).toHaveBeenCalledTimes(1)
  })

  it('proceeds to polling when the run is already running', async () => {
    vi.stubGlobal(
      'fetch',
      routeFetch({
        run: () => json(200, { started: false, alreadyRunning: true }),
      }),
    )

    render(<RunScreen experimentId="exp1" onViewResults={vi.fn()} pollIntervalMs={10} />)

    await waitFor(() => {
      expect(screen.getByText(/2 runs complete/i)).toBeInTheDocument()
    })
    // "curt" comes from the SEPARATE runs fetch, not the status fetch that
    // produced "2 runs complete" — so it needs its own waitFor. A synchronous
    // getByText here races the runs fetch and fails intermittently under load.
    await waitFor(() => {
      expect(screen.getByText('curt')).toBeInTheDocument()
    })
  })

  it('shows a clear error gate when the run start returns 400 (missing key)', async () => {
    vi.stubGlobal(
      'fetch',
      routeFetch({
        run: () =>
          json(400, {
            error: 'OPENROUTER_API_KEY is not set — add it to .env',
          }),
      }),
    )

    render(<RunScreen experimentId="exp1" onViewResults={vi.fn()} pollIntervalMs={10} />)

    await waitFor(() => {
      expect(screen.getByText(/OPENROUTER_API_KEY is not set/i)).toBeInTheDocument()
    })
    // No runs table when the start failed.
    expect(screen.queryByRole('table')).toBeNull()
  })
})
