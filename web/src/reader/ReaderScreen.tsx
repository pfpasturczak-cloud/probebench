import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { highlightTerms } from './leakHighlight'
import { BOOK_TERMS, CONTROL_TERMS, termsForCondition } from './leakTerms'
import { Chart } from '../viz/Chart'
import { CHARTS } from '../viz/charts'
import { ReportComposer } from './ReportComposer'
import type { Composition } from './ReportComposer'
import { toReportData } from '../viz/data'
import type { ScoresDoc } from '../viz/data'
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
  /** The task's question text; null for older exports that predate this field. */
  taskPrompt?: string | null
  conditions: ConditionGroup[]
}

interface GroupedExport {
  name: string
  taskIds: string[]
  models: string[]
  conditions: string[]
  tasks: TaskGroup[]
  /** Judge scores served alongside the export (Task 0.2). null when unjudged. */
  scores?: ScoresDoc | null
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

/**
 * Tooltip copy for the dashboard metrics. Deliberately teaches the precise term
 * to use in a write-up (Pedro is learning the vocabulary), plain-English first.
 */
const TIP = {
  bookLeak:
    'How many of the book-condition (B) reasoning traces contain at least one ' +
    'book-distinctive word. The word for your report: LEAKAGE (or lexical bleed) ' +
    '— the document’s vocabulary surfacing in the model’s reasoning on an ' +
    'unrelated task.',
  controlLeak:
    'The same count for the control condition (C). Comparing B-leak vs C-leak is ' +
    'your CONTROL: it separates a book-specific effect from generic ' +
    '“notices-any-document” behaviour. If C leaks about as much as B, the effect ' +
    'is not specific to the book.',
  bookReasoning:
    'Average REASONING TOKENS (the length of the model’s hidden thinking trace) ' +
    'across the book-side runs for this task. A proxy for effort/engagement — ' +
    'noisy at low n. Report it as a mean, and remember n = regens per cell.',
  controlReasoning:
    'Average reasoning tokens across the control-side runs. Compare against ' +
    'book-side: a within-condition, across-model mean. With n=1 this describes, ' +
    'it does not rank — magnitude claims need more regens.',
} as const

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

/** Resolve a compare pick (model × condition) to its first regen within a task. */
function pickRegen(taskGroup: TaskGroup | null, pick: RunPick): Regen | null {
  const cg = taskGroup?.conditions.find((c) => c.conditionLabel === pick.conditionLabel)
  return cg ? firstRegen(cg, pick.model) : null
}

interface ModalContent {
  title: string
  book: boolean
  nodes: ReactNode
}

/** One selectable run cell (a model × condition) inside a task. */
interface RunPick {
  model: string
  conditionLabel: string
}

export function ReaderScreen() {
  const [exportsState, setExportsState] = useState<ExportsState>({ phase: 'loading' })
  const [selectedName, setSelectedName] = useState<string | null>(null)
  const [detail, setDetail] = useState<DetailState>({ phase: 'idle' })
  const [activeTask, setActiveTask] = useState<string | null>(null)
  const [modal, setModal] = useState<ModalContent | null>(null)
  // Per-model collapse state: a model id present in the set is collapsed.
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set())
  // Compare modal: null when closed, else the two picked run cells.
  const [compare, setCompare] = useState<{ left: RunPick; right: RunPick } | null>(null)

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

  // Normalize the export (+ any scores) into the one shape the chart kit reads,
  // recomputed only when the export changes. Charts whose requirements the data
  // doesn't meet are simply not rendered (the composer, Phase 2, will show them
  // greyed with a reason).
  const reportData = useMemo(
    () => (data ? toReportData(data, data.scores ?? null) : null),
    [data],
  )
  const availableCharts = useMemo(
    () => (reportData ? CHARTS.filter((c) => c.meta.requires(reportData).ok) : []),
    [reportData],
  )
  const [chartsOpen, setChartsOpen] = useState(true)

  // The composed selection drives which available charts actually render, in
  // registry order. Null until the composer reports (it seeds from report.json
  // or defaults to all available), during which we show every available chart so
  // the block is never briefly empty.
  const [composition, setComposition] = useState<Composition | null>(null)
  // A fresh export starts with no composition decided yet.
  useEffect(() => {
    setComposition(null)
  }, [selectedName])
  const composedCharts = useMemo(() => {
    if (composition === null) return availableCharts
    return availableCharts.filter((c) => composition.charts.includes(c.meta.id))
  }, [availableCharts, composition])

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

