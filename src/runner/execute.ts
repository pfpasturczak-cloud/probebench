import type Database from 'better-sqlite3'
import type { GenerateRequest, ProviderAdapter } from '../providers/types.js'
import type { PriceTable } from '../core/pricing.js'
import { currentSpendUsd } from './spend.js'

/**
 * The subset of a run row {@link executeRun}/{@link buildRequest} need. This is
 * intentionally narrower than the full `RunRow` so callers can pass a freeze
 * `RunRow`, a re-read DB row, or a hand-built object in tests.
 */
export interface ExecutableRun {
  id: string
  experimentId: string
  model: string
  conditionId: string
  taskId: string
  paramsJson: string
  seed: number | null
}

/**
 * Assemble a provider {@link GenerateRequest} from the persisted rows a run
 * references: its condition (system prompt + prefix/suffix + ordered document
 * CONTENT) and its task (prompt text).
 *
 * `userContent` is `prefix + task.prompt + suffix` with null prefix/suffix
 * treated as empty strings and no separators inserted. Documents are returned
 * as content strings in `condition_documents.position` order.
 */
export function buildRequest(db: Database.Database, run: ExecutableRun): GenerateRequest {
  const condition = db
    .prepare('SELECT system_prompt, prefix, suffix FROM conditions WHERE id = ?')
    .get(run.conditionId) as
    | { system_prompt: string | null; prefix: string | null; suffix: string | null }
    | undefined
  if (condition === undefined) {
    throw new Error(`Condition "${run.conditionId}" not found for run "${run.id}"`)
  }

  // Task id is only unique WITHIN an experiment, so scope by both keys — a bare
  // `WHERE id = ?` would ambiguously match another experiment's task of the same id.
  const task = db
    .prepare('SELECT prompt_text FROM tasks WHERE experiment_id = ? AND id = ?')
    .get(run.experimentId, run.taskId) as { prompt_text: string } | undefined
  if (task === undefined) {
    throw new Error(`Task "${run.taskId}" not found for run "${run.id}"`)
  }

  const docRows = db
    .prepare(
      `SELECT d.content AS content
         FROM condition_documents cd
         JOIN documents d ON d.content_hash = cd.document_hash
        WHERE cd.condition_id = ?
        ORDER BY cd.position`,
    )
    .all(run.conditionId) as { content: string }[]

  return {
    model: run.model,
    systemPrompt: condition.system_prompt,
    documents: docRows.map((r) => r.content),
    userContent: `${condition.prefix ?? ''}${task.prompt_text}${condition.suffix ?? ''}`,
    params: JSON.parse(run.paramsJson),
    seed: run.seed ?? undefined,
  }
}

/** Injectable dependencies + retry/ceiling policy for {@link executeRun}. */
export interface ExecuteOptions {
  /** Price table used to compute current spend against the ceiling. */
  prices: PriceTable
  /** Max dispatch attempts before giving up (default 5). */
  maxAttempts?: number
  /** Base backoff delay in ms; attempt n waits baseDelayMs * 2^(n-1) (default 500). */
  baseDelayMs?: number
  /** Injectable sleep so backoff is instant under test (default real setTimeout). */
  sleep?: (ms: number) => Promise<void>
  /** Injectable clock for updated_at (default Date.now). */
  now?: () => number
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Execute a single run: check the spend ceiling, then dispatch to the adapter
 * with exponential-backoff retries, persisting the outcome.
 *
 * Ordering matters: the ceiling is checked FIRST, before any dispatch. If the
 * experiment's accumulated spend already meets or exceeds `spend_ceiling_usd`,
 * the run is left untouched (still `pending`), the adapter is never called, and
 * `'skipped-ceiling'` is returned — the scheduler uses this to stop.
 *
 * On dispatch success the run row is updated to `ok` with response text, usage,
 * latency, provider request id, and seed_applied. On repeated failure it retries
 * up to `maxAttempts`, sleeping `baseDelayMs * 2^(attempt-1)` between tries via
 * the injected `sleep`; when attempts are exhausted the run is marked `failed`
 * with the stringified error. `attempt_count` is persisted as it climbs.
 */
export async function executeRun(
  db: Database.Database,
  adapter: ProviderAdapter,
  run: ExecutableRun,
  opts: ExecuteOptions,
): Promise<'ok' | 'failed' | 'skipped-ceiling'> {
  const maxAttempts = opts.maxAttempts ?? 5
  const baseDelayMs = opts.baseDelayMs ?? 500
  const sleep = opts.sleep ?? defaultSleep
  const now = opts.now ?? Date.now

  // 1. Spend ceiling check FIRST — never dispatch past the ceiling.
  const ceiling = (
    db
      .prepare('SELECT spend_ceiling_usd FROM experiments WHERE id = ?')
      .get(run.experimentId) as { spend_ceiling_usd: number } | undefined
  )?.spend_ceiling_usd
  if (ceiling !== undefined) {
    const spent = currentSpendUsd(db, run.experimentId, opts.prices)
    if (spent >= ceiling) {
      return 'skipped-ceiling'
    }
  }

  // 2. Mark running, then attempt with retries.
  db.prepare('UPDATE runs SET status = ?, updated_at = ? WHERE id = ?').run(
    'running',
    now(),
    run.id,
  )

  const request = buildRequest(db, run)
  let attempt = 0
  for (;;) {
    attempt++
    try {
      const result = await adapter.generate(request)
      db.prepare(
        `UPDATE runs
            SET status = 'ok',
                response_text = ?,
                reasoning_text = ?,
                usage_json = ?,
                latency_ms = ?,
                provider_request_id = ?,
                seed_applied = ?,
                error = NULL,
                attempt_count = ?,
                updated_at = ?
          WHERE id = ?`,
      ).run(
        result.text,
        result.reasoning,
        JSON.stringify({
          promptTokens: result.usage.promptTokens,
          completionTokens: result.usage.completionTokens,
          cachedTokens: result.usage.cachedTokens,
          reasoningTokens: result.usage.reasoningTokens,
        }),
        result.meta.latencyMs,
        result.meta.providerRequestId,
        result.meta.seedApplied ? 1 : 0,
        attempt,
        now(),
        run.id,
      )
      return 'ok'
    } catch (err) {
      // Persist the climbing attempt count on every failure.
      db.prepare('UPDATE runs SET attempt_count = ?, updated_at = ? WHERE id = ?').run(
        attempt,
        now(),
        run.id,
      )
      if (attempt < maxAttempts) {
        await sleep(baseDelayMs * 2 ** (attempt - 1))
        continue
      }
      db.prepare(
        `UPDATE runs SET status = 'failed', error = ?, attempt_count = ?, updated_at = ? WHERE id = ?`,
      ).run(String(err), attempt, now(), run.id)
      return 'failed'
    }
  }
}
