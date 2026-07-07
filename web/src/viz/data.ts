/**
 * ReportData — the single normalized shape every chart consumes.
 *
 * Charts never touch the raw export JSON. This adapter is the one place where
 * usage-field fallbacks, answer-word counting, and the judge-score join happen,
 * so those concerns are tested once here and reused by every chart and by the
 * standalone findings export.
 *
 * Nothing here is probe-specific: model names, condition labels, task ids and
 * metrics all come from the data. The only vocabulary the adapter owns is the
 * four behavioral metrics it derives per run.
 */

// ---- Input shapes (what `GET /api/exports/:name` returns) -----------------

/** One regeneration as the grouped export payload flattens it. */
export interface ExportRegen {
  regenIndex: number
  status: string
  responseText: string | null
  reasoning: string | null
  reasoningTokens: number | null
  completionTokens: number | null
  latencyMs: number | null
}

export interface ExportModelGroup {
  model: string
  regens: ExportRegen[]
}

export interface ExportConditionGroup {
  conditionLabel: string
  models: ExportModelGroup[]
}

export interface ExportTaskGroup {
  taskId: string
  taskPrompt?: string | null
  conditions: ExportConditionGroup[]
}

/** The grouped export payload the server serves and the reader consumes. */
export interface ExportPayload {
  name: string
  taskIds: string[]
  models: string[]
  conditions: string[]
  tasks: ExportTaskGroup[]
}

// ---- Scores shapes (mirror of src/export/scores.ts, web-side) -------------
// The engine owns the authoritative schema + guard; the web bundle is a
// separate tsconfig and cannot import from src/, so the read shape is mirrored
// here. The server validates before it ever reaches the browser.

export interface Rubric {
  name: string
  scale: [number, number]
  anchors: Record<string, string>
}

export interface JudgeInfo {
  id: string
  kind: string
  blinded: boolean
}

export interface HumanAnchor {
  runId: string
  humanScore: number
  judgeMean: number
  agrees: boolean
}

export interface RunScore {
  runId: string
  model: string
  condition: string
  taskId: string
  regenIndex: number
  judgeScores: Record<string, number>
}

export interface ScoresDoc {
  experimentId: string
  rubric: Rubric
  judges: JudgeInfo[]
  humanAnchors: HumanAnchor[]
  scores: RunScore[]
  /** Origin marker, e.g. 'local-agent-judge' for a provisional local pass. */
  provenance?: string
}

// ---- Output shape ---------------------------------------------------------

/** A judged run's collapsed verdict: mean, agreement spread, sorted votes. */
export interface JudgeVerdict {
  mean: number
  spread: number
  votes: number[]
}

/** The four behavioral metrics every run carries (missing usage → 0). */
export interface RunMetrics {
  reasoningTokens: number
  answerWords: number
  completionTokens: number
  latencyMs: number
}

/** One run: a single regeneration of one (model, condition, task) cell. */
export interface Run {
  id: string
  model: string
  condition: string
  task: string
  regen: number
  metrics: RunMetrics
  judge?: JudgeVerdict
}

/** The normalized dataset that feeds every chart. */
export interface ReportData {
  experimentId: string
  models: string[]
  conditions: string[]
  tasks: string[]
  runs: Run[]
  rubric?: Rubric
  judges?: JudgeInfo[]
  humanAnchors?: HumanAnchor[]
  /** Scores origin marker (e.g. 'local-agent-judge'), surfaced as a UI caveat. */
  provenance?: string
}

/**
 * Identity of one run. runId is not present in the grouped export payload, so
 * the stable key is the (model, condition, task, regen) tuple — which BOTH the
 * export and scores.json carry. This is also the join key for judge scores.
 */
function runKey(model: string, condition: string, task: string, regen: number): string {
  return `${model}|${condition}|${task}|${regen}`
}

/** Count whitespace-separated words in `text`; null/empty → 0. */
function wordCount(text: string | null): number {
  if (!text) return 0
  const trimmed = text.trim()
  if (trimmed === '') return 0
  return trimmed.split(/\s+/).length
}

/** Collapse one run's per-judge scores into mean / spread / sorted votes. */
function verdict(judgeScores: Record<string, number>): JudgeVerdict {
  const votes = Object.values(judgeScores).sort((a, b) => a - b)
  const mean = votes.reduce((sum, v) => sum + v, 0) / votes.length
  const spread = votes[votes.length - 1] - votes[0]
  return { mean, spread, votes }
}

/**
 * Normalize a grouped export payload (+ optional scores) into {@link ReportData}.
 *
 * models / conditions / tasks are enumerated in FIRST-SEEN order by walking the
 * runs, not by trusting the server's sorted arrays — the charts want the
 * probe's authored order. Each regeneration becomes one run; judge scores are
 * joined by the (model, condition, task, regen) tuple. When `scores` is null the
 * runs carry no `judge` and rubric/judges/humanAnchors are omitted.
 */
export function toReportData(exp: ExportPayload, scores: ScoresDoc | null): ReportData {
  // Join index: tuple key → collapsed verdict.
  const judgeByKey = new Map<string, JudgeVerdict>()
  if (scores) {
    for (const s of scores.scores) {
      judgeByKey.set(runKey(s.model, s.condition, s.taskId, s.regenIndex), verdict(s.judgeScores))
    }
  }

  const models: string[] = []
  const conditions: string[] = []
  const tasks: string[] = []
  const seenModel = new Set<string>()
  const seenCondition = new Set<string>()
  const seenTask = new Set<string>()
  const runs: Run[] = []

  const note = (value: string, seen: Set<string>, into: string[]) => {
    if (!seen.has(value)) {
      seen.add(value)
      into.push(value)
    }
  }

  for (const task of exp.tasks) {
    note(task.taskId, seenTask, tasks)
    for (const condition of task.conditions) {
      note(condition.conditionLabel, seenCondition, conditions)
      for (const modelGroup of condition.models) {
        note(modelGroup.model, seenModel, models)
        for (const regen of modelGroup.regens) {
          const key = runKey(modelGroup.model, condition.conditionLabel, task.taskId, regen.regenIndex)
          runs.push({
            id: key,
            model: modelGroup.model,
            condition: condition.conditionLabel,
            task: task.taskId,
            regen: regen.regenIndex,
            metrics: {
              reasoningTokens: regen.reasoningTokens ?? 0,
              answerWords: wordCount(regen.responseText),
              completionTokens: regen.completionTokens ?? 0,
              latencyMs: regen.latencyMs ?? 0,
            },
            judge: judgeByKey.get(key),
          })
        }
      }
    }
  }

  return {
    experimentId: scores?.experimentId ?? exp.name,
    models,
    conditions,
    tasks,
    runs,
    ...(scores
      ? {
          rubric: scores.rubric,
          judges: scores.judges,
          humanAnchors: scores.humanAnchors,
          ...(scores.provenance !== undefined ? { provenance: scores.provenance } : {}),
        }
      : {}),
  }
}
