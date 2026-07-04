import { useEffect, useRef, useState } from 'react'
import { usePolledStatus } from './usePolledStatus'

export interface RunScreenProps {
  experimentId: string | null
  onViewResults: () => void
  /** Status poll cadence (ms). Default 1000; tests pass a small value for speed. */
  pollIntervalMs?: number
}

/** One row from GET /api/experiments/:id/runs. */
interface RunRow {
  conditionLabel: string
  taskId: string
  regenIndex: number
  status: string
  responseText: string | null
  reasoning: string | null
  usage: {
    promptTokens: number
    completionTokens: number
    cachedTokens: number
    reasoningTokens: number
  } | null
  latencyMs: number | null
}

/** How the POST /api/run/:id start attempt resolved. */
type StartState =
  | { phase: 'starting' }
  | { phase: 'running' }
  | { phase: 'error'; message: string }

const DASH = '—'

export function RunScreen({ experimentId, onViewResults, pollIntervalMs }: RunScreenProps) {
  const [start, setStart] = useState<StartState>({ phase: 'starting' })
  const [runs, setRuns] = useState<RunRow[]>([])
  const { status } = usePolledStatus(experimentId, { intervalMs: pollIntervalMs })

  // POST /api/run/:id exactly once per experimentId — start the run (or accept
  // that it is already running), then let polling take over.
  const startedFor = useRef<string | null>(null)
  useEffect(() => {
    if (experimentId === null) return
    if (startedFor.current === experimentId) return
    startedFor.current = experimentId

    let alive = true
    setStart({ phase: 'starting' })
    ;(async () => {
      try {
        const res = await fetch(`/api/run/${experimentId}`, { method: 'POST' })
        const data = (await res.json()) as {
          started?: boolean
          alreadyRunning?: boolean
          error?: string
        }
        if (!alive) return
        if (res.status === 400) {
          setStart({
            phase: 'error',
            message:
              data.error ??
              'OPENROUTER_API_KEY is not set — add it to .env',
          })
          return
        }
        // started:true OR started:false+alreadyRunning:true — proceed to poll.
        setStart({ phase: 'running' })
      } catch (err: unknown) {
        if (!alive) return
        setStart({
          phase: 'error',
          message: err instanceof Error ? err.message : 'Failed to start run',
        })
      }
    })()

    return () => {
      alive = false
    }
  }, [experimentId])

  // Poll the runs list alongside status: re-fetch whenever the status counts
  // change (progress moved), so the table stays live without its own timer.
  const countsKey = status ? JSON.stringify(status.counts) : ''
  useEffect(() => {
    if (experimentId === null) return
    if (start.phase !== 'running') return
    let alive = true
    ;(async () => {
      try {
        const res = await fetch(`/api/experiments/${experimentId}/runs`)
        if (!res.ok) return
        const data = (await res.json()) as { runs?: RunRow[] }
        if (!alive) return
        setRuns(data.runs ?? [])
      } catch {
        // Non-fatal: the table just stays at its last snapshot.
      }
    })()
    return () => {
      alive = false
    }
  }, [experimentId, start.phase, countsKey])

  if (experimentId === null) {
    return (
      <section className="panel" aria-labelledby="screen-title">
        <p className="eyebrow">Step 03 · run</p>
        <h1 className="title" id="screen-title">
          Run the probe
        </h1>
        <div className="note-block">
          Freeze an experiment first — go to <strong>Freeze</strong>, pin the
          design, then return here to run it.
        </div>
      </section>
    )
  }

  if (start.phase === 'error') {
    return (
      <section className="panel" aria-labelledby="screen-title">
        <p className="eyebrow">Step 03 · run</p>
        <h1 className="title" id="screen-title">
          Run the probe
        </h1>
        <div className="gate">
          <div className="gate-title bad">✕ {start.message}</div>
        </div>
      </section>
    )
  }

  const counts = status?.counts ?? {}
  const total = Object.values(counts).reduce((a, b) => a + b, 0)
  const ok = counts.ok ?? 0
  const failed = counts.failed ?? 0
  const inFlight = counts.running ?? 0
  const done = ok + failed
  const pct = total > 0 ? Math.round((done / total) * 100) : 0
  const spent = status?.spendUsd ?? 0
  const ceiling = status?.ceiling ?? 0
  // The run has STOPPED — either everything completed, or it halted early (e.g.
  // at the spend ceiling, leaving some pending). Either way the user should be
  // able to view what ran; a halt is not a dead end.
  const stopped = status?.running === false && total > 0
  const incomplete = stopped && done < total

  return (
    <section className="panel" aria-labelledby="screen-title">
      <p className="eyebrow">Step 03 · run</p>
      <h1 className="title" id="screen-title">
        Run the probe
      </h1>
      <p className="lede">
        Progress updates live; the run halts automatically if spend reaches the
        ceiling.
      </p>

      <div className="runbar-wrap">
        <div className="runbar-top">
          <div className="count">
            {done} <small>/ {total} runs complete</small>
          </div>
          <div
            className="status-dot running"
            style={{
              fontSize: '12px',
              fontFamily: 'var(--mono)',
              color: 'var(--ink-soft)',
            }}
          >
            {inFlight} in flight
          </div>
        </div>
        <div className="runbar">
          <div className="fill" style={{ width: `${pct}%` }} />
        </div>
      </div>

      <div className="spend">
        <div className="metric">
          <div className="k">Spent so far</div>
          <div className="v">
            ${spent.toFixed(4)}{' '}
            <span className="ceiling">/ ${ceiling.toFixed(2)} ceiling</span>
          </div>
        </div>
        <div className="metric">
          <div className="k">Ok</div>
          <div className="v">{ok}</div>
        </div>
        <div className="metric">
          <div className="k">Failed</div>
          <div className="v">{failed}</div>
        </div>
      </div>

      <h2 className="sec">Runs</h2>
      <table className="runs">
        <thead>
          <tr>
            <th>Condition</th>
            <th>Regen</th>
            <th>Status</th>
            <th>Tokens out</th>
            <th>Reasoning</th>
            <th>Latency</th>
          </tr>
        </thead>
        <tbody>
          {runs.map((r, i) => {
            const dotClass =
              r.status === 'ok'
                ? 'status-dot ok'
                : r.status === 'running'
                  ? 'status-dot running'
                  : r.status === 'failed'
                    ? 'status-dot failed'
                    : 'status-dot'
            const settled = r.status === 'ok' || r.status === 'failed'
            return (
              <tr key={`${r.conditionLabel}-${r.taskId}-${r.regenIndex}-${i}`}>
                <td className="mono">{r.conditionLabel}</td>
                <td>{r.regenIndex}</td>
                <td>
                  <span className={dotClass}>{r.status}</span>
                </td>
                <td>{settled ? (r.usage?.completionTokens ?? DASH) : DASH}</td>
                <td>{settled ? (r.usage?.reasoningTokens ?? DASH) : DASH}</td>
                <td>
                  {settled && r.latencyMs != null
                    ? `${r.latencyMs} ms`
                    : DASH}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>

      {stopped && (
        <>
          {incomplete && (
            <div className="gate">
              <div className="gate-title">Run stopped with {total - done} run(s) not completed</div>
              This usually means the spend ceiling was reached. You can view what
              ran so far, or raise the ceiling and re-run to resume the rest.
            </div>
          )}
          <div className="btn-row">
            <button type="button" className="btn" onClick={onViewResults}>
              View results →
            </button>
          </div>
        </>
      )}
    </section>
  )
}
