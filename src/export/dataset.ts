import type Database from 'better-sqlite3'
import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

/**
 * One fully-labeled row of the exported dataset: a run with its condition
 * resolved to a human label and usage parsed back into an object. This is the
 * UNBLINDED artifact — it carries model, condition, and regen index — and is
 * emitted as `dataset.jsonl`.
 */
export interface DatasetRow {
  runId: string
  experimentId: string
  model: string
  conditionLabel: string
  taskId: string
  /** The task's prompt/question text (from `tasks.prompt_text`). */
  prompt: string
  regenIndex: number
  status: string
  responseText: string | null
  /** The model's reasoning/thinking trace ('' when none, null when never executed). */
  reasoning: string | null
  usage: unknown
  latencyMs: number | null
  providerRequestId: string | null
}

interface DatasetJoinRow {
  id: string
  experiment_id: string
  model: string
  condition_label: string
  task_id: string
  prompt_text: string
  regen_index: number
  status: string
  response_text: string | null
  reasoning_text: string | null
  usage_json: string | null
  latency_ms: number | null
  provider_request_id: string | null
}

/**
 * Collect every run of an experiment as a fully-labeled {@link DatasetRow},
 * joining `runs` to `conditions` so `condition_id` resolves to its label.
 * Ordered by `execution_order` (the randomized logical order). `usage_json` is
 * parsed to an object, or `null` when absent.
 */
export function collectDataset(db: Database.Database, experimentId: string): DatasetRow[] {
  const rows = db
    .prepare(
      `SELECT r.id, r.experiment_id, r.model, c.label AS condition_label, r.task_id,
              t.prompt_text, r.regen_index, r.status, r.response_text, r.reasoning_text,
              r.usage_json, r.latency_ms, r.provider_request_id
         FROM runs r
         JOIN conditions c ON c.id = r.condition_id
         JOIN tasks t ON t.id = r.task_id AND t.experiment_id = r.experiment_id
        WHERE r.experiment_id = ?
        ORDER BY r.execution_order`,
    )
    .all(experimentId) as DatasetJoinRow[]

  return rows.map((r) => ({
    runId: r.id,
    experimentId: r.experiment_id,
    model: r.model,
    conditionLabel: r.condition_label,
    taskId: r.task_id,
    prompt: r.prompt_text,
    regenIndex: r.regen_index,
    status: r.status,
    responseText: r.response_text,
    reasoning: r.reasoning_text,
    usage: r.usage_json == null ? null : JSON.parse(r.usage_json),
    latencyMs: r.latency_ms,
    providerRequestId: r.provider_request_id,
  }))
}

/**
 * Write `rows` as JSONL — one JSON object per line — to `filePath`, creating
 * parent directories as needed. A trailing newline terminates the final line.
 */
export function writeDatasetJsonl(rows: DatasetRow[], filePath: string): void {
  mkdirSync(dirname(filePath), { recursive: true })
  const body = rows.map((r) => JSON.stringify(r)).join('\n')
  writeFileSync(filePath, rows.length > 0 ? body + '\n' : '', 'utf8')
}
