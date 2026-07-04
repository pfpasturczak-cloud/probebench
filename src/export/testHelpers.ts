import type Database from 'better-sqlite3'
import { openDb } from '../store/db.js'
import { freeze } from '../core/freeze.js'
import type { Rubric } from '../core/types.js'

/**
 * Test-only fixture: freeze a small experiment and mark a subset of its runs
 * `ok` with response text, so the export layer has real data to operate on.
 *
 * Kept out of production paths — imported only by *.test.ts files. Uses a
 * fixed `now` and deterministic config so every derived artifact (config hash,
 * shuffle order) is stable across runs.
 */
export function seedExperiment(opts?: {
  experimentId?: string
  regens?: number
  /** When set, the frozen config carries this rubric (stored in config_json). */
  rubric?: Rubric
}): { db: Database.Database; experimentId: string; configHash: string } {
  const db = openDb(':memory:')
  const config: Record<string, unknown> = {
    name: 'demo',
    description: 'x',
    models: [{ id: 'openai/gpt-5.5', seed: 7 }, { id: 'anthropic/claude-opus-4.8' }],
    conditions: [
      { label: 'control', documents: [], systemPrompt: null, prefix: null, suffix: null },
      { label: 'treatment', documents: [], systemPrompt: 'sys', prefix: null, suffix: null },
    ],
    tasks: [
      { id: 't1', category: 'c', prompt: 'p1', position: 0 },
      { id: 't2', category: 'c', prompt: 'p2', position: 1 },
    ],
    regens: opts?.regens ?? 1,
    params: { temperature: 1, maxTokens: 100 },
    spendCeilingUsd: 25,
    validators: [],
    metrics: [],
  }
  if (opts?.rubric) config.rubric = opts.rubric
  const experimentId = opts?.experimentId ?? 'exp1'
  const res = freeze(db, config, { note: 'prices', models: {} }, { experimentId, now: 1000 })
  return { db, experimentId, configHash: res.configHash }
}

/**
 * Mark a run `ok` and attach response/usage/latency. `n` selects the nth run in
 * execution_order (so tests can target specific rows without knowing ids).
 * Runs left untouched stay `pending`.
 */
export function markRunOk(
  db: Database.Database,
  experimentId: string,
  executionOrder: number,
  responseText: string,
  opts?: { usage?: unknown; latencyMs?: number; providerRequestId?: string },
): void {
  db.prepare(
    `UPDATE runs SET status = 'ok', response_text = ?, usage_json = ?, latency_ms = ?, provider_request_id = ?
       WHERE experiment_id = ? AND execution_order = ?`,
  ).run(
    responseText,
    opts?.usage === undefined ? null : JSON.stringify(opts.usage),
    opts?.latencyMs ?? null,
    opts?.providerRequestId ?? null,
    experimentId,
    executionOrder,
  )
}

/** Mark all runs of an experiment `ok`, with response text derived from the row id. */
export function markAllOk(db: Database.Database, experimentId: string): void {
  const rows = db
    .prepare('SELECT execution_order FROM runs WHERE experiment_id = ?')
    .all(experimentId) as { execution_order: number }[]
  for (const r of rows) {
    markRunOk(db, experimentId, r.execution_order, `response for run ${r.execution_order}`, {
      usage: { completionTokens: 10 + r.execution_order },
      latencyMs: 100 + r.execution_order,
      providerRequestId: `req-${r.execution_order}`,
    })
  }
}
