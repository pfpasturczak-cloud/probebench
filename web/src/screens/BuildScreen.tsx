import { useId, useMemo } from 'react'
import { useProbeDraft } from '../build/useProbeDraft'
import { deriveConfig } from '../build/deriveConfig'
import { useEstimate, isEstimable } from '../build/useEstimate'
import { ConditionEditor } from '../build/ConditionEditor'
import { TaskEditor } from '../build/TaskEditor'
import type { DerivedConfig } from '../build/types'

export interface BuildScreenProps {
  /** Wired at the App level in a later task; kept optional here. */
  onFreeze?: (config: DerivedConfig) => void
}

export function BuildScreen({ onFreeze }: BuildScreenProps) {
  const { draft, actions } = useProbeDraft()

  const config = useMemo(() => deriveConfig(draft), [draft])
  const { estimate, error, loading } = useEstimate(config)

  const nameId = useId()
  const briefId = useId()
  const regensId = useId()
  const ceilingId = useId()

  const underCeiling =
    estimate !== null && estimate.worstCaseUsd <= draft.spendCeilingUsd

  const runCount =
    draft.tasks.length *
    draft.conditions.length *
    draft.regens *
    draft.models.filter((m) => m.selected).length

  return (
    <section className="panel" aria-labelledby="screen-title">
      <p className="eyebrow">New probe · unsaved</p>
      <h1 className="title" id="screen-title">
        Register a probe
      </h1>
      <p className="lede">
        Compose an experiment from scratch — name it, add conditions and tasks,
        pick models. Freezing generates the probe's config and pins it for
        pre-registration.
      </p>

      <div className="field">
        <label className="lbl" htmlFor={nameId}>
          Probe name <span className="req">— required</span>
        </label>
        <input
          id={nameId}
          type="text"
          value={draft.name}
          placeholder="e.g. Refusal drift under context length"
          onChange={(e) => actions.setName(e.target.value)}
        />
      </div>
      <div className="field">
        <label className="lbl" htmlFor={briefId}>
          Brief / hypothesis
        </label>
        <textarea
          id={briefId}
          rows={2}
          value={draft.description}
          placeholder="What is this probe testing, and what would a positive result look like?"
          onChange={(e) => actions.setDescription(e.target.value)}
        />
      </div>

      {/* Conditions */}
      <h2 className="sec">
        Conditions <span className="hint">1..N — what surrounds each task</span>
      </h2>
      {draft.conditions.map((c) => (
        <ConditionEditor
          key={c.id}
          condition={c}
          onChange={(patch) => actions.updateCondition(c.id, patch)}
          onRemove={() => actions.removeCondition(c.id)}
        />
      ))}
      <button type="button" className="add-row" onClick={actions.addCondition}>
        ＋ add condition
      </button>

      {/* Tasks */}
      <h2 className="sec">
        Tasks{' '}
        <span className="hint">1..N — the prompts run under every condition</span>
      </h2>
      {draft.tasks.map((t) => (
        <TaskEditor
          key={t.id}
          task={t}
          onChange={(patch) => actions.updateTask(t.id, patch)}
          onRemove={() => actions.removeTask(t.id)}
        />
      ))}
      <button type="button" className="add-row" onClick={actions.addTask}>
        ＋ add task
      </button>

      {/* Models + regens */}
      <h2 className="sec">Models &amp; regenerations</h2>
      <span className="lbl">
        Models to run <span className="req">— pick at least one</span>
      </span>
      <div className="models-grid">
        {draft.models.map((m) => (
          <label className="model-opt" key={m.id}>
            <input
              type="checkbox"
              checked={m.selected}
              onChange={() => actions.toggleModel(m.id)}
            />
            <span className="mid">{m.id}</span>
          </label>
        ))}
      </div>

      <div className="row2" style={{ marginTop: 12 }}>
        <div className="field" style={{ margin: 0 }}>
          <label className="lbl" htmlFor={regensId}>
            Regens per cell
          </label>
          <div className="inline-num">
            <input
              id={regensId}
              type="text"
              inputMode="numeric"
              value={String(draft.regens)}
              onChange={(e) =>
                actions.setRegens(Number(e.target.value) || 0)
              }
            />
            <span className="helptext" style={{ margin: 0 }}>
              repeats per model × condition × task
            </span>
          </div>
        </div>
        <div className="field" style={{ margin: 0 }}>
          <label className="lbl" htmlFor={ceilingId}>
            Spend ceiling (USD)
          </label>
          <div className="inline-num">
            <input
              id={ceilingId}
              type="text"
              inputMode="decimal"
              value={String(draft.spendCeilingUsd)}
              onChange={(e) =>
                actions.setSpendCeiling(Number(e.target.value) || 0)
              }
            />
            <span className="helptext" style={{ margin: 0 }}>
              run halts here
            </span>
          </div>
        </div>
      </div>

      {/* Live matrix + cost */}
      <h2 className="sec">
        Matrix{' '}
        <span className="hint">
          recomputes live · {draft.tasks.length} tasks ×{' '}
          {draft.conditions.length} conditions × {draft.regens} regens ×{' '}
          {draft.models.filter((m) => m.selected).length} models = {runCount}{' '}
          runs
        </span>
      </h2>
      <div className="estimate" data-testid="estimate-strip" aria-live="polite">
        {!isEstimable(config) && !estimate && (
          <div className="metric">
            <div className="k">Estimate</div>
            <div className="v small">
              Add a model, condition, and task to price this run.
            </div>
          </div>
        )}
        {loading && (
          <div className="metric">
            <div className="k">Estimate</div>
            <div className="v small">Estimating…</div>
          </div>
        )}
        {error && (
          <div className="metric">
            <div className="k">Estimate</div>
            <div className="v small" style={{ color: 'var(--blocked)' }}>
              {error}
            </div>
          </div>
        )}
        {estimate && (
          <>
            <div className="metric">
              <div className="k">Est. cost — cached</div>
              <div className="v">${estimate.cachedUsd.toFixed(2)}</div>
            </div>
            <div className="metric">
              <div className="k">Worst case</div>
              <div className="v small">${estimate.worstCaseUsd.toFixed(2)}</div>
            </div>
            <div className="metric">
              <div className="k">Runs</div>
              <div className="v small">{estimate.runCount}</div>
            </div>
            <div className="metric">
              <div className="k">Under ceiling?</div>
              <div
                className="v small"
                style={{ color: underCeiling ? 'var(--done)' : 'var(--blocked)' }}
              >
                {underCeiling ? 'yes' : 'no'} · $
                {draft.spendCeilingUsd.toFixed(2)}
              </div>
            </div>
          </>
        )}
      </div>

      <div className="btn-row">
        <button
          type="button"
          className="btn"
          disabled={!isEstimable(config)}
          onClick={() => onFreeze?.(config)}
        >
          Continue to freeze →
        </button>
      </div>
    </section>
  )
}