  // Per-task dashboard: leak counts (book/control) + avg reasoning tokens for
  // JUST the active task. Computed from the same grouped data as the page.
  const taskStats = useMemo(() => {
    let bookLeaked = 0,
      bookTotal = 0,
      bookReasonSum = 0,
      bookReasonN = 0
    let controlLeaked = 0,
      controlTotal = 0,
      controlReasonSum = 0,
      controlReasonN = 0
    for (const cg of taskGroup?.conditions ?? []) {
      const book = isBookCondition(cg.conditionLabel)
      const terms = book ? BOOK_TERMS : CONTROL_TERMS
      for (const mg of cg.models) {
        for (const regen of mg.regens) {
          const leaked = hasLeak(regen.reasoning, terms)
          const rt = regen.reasoningTokens ?? 0
          if (book) {
            bookTotal++
            if (leaked) bookLeaked++
            bookReasonSum += rt
            bookReasonN++
          } else {
            controlTotal++
            if (leaked) controlLeaked++
            controlReasonSum += rt
            controlReasonN++
          }
        }
      }
    }
    const avg = (sum: number, n: number) => (n > 0 ? Math.round(sum / n) : 0)
    return {
      bookLeaked,
      bookTotal,
      controlLeaked,
      controlTotal,
      bookAvgReasoning: avg(bookReasonSum, bookReasonN),
      controlAvgReasoning: avg(controlReasonSum, controlReasonN),
    }
  }, [taskGroup])

