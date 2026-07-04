import { describe, it, expect, vi, afterEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { usePolledStatus, type StatusResponse } from './usePolledStatus'

function mockOk(body: StatusResponse) {
  return { ok: true, status: 200, json: async () => body }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('usePolledStatus', () => {
  it('does not fetch when experimentId is null', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    const { result } = renderHook(() => usePolledStatus(null))

    expect(fetchMock).not.toHaveBeenCalled()
    expect(result.current.status).toBeNull()
  })

  it('polls repeatedly then STOPS once running:false', async () => {
    // Sequence: running (pending) → running (partial) → done. After the done
    // poll the interval must be cleared, so the fetch count stops growing.
    const responses: StatusResponse[] = [
      { counts: { pending: 2 }, spendUsd: 0, ceiling: 1, running: true },
      { counts: { ok: 1, pending: 1 }, spendUsd: 0.005, ceiling: 1, running: true },
      { counts: { ok: 2 }, spendUsd: 0.01, ceiling: 1, running: false },
    ]
    let call = 0
    const fetchMock = vi.fn(async () => {
      const body = responses[Math.min(call, responses.length - 1)]
      call += 1
      return mockOk(body)
    })
    vi.stubGlobal('fetch', fetchMock)

    const { result } = renderHook(() =>
      usePolledStatus('exp1', { intervalMs: 5 }),
    )

    // Eventually reaches the done state.
    await waitFor(() => {
      expect(result.current.status?.running).toBe(false)
    })
    expect(result.current.status?.counts).toEqual({ ok: 2 })

    // Polling stopped: after settling, the call count no longer grows.
    const countAfterDone = fetchMock.mock.calls.length
    await new Promise((r) => setTimeout(r, 40))
    expect(fetchMock.mock.calls.length).toBe(countAfterDone)
    // It polled more than once before stopping.
    expect(countAfterDone).toBeGreaterThanOrEqual(3)
  })

  it('surfaces an error when the request fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('network down')
      }),
    )

    const { result } = renderHook(() =>
      usePolledStatus('exp1', { intervalMs: 5 }),
    )

    await waitFor(() => {
      expect(result.current.error).toMatch(/network down/i)
    })
  })

  it('stops polling on unmount', async () => {
    const fetchMock = vi.fn(async () =>
      mockOk({ counts: { pending: 1 }, spendUsd: 0, ceiling: 1, running: true }),
    )
    vi.stubGlobal('fetch', fetchMock)

    const { unmount } = renderHook(() =>
      usePolledStatus('exp1', { intervalMs: 5 }),
    )

    await waitFor(() => {
      expect(fetchMock.mock.calls.length).toBeGreaterThanOrEqual(1)
    })
    unmount()
    const countAtUnmount = fetchMock.mock.calls.length
    await new Promise((r) => setTimeout(r, 40))
    expect(fetchMock.mock.calls.length).toBe(countAtUnmount)
  })
})
