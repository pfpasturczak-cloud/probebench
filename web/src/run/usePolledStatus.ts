import { useEffect, useState } from 'react'

/** GET /api/status/:id — live counts + spend for a running experiment. */
export interface StatusResponse {
  /** Only present statuses appear: pending / running / ok / failed. */
  counts: Record<string, number>
  spendUsd: number
  ceiling: number
  running: boolean
}

export interface UsePolledStatusOptions {
  /** Poll cadence. Injectable so tests can use a tiny interval / fake timers. */
  intervalMs?: number
}

export interface UsePolledStatusResult {
  status: StatusResponse | null
  error: string | null
}

/**
 * Polls GET /api/status/:id immediately and then every `intervalMs` (default
 * 1000ms). Stops the interval once the run reports `running === false`, keeping
 * the final status. Cleans up on unmount / id change and never sets state after
 * unmount.
 */
export function usePolledStatus(
  experimentId: string | null,
  opts?: UsePolledStatusOptions,
): UsePolledStatusResult {
  const intervalMs = opts?.intervalMs ?? 1000
  const [status, setStatus] = useState<StatusResponse | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (experimentId === null) {
      setStatus(null)
      setError(null)
      return
    }

    let alive = true
    let timer: ReturnType<typeof setInterval> | null = null

    const stop = () => {
      if (timer !== null) {
        clearInterval(timer)
        timer = null
      }
    }

    async function poll() {
      try {
        const res = await fetch(`/api/status/${experimentId}`)
        if (!res.ok) {
          throw new Error(`Status request failed (${res.status})`)
        }
        const data = (await res.json()) as StatusResponse
        if (!alive) return
        setStatus(data)
        setError(null)
        // Run finished — stop polling but keep the last status.
        if (data.running === false) {
          stop()
        }
      } catch (err: unknown) {
        if (!alive) return
        setError(err instanceof Error ? err.message : 'Status request failed')
      }
    }

    // Immediate first poll, then on the interval.
    void poll()
    timer = setInterval(() => {
      void poll()
    }, intervalMs)

    return () => {
      alive = false
      stop()
    }
  }, [experimentId, intervalMs])

  return { status, error }
}
