import { useEffect, useState } from 'react'
import type { DerivedConfig, Estimate } from './types'

const DEBOUNCE_MS = 400

/**
 * A config is "estimable" once it has at least one selected model, one
 * condition, and one task. Below that threshold the server has nothing to
 * price, so we skip the request entirely.
 */
export function isEstimable(config: DerivedConfig | null): config is DerivedConfig {
  if (!config) return false
  return (
    config.models.length >= 1 &&
    config.conditions.length >= 1 &&
    config.tasks.length >= 1
  )
}

export interface UseEstimateResult {
  estimate: Estimate | null
  error: string | null
  loading: boolean
}

/**
 * Debounced live cost estimate. POSTs `{ config }` to /api/estimate 400ms after
 * the config settles, and only when the config is valid enough to price. The
 * debounce timer and in-flight request are cleaned up on unmount / config
 * change so stale responses never clobber fresh state.
 */
export function useEstimate(config: DerivedConfig | null): UseEstimateResult {
  const [estimate, setEstimate] = useState<Estimate | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  // Serialize the config so the effect only re-runs on a real content change,
  // not on every new object identity from deriveConfig().
  const key = isEstimable(config) ? JSON.stringify(config) : null

  useEffect(() => {
    if (key === null || config === null) {
      // Not estimable: clear any prior loading/error, leave last estimate be.
      setLoading(false)
      return
    }

    let cancelled = false
    const controller = new AbortController()

    const timer = setTimeout(() => {
      setLoading(true)
      setError(null)

      fetch('/api/estimate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ config }),
        signal: controller.signal,
      })
        .then(async (res) => {
          if (!res.ok) {
            throw new Error(`Estimate failed (${res.status})`)
          }
          return (await res.json()) as Estimate
        })
        .then((data) => {
          if (cancelled) return
          setEstimate(data)
          setLoading(false)
        })
        .catch((err: unknown) => {
          if (cancelled) return
          if (err instanceof DOMException && err.name === 'AbortError') return
          setError(err instanceof Error ? err.message : 'Estimate failed')
          setLoading(false)
        })
    }, DEBOUNCE_MS)

    return () => {
      cancelled = true
      clearTimeout(timer)
      controller.abort()
    }
    // `config` is captured via the serialized `key`; re-run only when key changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  return { estimate, error, loading }
}
