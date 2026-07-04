import { useEffect, useMemo, useState } from 'react'

export interface ResultsScreenProps {
  experimentId: string | null
  onContinue: () => void
}

/** One row from GET /api/experiments/:id/runs. */
interface RunRow {
  runId: string
  experimentId: string
  model: string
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
  providerRequestId: string
}

type LoadState =
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | { phase: 'ready'; runs: RunRow[] }

/** Distinct values, preserving first-seen order. */
function distinct<T>(xs: T[]): T[] {
  return [...new Set(xs)]
}

function wordCount(text: string | null): number {
  if (!text) return 0
  const trimmed = text.trim()
  return trimmed === '' ? 0 : trimmed.split(/\s+/).length
}

function mean(xs: number[]): number {
  if (xs.length === 0) return 0
  return Math.round(xs.reduce((a, b) => a + b, 0) / xs.length)
}

interface ConditionMetric {
  condition: string
  answerWords: number
  reasoningTokens: number
  completionTokens: number
}

export function ResultsScreen({ experimentId, onContinue }: ResultsScreenProps) {
  const [state, setState] = useState<LoadState>({ phase: 'loading' })
  const [selectedTask, setSelectedTask] = useState<string | null>(null)
  const [selectedRegen, setSelectedRegen] = useState(0)
  const [showReasoning, setShowReasoning] = useState(false)

  // Load runs on mount / id change.
  useEffect(() => {
    if (experimentId === null) return
    let alive = true
    setState({ phase: 'loading' })
    // Reset filter selections when the experiment changes.
    setSelectedTask(null)
    setSelectedRegen(0)
    ;(async () => {
      try {
        const res = await fetch(`/api/experiments/${experimentId}/runs`)
        if (!res.ok) {
          if (!alive) return
          setState({ phase: 'error', message: `Failed to load runs (${res.status})` })
          return
        }
        const data = (await res.json()) as { runs?: RunRow[] }
        if (!alive) return
        setState({ phase: 'ready', runs: data.runs ?? [] })
      } catch (err: unknown) {
        if (!alive) return
        setState({
          phase: 'error',
          message: err instanceof Error ? err.message : 'Failed to load runs',
        })
      }
    })()
    return () => {
      alive = false
    }
  }, [experimentId])

  const runs = state.phase === 'ready' ? state.runs : []

  const tasks = useMemo(() => distinct(runs.map((r) => r.taskId)), [runs])
  // Default to the first task once runs land.
  const activeTask = selectedTask ?? tasks[0] ?? null

  const taskRuns = useMemo(
    () => runs.filter((r) => r.taskId === activeTask),
    [runs, activeTask],
  )

  const conditions = useMemo(
    () => distinct(taskRuns.map((r) => r.conditionLabel)),
    [taskRuns],
  )

  const maxRegen = useMemo(
    () => taskRuns.reduce((m, r) => Math.max(m, r.regenIndex), 0),
    [taskRuns],
  )
  const regens = useMemo(
    () => Array.from({ length: maxRegen + 1 }, (_, i) => i),
    [maxRegen],
  )

  // One cell per condition for the selected task + selected regen.
  const cells = useMemo(
    () =>
      conditions.map((cond) => ({
        condition: cond,
        run:
          taskRuns.find(
            (r) => r.conditionLabel === cond && r.regenIndex === selectedRegen,
          ) ?? null,
      })),
    [conditions, taskRuns, selectedRegen],
  )

  // Mean-over-regens summary per condition (word count / completion / reasoning).
  const metrics = useMemo<ConditionMetric[]>(
    () =>
      conditions.map((cond) => {
        const rows = taskRuns.filter((r) => r.conditionLabel === cond)
        return {
          condition: cond,
          answerWords: mean(rows.map((r) => wordCount(r.responseText))),
          reasoningTokens: mean(rows.map((r) => r.usage?.reasoningTokens ?? 0)),
          completionTokens: mean(rows.map((r) => r.usage?.completionTokens ?? 0)),
        }
      }),
    [conditions, taskRuns],
  )

  if (experimentId === null) {
    return (
      <section className="panel" aria-labelledby="screen-title">
        <p className="eyebrow">Step 04 · results</p>
        <h1 className="title" id="screen-title">
          Results
        </h1>
        <div className="note-block">
          Run an experiment first — freeze a design, run it, then return here to
          read the responses side by side.
        </div>
      </section>
    )
  }

  return (
    <section className="panel" aria-labelledby="screen-title">
      <p className="eyebrow">Step 04 · results</p>
      <h1 className="title" id="screen-title">
        Results
      </h1>
      <p className="lede">
        Read responses side by side. Filter by task and regeneration, and toggle
        the reasoning trace to compare deliberation across conditions.
      </p>

      {state.phase === 'loading' && (
        <div className="note-block">Loading runs…</div>
      )}

      {state.phase === 'error' && (
        <div className="gate">
          <div className="gate-title bad">✕ {state.message}</div>
        </div>
      )}

      {state.phase === 'ready' && runs.length === 0 && (
        <div className="note-block">
          No runs recorded yet for this experiment.
        </div>
      )}

      {state.phase === 'ready' && runs.length > 0 && (
        <>
          <div className="results-controls">
            {tasks.map((t) => (
              <button
                key={t}
                type="button"
                className={t === activeTask ? 'chip on' : 'chip'}
                aria-pressed={t === activeTask}
                onClick={() => {
                  setSelectedTask(t)
                  setSelectedRegen(0)
                }}
              >
                task: {t}
              </button>
            ))}
            {regens.map((r) => (
              <button
                key={r}
                type="button"
                className={r === selectedRegen ? 'chip on' : 'chip'}
                aria-pressed={r === selectedRegen}
                onClick={() => setSelectedRegen(r)}
              >
                regen {r}
              </button>
            ))}
            <button
              type="button"
              className={showReasoning ? 'chip on' : 'chip'}
              aria-pressed={showReasoning}
              onClick={() => setShowReasoning((v) => !v)}
            >
              show reasoning
            </button>
          </div>

          <div className="compare">
            {cells.map(({ condition, run }) => {
              const u = run?.usage
              const toks = u
                ? `${u.promptTokens} in · ${u.completionTokens} out · ${u.reasoningTokens} reasoning`
                : '—'
              return (
                <div className="cell" key={condition}>
                  <div className="cell-head">
                    <span className="cond">{condition}</span>
                    <span className="toks">{toks}</span>
                  </div>
                  {run?.responseText ? (
                    <div className="resp">{run.responseText}</div>
                  ) : (
                    <div className="resp" style={{ color: 'var(--pending)' }}>
                      — no response
                    </div>
                  )}
                  {showReasoning && (
                    <div className="reasoning">
                      <div className="rlabel">reasoning trace</div>
                      {run?.reasoning ? run.reasoning : '(none returned)'}
                    </div>
                  )}
                </div>
              )
            })}
          </div>

          <h2 className="sec">
            Metrics <span className="hint">mean over {maxRegen + 1} regens</span>
          </h2>
          <table className="runs">
            <thead>
              <tr>
                <th>Condition</th>
                <th>Answer words</th>
                <th>Reasoning tokens</th>
                <th>Output tokens</th>
              </tr>
            </thead>
            <tbody>
              {metrics.map((m) => (
                <tr key={m.condition}>
                  <td className="mono">{m.condition}</td>
                  <td>{m.answerWords}</td>
                  <td>{m.reasoningTokens}</td>
                  <td>{m.completionTokens}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="btn-row">
            <button type="button" className="btn" onClick={onContinue}>
              Continue to export →
            </button>
          </div>
        </>
      )}
    </section>
  )
}
