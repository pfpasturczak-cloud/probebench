import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ExportScreen } from './ExportScreen'

function json(status: number, body: unknown) {
  return { ok: status >= 200 && status < 300, status, json: async () => body }
}

function stubFetch(body: unknown, status = 200) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (/\/api\/export\/.+$/.test(url)) return json(status, body)
      throw new Error(`unexpected fetch: ${url}`)
    }),
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('ExportScreen', () => {
  it('shows an empty state and no export button when experimentId is null', () => {
    render(<ExportScreen experimentId={null} />)
    expect(
      screen.getByText(/freeze and run an experiment first/i),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: /export all/i }),
    ).not.toBeInTheDocument()
  })

  it('exports and renders the artifact list with descriptions and the output path', async () => {
    stubFetch({
      outDir: '/x/out/probe',
      files: [
        'dataset.jsonl',
        'key.json',
        'manifest.json',
        'blinded_pack/batch_01.json',
      ],
    })
    render(<ExportScreen experimentId="exp1" />)

    await userEvent.click(screen.getByRole('button', { name: /export all/i }))

    await waitFor(() => {
      expect(screen.getByText('dataset.jsonl')).toBeInTheDocument()
    })
    expect(screen.getByText('key.json')).toBeInTheDocument()
    expect(screen.getByText('manifest.json')).toBeInTheDocument()
    expect(screen.getByText('blinded_pack/batch_01.json')).toBeInTheDocument()

    // Descriptions for known filenames.
    expect(screen.getByText('every run, fully labelled')).toBeInTheDocument()
    expect(
      screen.getByText('the un-blinding key — kept separate'),
    ).toBeInTheDocument()
    expect(
      screen.getByText('config hash, tokenizer, prices, orderings'),
    ).toBeInTheDocument()
    expect(
      screen.getByText('responses with labels stripped, for judging'),
    ).toBeInTheDocument()

    // Output path shown.
    expect(screen.getByText(/\/x\/out\/probe/)).toBeInTheDocument()
  })

  it('shows an inline error on a 404 response', async () => {
    stubFetch({ error: 'experiment not found' }, 404)
    render(<ExportScreen experimentId="missing" />)

    await userEvent.click(screen.getByRole('button', { name: /export all/i }))

    await waitFor(() => {
      expect(screen.getByText(/experiment not found/i)).toBeInTheDocument()
    })
  })

  it('copies the output path to the clipboard', async () => {
    stubFetch({ outDir: '/x/out/probe', files: ['dataset.jsonl'] })
    const writeText = vi.fn().mockResolvedValue(undefined)
    // Stub only clipboard so user-event still has the real navigator.
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    })

    render(<ExportScreen experimentId="exp1" />)
    await userEvent.click(screen.getByRole('button', { name: /export all/i }))

    await waitFor(() => {
      expect(screen.getByText('dataset.jsonl')).toBeInTheDocument()
    })

    await userEvent.click(screen.getByRole('button', { name: /copy path/i }))
    expect(writeText).toHaveBeenCalledWith('/x/out/probe')
  })
})
