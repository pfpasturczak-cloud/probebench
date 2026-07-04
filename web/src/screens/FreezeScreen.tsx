import { useState } from 'react'
import type { DerivedConfig } from '../build/types'

export interface FreezeScreenProps {
  config: DerivedConfig | null
  /** Sets the experiment id + advances to Run at the App level. */
  onFrozen: (experimentId: string) => void
}

interface FrozenResult {
  experimentId: string
  configHash: string
  runCount: number
}

/** POST /api/freeze can succeed, be blocked by validators (422), or be a bad
 * request (400). We model those outcomes explicitly so the UI can render the
 * right gate. */
type FreezeState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'frozen'; result: FrozenResult }
  | { status: 'blocked'; blocked: string[] }
  | { status: 'invalid'; error: string; issues: string[] }
  | { status: 'error'; message: string }

export function FreezeScreen({ config, onFrozen }: FreezeScreenProps) {
  const [state, setState] = useState<FreezeState>({ status: 'idle' })

  if (config === null) {
    return (
      <section className="panel" aria-labelledby="screen-title">
        <p className="eyebrow">Step 02 · pre-registration</p>
        <h1 className="title" id="screen-title">
          Freeze the experiment
        </h1>
        <div className="note-block">
          Author a probe first — go to <strong>Build</strong>, compose the
          conditions and tasks, then continue to freeze.
        </div>
      </section>
    )
  }

  async function freeze() {
    setState({ status: 'loading' })
    try {
      const res = await fetch('/api/freeze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ config }),
      })
      const data: unknown = await res.json()

      if (res.status === 200) {
        const result = data as FrozenResult
        setState({ status: 'frozen', result })
        onFrozen(result.experimentId)
        return
      }
      if (res.status === 422) {
        const blocked = (data as { blocked?: string[] }).blocked ?? []
        setState({ status: 'blocked', blocked })
        return
      }
      if (res.status === 400) {
        const body = data as { error?: string; issues?: string[] }
        setState({
          status: 'invalid',
          error: body.error ?? 'Invalid config',
          issues: body.issues ?? [],
        })
        return
      }
      setState({ status: 'error', message: `Freeze failed (${res.status})` })
    } catch (err: unknown) {
      setState({
        status: 'error',
        message: err instanceof Error ? err.message : 'Freeze failed',
      })
    }
  }

  const loading = state.status === 'loading'

  return (
    <section className="panel" aria-labelledby="screen-title">
      <p className="eyebrow">Step 02 · pre-registration</p>
      <h1 className="title" id="screen-title">
        Freeze the experiment
      </h1>
      <p className="lede">
        Freezing locks the full configuration and hashes it. After this, edits
        fork a new experiment — the design is pinned before the first run, as
        pre-registration requires.
      </p>

      {state.status === 'frozen' && (
        <>
          <h2 className="sec">Validators</h2>
          <div className="gate ok">
            <div className="gate-title">✓ All validators passed</div>
            The configuration is pinned. Continue to run the probe.
            <ul>
              <li>
                Experiment id —{' '}
                <span style={{ fontFamily: 'var(--mono)' }}>
                  {state.result.experimentId}
                </span>
              </li>
              <li>
                Config hash —{' '}
                <span style={{ fontFamily: 'var(--mono)' }}>
                  {state.result.configHash}
                </span>
              </li>
              <li>Runs — {state.result.runCount}</li>
            </ul>
          </div>
        </>
      )}

      {state.status === 'blocked' && (
        <>
          <h2 className="sec">Validators</h2>
          <div className="gate">
            <div className="gate-title bad">
              ✕ Freeze is blocking — validators failed
            </div>
            Freeze is blocked until every issue below is resolved:
            <ul>
              {state.blocked.map((msg, i) => (
                <li key={i}>{msg}</li>
              ))}
            </ul>
          </div>
          <div className="note-block">
            Go back to <strong>Build</strong> and complete the highlighted
            fields. The gate exists on purpose: you can't run the probe until its
            design is fully pre-registered.
          </div>
        </>
      )}

      {state.status === 'invalid' && (
        <div className="gate">
          <div className="gate-title bad">✕ {state.error}</div>
          {state.issues.length > 0 && (
            <ul>
              {state.issues.map((issue, i) => (
                <li key={i}>{issue}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {state.status === 'error' && (
        <div className="gate">
          <div className="gate-title bad">✕ {state.message}</div>
        </div>
      )}

      <div className="btn-row">
        {state.status === 'frozen' ? (
          <button
            type="button"
            className="btn"
            onClick={() => onFrozen(state.result.experimentId)}
          >
            Continue to run →
          </button>
        ) : (
          <button
            type="button"
            className="btn"
            disabled={loading}
            onClick={freeze}
          >
            {loading ? 'Freezing…' : 'Freeze the experiment'}
          </button>
        )}
      </div>
    </section>
  )
}
