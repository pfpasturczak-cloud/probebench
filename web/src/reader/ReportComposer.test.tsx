import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ReportComposer } from './ReportComposer'
import type { ChartModule } from '../viz/charts/types'
import { twoByTwoScoreless, twoByTwoScored } from '../viz/__fixtures__/reportData'

function json(body: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body }
}

/** Two fake charts: one always available, one that requires scores. */
const alwaysChart: ChartModule = {
  meta: { id: 'slope', title: 'Always Chart', requires: () => ({ ok: true }) },
  render: () => () => {},
}
const needsScoresChart: ChartModule = {
  meta: {
    id: 'agree',
    title: 'Needs Scores Chart',
    requires: (d) => (d.runs.some((r) => r.judge) ? { ok: true } : { ok: false, reason: 'needs scores.json — run judging first' }),
  },
  render: () => () => {},
}
const FAKE_CHARTS = [alwaysChart, needsScoresChart]

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('ReportComposer', () => {
  it('defaults to all AVAILABLE charts when no composition is saved (GET 404)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ error: 'not found' }, 404)))
    render(<ReportComposer data={twoByTwoScoreless()} exportName="demo" charts={FAKE_CHARTS} />)

    await waitFor(() => {
      expect(screen.getByLabelText(/Always Chart/)).toBeChecked()
    })
    // scores-requiring chart is disabled and shows its reason
    const needs = screen.getByLabelText(/Needs Scores Chart/)
    expect(needs).toBeDisabled()
    expect(screen.getByText(/needs scores\.json/)).toBeInTheDocument()
  })

  it('reflects a saved composition from the GET', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json({ version: 1, charts: [], skin: 'light' })),
    )
    render(<ReportComposer data={twoByTwoScoreless()} exportName="demo" charts={FAKE_CHARTS} />)
    // saved charts is empty → Always Chart is unchecked even though available
    await waitFor(() => {
      expect(screen.getByLabelText(/Always Chart/)).not.toBeChecked()
    })
  })

  it('POSTs the new composition when a chart is toggled off', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'POST') return json({ ok: true })
      return json({ error: 'not found' }, 404) // initial GET
    })
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    render(<ReportComposer data={twoByTwoScoreless()} exportName="demo" charts={FAKE_CHARTS} />)

    await waitFor(() => expect(screen.getByLabelText(/Always Chart/)).toBeChecked())
    await user.click(screen.getByLabelText(/Always Chart/))

    await waitFor(() => {
      const postCall = fetchMock.mock.calls.find((c) => (c[1] as RequestInit | undefined)?.method === 'POST')
      expect(postCall).toBeTruthy()
      const body = JSON.parse((postCall![1] as RequestInit).body as string)
      expect(body.charts).not.toContain('slope')
    })
  })

  it('POSTs a skin change', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'POST') return json({ ok: true })
      return json({ error: 'not found' }, 404)
    })
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    render(<ReportComposer data={twoByTwoScoreless()} exportName="demo" charts={FAKE_CHARTS} />)

    await waitFor(() => expect(screen.getByLabelText(/Always Chart/)).toBeChecked())
    const darkRadio = screen.getByRole('radio', { name: /dark/i })
    await user.click(darkRadio)

    await waitFor(() => {
      const postCall = fetchMock.mock.calls.find((c) => (c[1] as RequestInit | undefined)?.method === 'POST')
      const body = JSON.parse((postCall![1] as RequestInit).body as string)
      expect(body.skin).toBe('dark')
    })
  })

  it('notifies the parent of the active composition', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ error: 'not found' }, 404)))
    const onChange = vi.fn()
    render(
      <ReportComposer data={twoByTwoScoreless()} exportName="demo" charts={FAKE_CHARTS} onChange={onChange} />,
    )
    await waitFor(() => {
      expect(onChange).toHaveBeenCalled()
      const last = onChange.mock.calls.at(-1)![0]
      expect(last.charts).toContain('slope') // available + default-on
    })
  })

  // Integration against the REAL registry: the scores-dependent charts must gate.
  it('gates flow and agree on the real registry when scores are absent', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ error: 'not found' }, 404)))
    render(<ReportComposer data={twoByTwoScoreless()} exportName="demo" />)
    await waitFor(() => {
      // slope is available (falls back to reasoning tokens)
      expect(screen.getByLabelText(/slopegraph/i)).toBeEnabled()
    })
    // flow + agree require scores → disabled with a reason
    expect(screen.getByLabelText(/flow/i)).toBeDisabled()
    expect(screen.getByLabelText(/agreement/i)).toBeDisabled()
    expect(screen.getAllByText(/needs scores\.json/i).length).toBeGreaterThanOrEqual(1)
  })

  it('enables flow and agree on the real registry when scores are present', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ error: 'not found' }, 404)))
    render(<ReportComposer data={twoByTwoScored()} exportName="demo" />)
    await waitFor(() => {
      expect(screen.getByLabelText(/flow/i)).toBeEnabled()
    })
    expect(screen.getByLabelText(/agreement/i)).toBeEnabled()
  })
})
