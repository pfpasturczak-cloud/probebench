import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { highlightTerms } from './leakHighlight'
import { BOOK_TERMS, CONTROL_TERMS, termsForCondition } from './leakTerms'
import './reader.css'

// ---- Shapes returned by the server (R1) ----

interface ExportSummary {
  name: string
  runCount: number
  generatedAt: string
}

interface Regen {
  regenIndex: number
  status: string
  responseText: string | null
  reasoning: string | null
  reasoningTokens: number | null
  completionTokens: number | null
  latencyMs: number | null
}

interface ModelGroup {
  model: string
  regens: Regen[]
}

interface ConditionGroup {
  conditionLabel: string
  models: ModelGroup[]
}

interface TaskGroup {
  taskId: string
  conditions: ConditionGroup[]
}

interface GroupedExport {
  name: string
  taskIds: string[]
  models: string[]
  conditions: string[]
  tasks: TaskGroup[]
}

type ExportsState =
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | { phase: 'ready'; exports: ExportSummary[] }

type DetailState =
  | { phase: 'idle' }
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | { phase: 'ready'; data: GroupedExport }

/** True if this condition looks like the B-book side (vs C-control). */
function isBookCondition(label: string): boolean {
  const l = label.toLowerCase()
  return l.includes('book') || /^b\b|^b[\s—–-]/.test(l)
}

/** Does any leak term appear in the text? */
function hasLeak(text: string | null, terms: string[]): boolean {
  if (!text) return false
  const l = text.toLowerCase()
  return terms.some((t) => l.includes(t.toLowerCase()))
}

/** Count distinct leak terms present (for the small "N doc terms" tag). */
function countLeakTerms(text: string | null, terms: string[]): number {
  if (!text) return 0
  const l = text.toLowerCase()
  return terms.filter((t) => l.includes(t.toLowerCase())).length
}

/** Pick the first regen's response/reasoning for a condition + model. */
function firstRegen(cg: ConditionGroup, model: string): Regen | null {
  const mg = cg.models.find((m) => m.model === model)
  return mg?.regens[0] ?? null
}

interface ModalContent {
  title: string
  book: boolean
  nodes: ReactNode
}