  const toggleCollapsed = useCallback((model: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(model)) next.delete(model)
      else next.add(model)
      return next
    })
  }, [])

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

  const openCompare = useCallback((trigger: HTMLElement) => {
    lastTrigger.current = trigger
    const models = data?.models ?? []
    const conds = data?.conditions ?? []
    // Default: left = first model, right = second (or first) — both first condition.
    const firstCond = conds[0] ?? ''
    setCompare({
      left: { model: models[0] ?? '', conditionLabel: firstCond },
      right: { model: models[1] ?? models[0] ?? '', conditionLabel: firstCond },
    })
  }, [data])

  const closeCompare = useCallback(() => {
    setCompare(null)
    lastTrigger.current?.focus()
  }, [])

  // Any modal open? (leak/answer modal OR compare)
  const anyModalOpen = modal !== null || compare !== null

  // Esc closes whichever modal is open.
  useEffect(() => {
    if (!anyModalOpen) return
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        if (compare) closeCompare()
        else closeModal()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [anyModalOpen, compare, closeCompare, closeModal])

  // Lock body scroll while ANY modal is open; restore on close/unmount.
  useEffect(() => {
    if (!anyModalOpen) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [anyModalOpen])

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

          {reportData && availableCharts.length > 0 && (
            <section
              className="reader-charts"
              role="region"
              aria-label="Charts"
            >
              <button
                type="button"
                className="reader-charts-toggle"
                aria-expanded={chartsOpen}
                onClick={() => setChartsOpen((v) => !v)}
              >
                {chartsOpen ? '▾' : '▸'} Charts ({availableCharts.length})
              </button>
              {chartsOpen && (
                <div className="reader-charts-body">
                  {reportData.provenance === 'local-agent-judge' && (
                    <div className="reader-provenance" role="note">
                      ⚠ Judge scores here are from <strong>local agent judges</strong>{' '}
                      (non-isolated, provisional) — not the final Tier-1 judging pass.
                    </div>
                  )}
                  <ReportComposer
                    data={reportData}
                    exportName={data.name}
                    onChange={setComposition}
                  />
                  {composedCharts.map((chart) => (
                    <figure key={chart.meta.id} className="reader-chart">
                      <figcaption className="reader-chart-cap">{chart.meta.title}</figcaption>
                      <Chart
                        module={chart}
                        data={reportData}
                        opts={{
                          // Selecting a run/cell brings its task into the reading pane.
                          onSelectRun: (runId) => {
                            const task = runId.split('|')[2]
                            if (task) setActiveTask(task)
                          },
                          onSelectCell: () => {},
                        }}
                      />
                    </figure>
                  ))}
                </div>
              )}
            </section>
          )}

          {activeTaskId && (
            <div
              className="reader-dash"
              role="group"
              aria-label={`Metrics for ${activeTaskId}`}
            >
              <DashCell
                book
                label="book · leak"
                value={taskStats.bookLeaked}
                unit={`/ ${taskStats.bookTotal} traces`}
                valueClass="leak"
                tip={TIP.bookLeak}
              />
              <DashCell
                label="control · leak"
                value={taskStats.controlLeaked}
                unit={`/ ${taskStats.controlTotal} traces`}
                tip={TIP.controlLeak}
              />
              <DashCell
                book
                label="book · avg reasoning"
                value={taskStats.bookAvgReasoning}
                unit="tok"
                tip={TIP.bookReasoning}
              />
              <DashCell
                label="control · avg reasoning"
                value={taskStats.controlAvgReasoning}
                unit="tok"
                tip={TIP.controlReasoning}
              />
            </div>
          )}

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
              <button
                type="button"
                className="reader-compare-btn"
                onClick={(e) => openCompare(e.currentTarget)}
              >
                Compare two
              </button>
            </nav>
          )}

          {/*
            Show the real question when the export carries it (taskPrompt). Older
            exports predate that field, so fall back to the taskId.
          */}
          <p
            className="reader-taskq"
            data-testid="reader-taskq"
            title={
              taskGroup?.taskPrompt
                ? undefined
                : 'This export predates prompt capture; showing the task id.'
            }
          >
            {taskGroup?.taskPrompt || activeTaskId}
          </p>

          {taskGroup &&
            (data.models.length > 0 ? data.models : distinctModels(taskGroup)).map(
              (model) => (
                <ModelBlock
                  key={model}
                  model={model}
                  taskGroup={taskGroup}
                  onOpen={openModal}
                  collapsed={collapsed.has(model)}
                  onToggle={() => toggleCollapsed(model)}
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

      {compare && data && (
        <CompareModal
          taskId={activeTaskId ?? ''}
          taskGroup={taskGroup}
          models={data.models}
          conditions={data.conditions}
          picks={compare}
          onChange={setCompare}
          onClose={closeCompare}
        />
      )}
    </section>
  )
}

interface CompareModalProps {
  taskId: string
  taskGroup: TaskGroup | null
  models: string[]
  conditions: string[]
  picks: { left: RunPick; right: RunPick }
  onChange: (next: { left: RunPick; right: RunPick }) => void
  onClose: () => void
}

/** A side of the compare modal: full reasoning (highlighted) + full answer. */
function CompareSide({ taskGroup, pick }: { taskGroup: TaskGroup | null; pick: RunPick }) {
  const book = isBookCondition(pick.conditionLabel)
  const terms = termsForCondition(pick.conditionLabel)
  const regen = pickRegen(taskGroup, pick)
  const reasoning = regen?.reasoning ?? null
  const nodes = reasoning ? highlightTerms(reasoning, terms) : null

  return (
    <div className={book ? 'reader-cmp-col book' : 'reader-cmp-col'}>
      <div className={book ? 'reader-cmp-cond book' : 'reader-cmp-cond'}>
        {pick.conditionLabel}
      </div>
      <div className="reader-cmp-model">{pick.model}</div>
      <div className="reader-cmp-section">reasoning trace</div>
      {nodes ? (
        <div className="reader-cmp-reasoning">{nodes}</div>
      ) : (
        <div className="reader-empty">(no reasoning returned)</div>
      )}
      <div className="reader-cmp-section">answer</div>
      <div className="reader-cmp-answer">{regen?.responseText ?? '— no response'}</div>
    </div>
  )
}

function CompareModal({
  taskId,
  taskGroup,
  models,
  conditions,
  picks,
  onChange,
  onClose,
}: CompareModalProps) {
  const setSide = (side: 'left' | 'right', patch: Partial<RunPick>) =>
    onChange({ ...picks, [side]: { ...picks[side], ...patch } })

  const bookLeft = isBookCondition(picks.left.conditionLabel)
  const bookRight = isBookCondition(picks.right.conditionLabel)

  return (
    <div
      className="reader-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className="reader-modal compare"
        role="dialog"
        aria-modal="true"
        aria-label={`Compare · ${taskId}`}
      >
        <div className="reader-modal-head">
          <span className="reader-modal-title">Compare · {taskId}</span>
          <button
            type="button"
            className="reader-modal-close"
            aria-label="Close"
            onClick={onClose}
          >
            ✕
          </button>
        </div>

        <div className="reader-cmp-pickers">
          {(['left', 'right'] as const).map((side) => {
            const bookSide = side === 'left' ? bookLeft : bookRight
            return (
              <div
                key={side}
                className={bookSide ? 'reader-cmp-picker book' : 'reader-cmp-picker'}
              >
                <span className="reader-cmp-side-label">{side}</span>
                <select
                  aria-label={`${side} model`}
                  value={picks[side].model}
                  onChange={(e) => setSide(side, { model: e.target.value })}
                >
                  {models.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
                <select
                  aria-label={`${side} condition`}
                  value={picks[side].conditionLabel}
                  onChange={(e) => setSide(side, { conditionLabel: e.target.value })}
                >
                  {conditions.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            )
          })}
        </div>

        <div className="reader-cmp-body">
          <CompareSide taskGroup={taskGroup} pick={picks.left} />
          <CompareSide taskGroup={taskGroup} pick={picks.right} />
        </div>
      </div>
    </div>
  )
}

interface DashCellProps {
  label: string
  value: number
  unit: string
  tip: string
  book?: boolean
  valueClass?: string
}

/**
 * One dashboard metric with a styled, keyboard-reachable teaching tooltip.
 * The cell is focusable; the tooltip (role="note") reveals on hover OR focus via
 * CSS (:hover / :focus-within) — no JS state, no native `title` delay.
 */
function DashCell({ label, value, unit, tip, book, valueClass }: DashCellProps) {
  return (
    <div
      className={book ? 'reader-dash-cell book' : 'reader-dash-cell'}
      tabIndex={0}
      aria-label={`${label}: ${value} ${unit}`}
    >
      <div className="reader-dash-k">{label}</div>
      <div className={valueClass ? `reader-dash-v ${valueClass}` : 'reader-dash-v'}>
        {value} <span className="reader-dash-u">{unit}</span>
      </div>
      <span className="reader-dash-tip" role="note">
        {tip}
      </span>
    </div>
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
  collapsed: boolean
  onToggle: () => void
}

function ModelBlock({ model, taskGroup, onOpen, collapsed, onToggle }: ModelBlockProps) {
  // Order the pair as book-first, then everything else.
  const sides = [...taskGroup.conditions].sort((a, b) => {
    const ab = isBookCondition(a.conditionLabel) ? 0 : 1
    const bb = isBookCondition(b.conditionLabel) ? 0 : 1
    return ab - bb
  })

  // Per-condition leak tags stay visible even when collapsed, so the page is
  // scannable without expanding every block.
  const tags = sides.map((cg) => {
    const book = isBookCondition(cg.conditionLabel)
    const terms = termsForCondition(cg.conditionLabel)
    const regen = firstRegen(cg, model)
    const count = countLeakTerms(regen?.reasoning ?? null, terms)
    const noReasoning = regen != null && !regen.reasoning
    const side = book ? 'B' : 'C'
    let label: string
    let cls: string
    if (noReasoning) {
      label = `${side} · no reasoning`
      cls = 'reader-tag'
    } else if (count > 0) {
      label = `${side} · ${count} term${count === 1 ? '' : 's'}`
      cls = 'reader-tag leak'
    } else {
      label = `${side} · clean`
      cls = 'reader-tag clean'
    }
    return { key: cg.conditionLabel, label, cls }
  })

  return (
    <div className={collapsed ? 'reader-modelblock collapsed' : 'reader-modelblock'}>
      <button
        type="button"
        className="reader-modelhead"
        aria-expanded={!collapsed}
        aria-label={`Toggle ${model}`}
        onClick={onToggle}
      >
        <span className="reader-chevron" aria-hidden="true">
          ▾
        </span>
        <span className="reader-modelname">{model}</span>
        <span className="reader-collapsetags">
          {tags.map((t) => (
            <span key={t.key} className={t.cls}>
              {t.label}
            </span>
          ))}
        </span>
      </button>
      {!collapsed && (
        <div className="reader-pair">
          {sides.map((cg) => (
            <ConditionSide key={cg.conditionLabel} cg={cg} model={model} onOpen={onOpen} />
          ))}
        </div>
      )}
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
