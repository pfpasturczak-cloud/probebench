import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { FreezeScreen } from './FreezeScreen'
import type { DerivedConfig } from '../build/types'

const config: DerivedConfig = {
  name: 'Test probe',
  description: '',
  models: [{ id: 'openai/gpt-4o-mini' }],
  conditions: [
    { label: 'A', documents: [], systemPrompt: null, prefix: null, suffix: null },
  ],
  tasks: [{ id: 't1', category: 'x', prompt: 'p', position: 0 }],
  regens: 2,
  params: { temperature: 0, maxTokens: 256 },
  spendCeilingUsd: 25,
  validators: [],
  metrics: [],
}

function mockResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  }
}

describe('FreezeScreen', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('shows an empty-state prompt and no freeze button when config is null', () => {
    render(<FreezeScreen config={null} onFrozen={vi.fn()} />)

    expect(screen.getByText(/author a probe first/i)).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: /freeze the experiment/i }),
    ).toBeNull()
  })

  it('freezes on a 200 response: success gate + onFrozen(experimentId)', async () => {
    const user = userEvent.setup()
    const onFrozen = vi.fn()
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        mockResponse(200, {
          experimentId: 'exp1',
          configHash: 'abc',
          runCount: 6,
        }),
      ),
    )

    render(<FreezeScreen config={config} onFrozen={onFrozen} />)

    await user.click(screen.getByRole('button', { name: /freeze the experiment/i }))

    await waitFor(() => {
      expect(screen.getByText(/all validators passed/i)).toBeInTheDocument()
    })
    expect(screen.getByText(/exp1/)).toBeInTheDocument()
    expect(screen.getByText(/abc/)).toBeInTheDocument()
    expect(screen.getByText(/6/)).toBeInTheDocument()
    expect(onFrozen).toHaveBeenCalledWith('exp1')
  })

  it('renders the red blocking gate on 422 and does not call onFrozen', async () => {
    const user = userEvent.setup()
    const onFrozen = vi.fn()
    const blocked = [
      '[require-directional-rubric] judgment-dilemma — prompt still placeholder',
      '[length-match] documents differ by 22%',
    ]
    vi.stubGlobal('fetch', vi.fn(async () => mockResponse(422, { blocked })))

    render(<FreezeScreen config={config} onFrozen={onFrozen} />)

    await user.click(screen.getByRole('button', { name: /freeze the experiment/i }))

    await waitFor(() => {
      expect(screen.getByText(/blocking/i)).toBeInTheDocument()
    })
    for (const msg of blocked) {
      expect(screen.getByText(msg)).toBeInTheDocument()
    }
    expect(onFrozen).not.toHaveBeenCalled()
  })

  it('shows the error and issues on a 400 response', async () => {
    const user = userEvent.setup()
    const onFrozen = vi.fn()
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        mockResponse(400, {
          error: 'invalid config',
          issues: ['models must not be empty'],
        }),
      ),
    )

    render(<FreezeScreen config={config} onFrozen={onFrozen} />)

    await user.click(screen.getByRole('button', { name: /freeze the experiment/i }))

    await waitFor(() => {
      expect(screen.getByText(/invalid config/i)).toBeInTheDocument()
    })
    expect(screen.getByText(/models must not be empty/i)).toBeInTheDocument()
    expect(onFrozen).not.toHaveBeenCalled()
  })

  it('shows an inline error on a network failure', async () => {
    const user = userEvent.setup()
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('network down')
      }),
    )

    render(<FreezeScreen config={config} onFrozen={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: /freeze the experiment/i }))

    await waitFor(() => {
      expect(screen.getByText(/network down/i)).toBeInTheDocument()
    })
  })
})