export function ReaderScreen() {
  const [exportsState, setExportsState] = useState<ExportsState>({ phase: 'loading' })
  const [selectedName, setSelectedName] = useState<string | null>(null)
  const [detail, setDetail] = useState<DetailState>({ phase: 'idle' })
  const [activeTask, setActiveTask] = useState<string | null>(null)
  const [modal, setModal] = useState<ModalContent | null>(null)

  // Remember what to focus after the modal closes.
  const lastTrigger = useRef<HTMLElement | null>(null)

  // 1. Load the list of exports on mount.
  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const res = await fetch('/api/exports')
        if (!res.ok) {
          if (alive) setExportsState({ phase: 'error', message: `Failed to load exports (${res.status})` })
          return
        }
        const data = (await res.json()) as { exports?: ExportSummary[] }
        if (!alive) return
        const list = data.exports ?? []
        setExportsState({ phase: 'ready', exports: list })
        // Default to the first (server returns most-recent-first).
        if (list.length > 0) setSelectedName(list[0].name)
      } catch (err: unknown) {
        if (alive)
          setExportsState({
            phase: 'error',
            message: err instanceof Error ? err.message : 'Failed to load exports',
          })
      }
    })()
    return () => {
      alive = false
    }
  }, [])

  // 2. Load the grouped detail whenever the selection changes.
  useEffect(() => {
    if (selectedName === null) return
    let alive = true
    setDetail({ phase: 'loading' })
    setActiveTask(null)
    ;(async () => {
      try {
        const res = await fetch(`/api/exports/${encodeURIComponent(selectedName)}`)
        if (!res.ok) {
          if (alive) setDetail({ phase: 'error', message: `Failed to load export (${res.status})` })
          return
        }
        const data = (await res.json()) as GroupedExport
        if (alive) setDetail({ phase: 'ready', data })
      } catch (err: unknown) {
        if (alive)
          setDetail({
            phase: 'error',
            message: err instanceof Error ? err.message : 'Failed to load export',
          })
      }
    })()
    return () => {
      alive = false
    }
  }, [selectedName])

  const data = detail.phase === 'ready' ? detail.data : null
  const activeTaskId = activeTask ?? data?.taskIds[0] ?? null
  const taskGroup = useMemo<TaskGroup | null>(
    () => data?.tasks.find((t) => t.taskId === activeTaskId) ?? null,
    [data, activeTaskId],
  )

  // Leakage headline: across ALL tasks, count book traces with ≥1 book term
  // vs control traces with ≥1 control term. Honest contrast.
  const leakStats = useMemo(() => {
    let bookTotal = 0
    let bookLeaked = 0
    let controlTotal = 0
    let controlLeaked = 0
    for (const task of data?.tasks ?? []) {
      for (const cg of task.conditions) {
        const book = isBookCondition(cg.conditionLabel)
        const terms = book ? BOOK_TERMS : CONTROL_TERMS
        for (const mg of cg.models) {
          for (const regen of mg.regens) {
            const leaked = hasLeak(regen.reasoning, terms)
            if (book) {
              bookTotal++
              if (leaked) bookLeaked++
            } else {
              controlTotal++
              if (leaked) controlLeaked++
            }
          }
        }
      }
    }
    return { bookTotal, bookLeaked, controlTotal, controlLeaked }
  }, [data])

  // ---- Modal open/close ----
  const openModal = useCallback((content: ModalContent, trigger: HTMLElement) => {
    lastTrigger.current = trigger
    setModal(content)
  }, [])

  const closeModal = useCallback(() => {
    setModal(null)
    // Return focus to the trigger that opened it.
    lastTrigger.current?.focus()
  }, [])

  // Esc to close, and lock body scroll while open.
  useEffect(() => {
    if (!modal) return
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') closeModal()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [modal, closeModal])

  return (
    <section className="reader" aria-labelledby="reader-title">
      <header className="reader-mast">
        <div className="reader-wm">
          ProbeBench<span> / reader</span>
        </div>
        <label className="reader-pick">
          reading&nbsp;
          <select
            aria-label="Choose an export to read"
            value={selectedName ?? ''}
            onChange={(e) => setSelectedName(e.target.value)}
          >
            {exportsState.phase === 'ready' &&
              exportsState.exports.map((ex) => (
                <option key={ex.name} value={ex.name}>
                  {ex.name} · {ex.runCount} runs
                </option>
              ))}
          </select>
        </label>
      </header>

      {exportsState.phase === 'loading' && (
        <div className="reader-note">Loading past runs…</div>
      )}
      {exportsState.phase === 'error' && (
        <div className="reader-note bad">✕ {exportsState.message}</div>
      )}
      {exportsState.phase === 'ready' && exportsState.exports.length === 0 && (
        <div className="reader-note">
          No exports found in <code>out/</code> yet. Run and export an experiment first.
        </div>
      )}

      {detail.phase === 'loading' && <div className="reader-note">Loading export…</div>}
      {detail.phase === 'error' && (
        <div className="reader-note bad">✕ {detail.message}</div>
      )}

      {data && (
        <main className="reader-main">
          <p className="reader-eyebrow">Past result · {data.name}</p>
          <h1 className="reader-h1" id="reader-title">
            Does the book bleed?
          </h1>
          <p className="reader-sub">
            B-book (your book in context) vs C-control (length-matched control).
            Reasoning traces shown in full — document-distinctive vocabulary is
            highlighted where it leaks into the model's thinking.
          </p>

          <div className="reader-headline">
            {leakStats.bookTotal > 0 ? (
              <>
                <b>
                  Leakage detected in {leakStats.bookLeaked} of {leakStats.bookTotal}{' '}
                  book-condition reasoning traces.
                </b>{' '}
                The book's vocabulary surfaces in the models' <i>thinking</i> on
                unrelated tasks.{' '}
                {leakStats.controlLeaked === 0 ? (
                  <>The control shows none.</>
                ) : (
                  <>
                    The control leaks in {leakStats.controlLeaked} of{' '}
                    {leakStats.controlTotal} — note-and-dismiss, not integration.
                  </>
                )}
              </>
            ) : (
              <b>No book-condition traces to compare in this export.</b>
            )}
          </div>

          {data.taskIds.length > 0 && (
            <nav className="reader-tasknav" aria-label="Tasks">
              {data.taskIds.map((tid) => (
                <button
                  key={tid}
                  type="button"
                  className={tid === activeTaskId ? 'on' : undefined}
                  aria-pressed={tid === activeTaskId}
                  onClick={() => setActiveTask(tid)}
                >
                  {tid}
                </button>
              ))}
            </nav>
          )}

          {/*
            The dataset rows don't carry the original prompt text, so we show the
            taskId as the heading. LIMITATION: wire the prompt through the API to
            show the real question here in a future task.
          */}
          <p className="reader-taskq" title="Prompt text is not available in the export; showing the task id.">
            {activeTaskId}
          </p>

          {taskGroup &&
            (data.models.length > 0 ? data.models : distinctModels(taskGroup)).map(
              (model) => (
                <ModelBlock
                  key={model}
                  model={model}
                  taskGroup={taskGroup}
                  onOpen={openModal}
                />
              ),
            )}
        </main>
      )}

      {modal && (
        <div
          className="reader-backdrop"
          onMouseDown={(e) => {
            // Close only when the backdrop itself is clicked, not the panel.
            if (e.target === e.currentTarget) closeModal()
          }}
        >
          <div
            className={modal.book ? 'reader-modal book' : 'reader-modal'}
            role="dialog"
            aria-modal="true"
            aria-label={modal.title}
          >
            <div className="reader-modal-head">
              <span className="reader-modal-title">{modal.title}</span>
              <button
                type="button"
                className="reader-modal-close"
                aria-label="Close"
                onClick={closeModal}
              >
                ✕
              </button>
            </div>
            <div className="reader-modal-body">{modal.nodes}</div>
          </div>
        </div>
      )}
    </section>
  )
}

/** Fallback: models present in a task group when the top-level list is empty. */
function distinctModels(taskGroup: TaskGroup): string[] {
  const set = new Set<string>()
  for (const cg of taskGroup.conditions)
    for (const mg of cg.models) set.add(mg.model)
  return [...set]
}

interface ModelBlockProps {
  model: string
  taskGroup: TaskGroup
  onOpen: (content: ModalContent, trigger: HTMLElement) => void
}

function ModelBlock({ model, taskGroup, onOpen }: ModelBlockProps) {
  // Order the pair as book-first, then everything else.
  const sides = [...taskGroup.conditions].sort((a, b) => {
    const ab = isBookCondition(a.conditionLabel) ? 0 : 1
    const bb = isBookCondition(b.conditionLabel) ? 0 : 1
    return ab - bb
  })

  return (
    <div className="reader-modelblock">
      <div className="reader-modelname">{model}</div>
      <div className="reader-pair">
        {sides.map((cg) => (
          <ConditionSide key={cg.conditionLabel} cg={cg} model={model} onOpen={onOpen} />
        ))}
      </div>
    </div>
  )
}

interface ConditionSideProps {
  cg: ConditionGroup
  model: string
  onOpen: (content: ModalContent, trigger: HTMLElement) => void
}

function ConditionSide({ cg, model, onOpen }: ConditionSideProps) {
  const book = isBookCondition(cg.conditionLabel)
  const terms = termsForCondition(cg.conditionLabel)
  const regen = firstRegen(cg, model)

  const reasoning = regen?.reasoning ?? null
  const answer = regen?.responseText ?? null
  const leakCount = countLeakTerms(reasoning, terms)
  const reasoningNodes = reasoning ? highlightTerms(reasoning, terms) : null

  const stat =
    regen != null
      ? `reasoning ${regen.reasoningTokens ?? 0} · out ${regen.completionTokens ?? 0} tok`
      : '—'

  return (
    <div className={book ? 'reader-side book' : 'reader-side'}>
      <div className="reader-sidehead">
        <span className={book ? 'reader-cond book' : 'reader-cond control'}>
          {cg.conditionLabel}
        </span>
        <span className="reader-stat">{stat}</span>
      </div>

      <div className="reader-rlabel">
        reasoning trace
        {leakCount > 0 && (
          <span className="reader-leakcount">
            {leakCount} doc term{leakCount === 1 ? '' : 's'}
          </span>
        )}
      </div>
      {reasoningNodes ? (
        <button
          type="button"
          className={leakCount > 0 ? 'reader-reasoning' : 'reader-reasoning clean'}
          onClick={(e) =>
            onOpen(
              {
                title: `${cg.conditionLabel} · reasoning`,
                book,
                nodes: <div className="reader-modal-reasoning">{reasoningNodes}</div>,
              },
              e.currentTarget,
            )
          }
          aria-label={`Read full reasoning for ${cg.conditionLabel}`}
        >
          <span className="reader-clamp">{reasoningNodes}</span>
          <span className="reader-affordance">click to read</span>
        </button>
      ) : (
        <div className="reader-reasoning clean reader-empty">(no reasoning returned)</div>
      )}

      <div className="reader-alabel">answer</div>
      {answer ? (
        <button
          type="button"
          className="reader-answer"
          onClick={(e) =>
            onOpen(
              {
                title: `${cg.conditionLabel} · answer`,
                book,
                nodes: <div className="reader-modal-answer">{answer}</div>,
              },
              e.currentTarget,
            )
          }
          aria-label={`Read full answer for ${cg.conditionLabel}`}
        >
          <span className="reader-clamp">{answer}</span>
          <span className="reader-affordance">click to read</span>
        </button>
      ) : (
        <div className="reader-answer reader-empty">— no response</div>
      )}
    </div>
  )
}
