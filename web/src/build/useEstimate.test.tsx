import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { useEstimate } from './useEstimate'
import type { DerivedConfig } from './types'

function validConfig(): DerivedConfig {
  return {
    name: 'p',
    description: '',
    models: [{ id: 'anthropic/claude-opus-4.8' }],
    conditions: [
      { label: 'C', documents: [], systemPrompt: null, prefix: null, suffix: null },
    ],
    tasks: [{ id: 't', category: 'general', prompt: 'go', position: 0 }],
    regens: 3,
    params: { temperature: 0.7, maxTokens: 1024 },
    spendCeilingUsd: 5,
    validators: [],
    metrics: [],
  }
}

const cannedEstimate = { worstCaseUsd: 1.23, cachedUsd: 0.45, runCount: 6 }

describe('useEstimate', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => cannedEstimate,
      })),
    )
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('debounces then POSTs the config to /api/estimate and populates estimate', async () => {
    const { result } = renderHook(() => useEstimate(validConfig()))

    // Not called synchronously — it's debounced.
    expect(fetch).not.toHaveBeenCalled()

    await waitFor(() => {
      expect(result.current.estimate).toEqual(cannedEstimate)
    })

    expect(fetch).toHaveBeenCalledTimes(1)
    const [url, init] = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0]
    expect(url).toBe('/api/estimate')
    expect(init.method).toBe('POST')
    const body = JSON.parse(init.body as string)
    expect(body.config).toEqual(validConfig())
    expect(result.current.error).toBeNull()
    expect(result.current.loading).toBe(false)
  })

  it('does NOT fetch when config is null', async () => {
    const { result } = renderHook(() => useEstimate(null))
    // Give any stray debounce time to (not) fire.
    await new Promise((r) => setTimeout(r, 500))
    expect(fetch).not.toHaveBeenCalled()
    expect(result.current.estimate).toBeNull()
  })

  it('does NOT fetch when config is not estimable (no models selected)', async () => {
    const cfg = validConfig()
    cfg.models = []
    const { result } = renderHook(() => useEstimate(cfg))
    await new Promise((r) => setTimeout(r, 500))
    expect(fetch).not.toHaveBeenCalled()
    expect(result.current.estimate).toBeNull()
  })

  it('surfaces an error when the server responds non-ok', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) })),
    )
    const { result } = renderHook(() => useEstimate(validConfig()))
    await waitFor(() => {
      expect(result.current.error).toMatch(/500/)
    })
    expect(result.current.estimate).toBeNull()
  })
})
