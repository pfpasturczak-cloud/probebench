import { useState } from 'react'

export interface ExportScreenProps {
  experimentId: string | null
}

/** Shape of a successful POST /api/export/:id response. */
interface ExportResult {
  outDir: string
  files: string[]
}

type ExportState =
  | { phase: 'idle' }
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | { phase: 'done'; result: ExportResult }

/**
 * Friendly one-line description per known artifact filename. Unknown files fall
 * back to an empty string. blinded_pack/* is matched by prefix.
 */
function describeArtifact(file: string): string {
  if (file.startsWith('blinded_pack/'))
    return 'responses with labels stripped, for judging'
  switch (file) {
    case 'dataset.jsonl':
      return 'every run, fully labelled'
    case 'key.json':
      return 'the un-blinding key — kept separate'
    case 'manifest.json':
      return 'config hash, tokenizer, prices, orderings'
    case 'summary_stats.md':
      return 'metric tables'
    case 'judging_rubric.md':
      return 'the blinded detection question'
    case 'directional_rubric.md':
      return 'D1–D3 + quality scoring guide'
    case 'directional_stats.md':
      return 'proximity-broken-out stance/quality'
    default:
      return ''
  }
}

export function ExportScreen({ experimentId }: ExportScreenProps) {
  const [state, setState] = useState<ExportState>({ phase: 'idle' })
  const [copied, setCopied] = useState(false)

  if (experimentId === null) {
    return (
      <section className="panel" aria-labelledby="screen-title">
        <p className="eyebrow">Step 05 · export</p>
        <h1 className="title" id="screen-title">
          Export artifacts
        </h1>
        <div className="note-block">
          Freeze and run an experiment first — then return here to write out the
          dataset, blinded pack, and answer key.
        </div>
      </section>
    )
  }

  async function runExport() {
    setState({ phase: 'loading' })
    setCopied(false)
    try {
      const res = await fetch(`/api/export/${experimentId}`, { method: 'POST' })
      const data = (await res.json()) as Partial<ExportResult> & {
        error?: string
      }
      if (!res.ok) {
        setState({
          phase: 'error',
          message: data.error ?? `Export failed (${res.status})`,
        })
        return
      }
      setState({
        phase: 'done',
        result: { outDir: data.outDir ?? '', files: data.files ?? [] },
      })
    } catch (err: unknown) {
      setState({
        phase: 'error',
        message: err instanceof Error ? err.message : 'Export failed',
      })
    }
  }

  async function copyPath(outDir: string) {
    if (!navigator.clipboard?.writeText) return
    try {
      await navigator.clipboard.writeText(outDir)
      setCopied(true)
    } catch {
      // Clipboard access can be denied; leave the label unchanged.
    }
  }

  return (
    <section className="panel" aria-labelledby="screen-title">
      <p className="eyebrow">Step 05 · export</p>
      <h1 className="title" id="screen-title">
        Export artifacts
      </h1>
      <p className="lede">
        Everything a blind judging session and a write-up need — with the answer
        key kept separate from the blinded pack.
      </p>

      {state.phase === 'error' && (
        <div className="gate">
          <div className="gate-title bad">✕ {state.message}</div>
        </div>
      )}

      {state.phase === 'done' && (
        <>
          <ul className="artifact-list">
            {state.result.files.map((file) => (
              <li key={file}>
                <span className="fname">{file}</span>
                <span className="fdesc">{describeArtifact(file)}</span>
              </li>
            ))}
          </ul>

          <div className="path-note">written to → {state.result.outDir}</div>

          <div className="btn-row">
            <button
              type="button"
              className="btn secondary"
              onClick={() => copyPath(state.result.outDir)}
            >
              {copied ? 'Copied ✓' : 'Copy path'}
            </button>
          </div>
        </>
      )}

      {state.phase !== 'done' && (
        <div className="btn-row">
          <button
            type="button"
            className="btn"
            onClick={runExport}
            disabled={state.phase === 'loading'}
          >
            {state.phase === 'loading' ? 'Exporting…' : 'Export all →'}
          </button>
        </div>
      )}
    </section>
  )
}
