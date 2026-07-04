import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { BuildScreen } from './BuildScreen'

const estimate = { worstCaseUsd: 13.42, cachedUsd: 3.47, runCount: 90 }

function mockFetchByUrl() {
  return vi.fn(async (url: string) => {
    if (String(url).includes('/api/documents')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ contentHash: 'hash-xyz', tokenCount: 1200 }),
      }
    }
    if (String(url).includes('/api/estimate')) {
      return { ok: true, status: 200, json: async () => estimate }
    }
    throw new Error(`unexpected url ${url}`)
  })
}

describe('BuildScreen', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', mockFetchByUrl())
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('renders the registrar title', () => {
    render(<BuildScreen />)
    expect(
      screen.getByRole('heading', { name: /register a probe/i }),
    ).toBeInTheDocument()
  })

  it('adds a condition editor when "add condition" is clicked', async () => {
    const user = userEvent.setup()
    render(<BuildScreen />)

    const before = screen.queryAllByLabelText(/condition label/i).length
    await user.click(screen.getByRole('button', { name: /add condition/i }))
    const after = screen.queryAllByLabelText(/condition label/i).length
    expect(after).toBe(before + 1)
  })

  it('adds a task editor when "add task" is clicked', async () => {
    const user = userEvent.setup()
    render(<BuildScreen />)

    const before = screen.queryAllByLabelText(/task id/i).length
    await user.click(screen.getByRole('button', { name: /add task/i }))
    const after = screen.queryAllByLabelText(/task id/i).length
    expect(after).toBe(before + 1)
  })

  it('toggles a model checkbox', async () => {
    const user = userEvent.setup()
    render(<BuildScreen />)

    const checkbox = screen.getAllByRole('checkbox')[0] as HTMLInputElement
    expect(checkbox.checked).toBe(false)
    await user.click(checkbox)
    expect(checkbox.checked).toBe(true)
  })

  it('renders the estimate strip after a mocked /api/estimate response', async () => {
    const user = userEvent.setup()
    render(<BuildScreen />)

    // Build a minimally estimable config: 1 model, 1 condition, 1 task.
    await user.click(screen.getByRole('button', { name: /add condition/i }))
    await user.click(screen.getByRole('button', { name: /add task/i }))
    await user.click(screen.getAllByRole('checkbox')[0])
    await user.type(screen.getByLabelText(/condition label/i), 'A')
    await user.type(screen.getByLabelText(/task id/i), 't1')

    await waitFor(
      () => {
        const strip = screen.getByTestId('estimate-strip')
        expect(within(strip).getByText(/90/)).toBeInTheDocument()
      },
      { timeout: 2000 },
    )
  })
})
