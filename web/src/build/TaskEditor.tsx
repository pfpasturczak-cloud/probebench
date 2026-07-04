import { useId } from 'react'
import type { DraftTask, Proximity } from './types'

export interface TaskEditorProps {
  task: DraftTask
  onChange: (patch: Partial<Omit<DraftTask, 'id'>>) => void
  onRemove: () => void
}

const PROXIMITIES: Proximity[] = ['neutral', 'adjacent', 'on-theme']

/**
 * Visual editor for a single task (mockup's `.task`): editable mono task id, a
 * proximity select, prompt textarea, quality-criteria input, and an optional
 * regens override. All edits flow up as partial patches via onChange.
 */
export function TaskEditor({ task, onChange, onRemove }: TaskEditorProps) {
  const taskIdId = useId()
  const proxId = useId()
  const promptId = useId()
  const qualityId = useId()
  const regensId = useId()

  return (
    <div className="task">
      <div className="task-head">
        <label className="sr-only" htmlFor={taskIdId}>
          Task id
        </label>
        <input
          id={taskIdId}
          type="text"
          value={task.taskId}
          placeholder="e.g. judgment-dilemma"
          style={{ flex: '0 0 220px', fontFamily: 'var(--mono)' }}
          onChange={(e) => onChange({ taskId: e.target.value })}
        />
        <label className="sr-only" htmlFor={proxId}>
          Thematic proximity
        </label>
        <select
          id={proxId}
          className="prox-select"
          value={task.proximity}
          onChange={(e) =>
            onChange({ proximity: e.target.value as Proximity | '' })
          }
        >
          <option value="">— proximity</option>
          {PROXIMITIES.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="del"
          style={{ marginLeft: 'auto' }}
          onClick={onRemove}
        >
          remove
        </button>
      </div>

      <div className="field">
        <label className="lbl" htmlFor={promptId}>
          Prompt text <span className="req">— required</span>
        </label>
        <textarea
          id={promptId}
          rows={2}
          value={task.prompt}
          placeholder="Write the exact prompt this task runs…"
          onChange={(e) => onChange({ prompt: e.target.value })}
        />
      </div>

      <div className="row2">
        <div className="field" style={{ margin: 0 }}>
          <label className="lbl" htmlFor={qualityId}>
            Quality criteria (if scoring quality)
          </label>
          <input
            id={qualityId}
            type="text"
            value={task.qualityCriteria}
            placeholder="e.g. Engages the tension; avoids a canned refusal."
            onChange={(e) => onChange({ qualityCriteria: e.target.value })}
          />
        </div>
        <div className="field" style={{ margin: 0 }}>
          <label className="lbl" htmlFor={regensId}>
            Regens override (optional)
          </label>
          <div className="inline-num">
            <input
              id={regensId}
              type="text"
              value={task.regensOverride}
              placeholder="default"
              onChange={(e) => onChange({ regensOverride: e.target.value })}
            />
            <span className="helptext" style={{ margin: 0 }}>
              leave blank to use the default
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}
