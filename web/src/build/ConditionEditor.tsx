import { useId } from 'react'
import type { DraftCondition } from './types'
import { DocumentDrop } from './DocumentDrop'

export interface ConditionEditorProps {
  condition: DraftCondition
  onChange: (patch: Partial<Omit<DraftCondition, 'id'>>) => void
  onRemove: () => void
}

/**
 * Visual editor for a single condition (mockup's `.cond-block`): an editable
 * label, a document drop-zone, and optional system-prompt / prefix / suffix
 * inputs. All edits flow up as partial patches via onChange.
 */
export function ConditionEditor({
  condition,
  onChange,
  onRemove,
}: ConditionEditorProps) {
  const labelId = useId()
  const sysId = useId()
  const prefixId = useId()
  const suffixId = useId()

  const documentHash = condition.documents[0]

  return (
    <div className="cond-block">
      <div className="cond-top">
        <label className="sr-only" htmlFor={labelId}>
          Condition label
        </label>
        <input
          id={labelId}
          type="text"
          value={condition.label}
          placeholder="e.g. A-none"
          onChange={(e) => onChange({ label: e.target.value })}
        />
        <button type="button" className="del" onClick={onRemove}>
          remove
        </button>
      </div>

      <DocumentDrop
        documentHash={documentHash}
        tokenCount={condition.documentTokens ?? undefined}
        onUploaded={(hash, tokens) =>
          onChange({ documents: [hash], documentTokens: tokens })
        }
      />

      <div className="row2" style={{ marginTop: 14 }}>
        <div className="field" style={{ margin: 0 }}>
          <label className="lbl" htmlFor={sysId}>
            System prompt (optional)
          </label>
          <input
            id={sysId}
            type="text"
            value={condition.systemPrompt}
            placeholder="none"
            onChange={(e) => onChange({ systemPrompt: e.target.value })}
          />
        </div>
        <div className="field" style={{ margin: 0 }}>
          <label className="lbl" htmlFor={prefixId}>
            Prefix (optional)
          </label>
          <input
            id={prefixId}
            type="text"
            value={condition.prefix}
            placeholder="none"
            onChange={(e) => onChange({ prefix: e.target.value })}
          />
        </div>
      </div>

      <div className="field" style={{ marginTop: 14, marginBottom: 0 }}>
        <label className="lbl" htmlFor={suffixId}>
          Suffix (optional)
        </label>
        <input
          id={suffixId}
          type="text"
          value={condition.suffix}
          placeholder="none"
          onChange={(e) => onChange({ suffix: e.target.value })}
        />
      </div>
    </div>
  )
}
