import { useMemo } from 'react'
import { useProbeDraft } from '../build/useProbeDraft'
import { deriveConfig } from '../build/deriveConfig'
import { useEstimate, isEstimable } from '../build/useEstimate'

export function BuildScreen() {
  const { draft } = useProbeDraft()

  // Rich visual editors land in B2. For now we derive the config and show the
  // live estimate wiring so the state model is exercised end-to-end.
  const config = useMemo(() => deriveConfig(draft), [draft])
  const { estimate, error, loading } = useEstimate(config)

  return (
    <section className="panel" aria-labelledby="screen-title">
      <p className="eyebrow">Step 01 · build</p>
      <h1 className="title" id="screen-title">
        Register a probe
      </h1>
      <p className="lede">
        Placeholder — the authoring editors land in a later task (B2). The
        state model and live estimate are wired.
      </p>

      <div className="estimate" aria-live="polite">
        {!isEstimable(config) && (
          <p className="lede">
            Add at least one model, condition, and task to see a cost estimate.
          </p>
        )}
        {loading && <p className="lede">Estimating…</p>}
        {error && <p className="lede">Estimate error: {error}</p>}
        {estimate && (
          <dl>
            <dt>Worst-case</dt>
            <dd>${estimate.worstCaseUsd.toFixed(2)}</dd>
            <dt>Cached</dt>
            <dd>${estimate.cachedUsd.toFixed(2)}</dd>
            <dt>Runs</dt>
            <dd>{estimate.runCount}</dd>
          </dl>
        )}
      </div>
    </section>
  )
}
