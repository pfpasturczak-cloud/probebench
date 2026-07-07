import type { FastifyInstance } from 'fastify'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseScores, type ScoresDoc } from '../../src/export/scores.js'
import { parseReportConfig, KNOWN_CHART_IDS, type ReportConfig } from '../../src/export/reportConfig.js'
import { renderReportHtml, readReportRuntime } from '../reportTemplate.js'

/** A safe export name is a bare directory, never a path. */
function isUnsafeName(name: string): boolean {
  return name.includes('/') || name.includes('\\') || name.includes('..')
}

/**
 * One parsed line of a `dataset.jsonl`. Only the fields the reader UI needs are
 * typed; the raw rows may carry more. `usage` is optional/nested so a malformed
 * row degrades to nulls rather than throwing.
 */
interface DatasetRow {
  model: string
  conditionLabel: string
  taskId: string
  prompt?: string | null
  regenIndex: number
  status: string
  responseText: string | null
  reasoning: string | null
  usage?: {
    completionTokens?: number | null
    reasoningTokens?: number | null
  } | null
}

/** A single regeneration, flattened for the reader (usage pulled out). */
interface Regen {
  regenIndex: number
  status: string
  responseText: string | null
  reasoning: string | null
  reasoningTokens: number | null
  completionTokens: number | null
  latencyMs: number | null
}

/**
 * Read + parse every non-empty line of a `.jsonl` file into objects. Blank
 * lines (e.g. a trailing newline) are skipped. A line that fails to parse is
 * skipped rather than aborting the whole read.
 */
function readJsonl(path: string): Record<string, unknown>[] {
  const text = readFileSync(path, 'utf8')
  const rows: Record<string, unknown>[] = []
  for (const line of text.split('\n')) {
    const trimmed = line.trim()
    if (trimmed === '') continue
    try {
      rows.push(JSON.parse(trimmed) as Record<string, unknown>)
    } catch {
      // Skip an unparseable line.
    }
  }
  return rows
}

/** The grouped export payload plus any judge scores. */
interface GroupedExport {
  name: string
  tasks: {
    taskId: string
    taskPrompt: string | null
    conditions: { conditionLabel: string; models: { model: string; regens: Regen[] }[] }[]
  }[]
  models: string[]
  conditions: string[]
  taskIds: string[]
  scores: ScoresDoc | null
  scoresError?: string
}

/**
 * Read + group one export bundle from disk, joining any `scores.json`.
 *
 * Returns null when the export has no `dataset.jsonl` (a 404 for the caller).
 * The grouping preserves first-seen order at every level so the UI (and the
 * findings export) render a stable layout. A present-but-invalid `scores.json`
 * degrades to `scores: null` + `scoresError` rather than failing the read.
 * Shared by `GET /exports/:name` and the `report.html` endpoint.
 */
function readGroupedExport(baseDir: string, name: string): GroupedExport | null {
  const datasetPath = join(baseDir, name, 'dataset.jsonl')
  if (!existsSync(datasetPath)) return null

  const rows = readJsonl(datasetPath) as unknown as DatasetRow[]

  interface ModelGroup {
    model: string
    regens: Regen[]
  }
  interface ConditionGroup {
    conditionLabel: string
    models: ModelGroup[]
    _modelIndex: Map<string, ModelGroup>
  }
  interface TaskGroup {
    taskId: string
    taskPrompt: string | null
    conditions: ConditionGroup[]
    _conditionIndex: Map<string, ConditionGroup>
  }

  const tasks: TaskGroup[] = []
  const taskIndex = new Map<string, TaskGroup>()
  const modelSet = new Set<string>()
  const conditionSet = new Set<string>()
  const taskIds: string[] = []

  for (const r of rows) {
    modelSet.add(r.model)
    conditionSet.add(r.conditionLabel)

    let task = taskIndex.get(r.taskId)
    if (task === undefined) {
      task = { taskId: r.taskId, taskPrompt: r.prompt ?? null, conditions: [], _conditionIndex: new Map() }
      taskIndex.set(r.taskId, task)
      tasks.push(task)
      taskIds.push(r.taskId)
    }

    let condition = task._conditionIndex.get(r.conditionLabel)
    if (condition === undefined) {
      condition = { conditionLabel: r.conditionLabel, models: [], _modelIndex: new Map() }
      task._conditionIndex.set(r.conditionLabel, condition)
      task.conditions.push(condition)
    }

    let model = condition._modelIndex.get(r.model)
    if (model === undefined) {
      model = { model: r.model, regens: [] }
      condition._modelIndex.set(r.model, model)
      condition.models.push(model)
    }

    const usage = r.usage ?? undefined
    model.regens.push({
      regenIndex: r.regenIndex,
      status: r.status,
      responseText: r.responseText ?? null,
      reasoning: r.reasoning ?? null,
      reasoningTokens: usage?.reasoningTokens ?? null,
      completionTokens: usage?.completionTokens ?? null,
      latencyMs: (r as unknown as { latencyMs?: number }).latencyMs ?? null,
    })
  }

  const cleanTasks = tasks.map((t) => ({
    taskId: t.taskId,
    taskPrompt: t.taskPrompt,
    conditions: t.conditions.map((c) => ({
      conditionLabel: c.conditionLabel,
      models: c.models.map((m) => ({ model: m.model, regens: m.regens })),
    })),
  }))

  let scores: ScoresDoc | null = null
  let scoresError: string | undefined
  const scoresPath = join(baseDir, name, 'scores.json')
  if (existsSync(scoresPath)) {
    try {
      scores = parseScores(readFileSync(scoresPath, 'utf8'))
    } catch (err) {
      scoresError = err instanceof Error ? err.message : String(err)
    }
  }

  return {
    name,
    tasks: cleanTasks,
    models: [...modelSet].sort(),
    conditions: [...conditionSet].sort(),
    taskIds,
    scores,
    ...(scoresError !== undefined ? { scoresError } : {}),
  }
}

/**
 * Register the past-export reader routes. These read finished export bundles
 * from `app.probebench.outBaseDir` (the same base `POST /export/:id` writes to)
 * — they never touch the DB, so they surface results from prior runs/processes.
 * Distinct from `results.ts`, which serves LIVE runs from the DB.
 */
export function registerExports(app: FastifyInstance): void {
  // GET /exports — list export dirs (those containing a dataset.jsonl).
  app.get('/exports', async (_request, reply) => {
    const base = app.probebench.outBaseDir
    if (!existsSync(base)) {
      return reply.code(200).send({ exports: [] })
    }

    const exports = readdirSync(base, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => {
        const dir = join(base, entry.name)
        const datasetPath = join(dir, 'dataset.jsonl')
        if (!existsSync(datasetPath)) return null

        const runCount = readJsonl(datasetPath).length

        let generatedAt: number | null = null
        const manifestPath = join(dir, 'manifest.json')
        if (existsSync(manifestPath)) {
          try {
            const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
            if (typeof manifest?.generatedAt === 'number') generatedAt = manifest.generatedAt
          } catch {
            // Unreadable manifest: leave generatedAt null.
          }
        }

        return { name: entry.name, runCount, generatedAt }
      })
      .filter((x): x is { name: string; runCount: number; generatedAt: number | null } => x !== null)
      .sort((a, b) => a.name.localeCompare(b.name))

    return reply.code(200).send({ exports })
  })

  // GET /exports/:name — read one export, grouped for the reader UI.
  app.get<{ Params: { name: string } }>('/exports/:name', async (request, reply) => {
    const { name } = request.params
    if (isUnsafeName(name)) return reply.code(400).send({ error: 'invalid name' })

    const grouped = readGroupedExport(app.probebench.outBaseDir, name)
    if (grouped === null) return reply.code(404).send({ error: 'not found' })

    return reply.code(200).send(grouped)
  })

  // GET /exports/:name/report — read the saved report composition. A missing
  // file is 404: the client reads that as "no composition yet → default to
  // every available chart".
  app.get<{ Params: { name: string } }>('/exports/:name/report', async (request, reply) => {
    const { name } = request.params
    if (isUnsafeName(name)) return reply.code(400).send({ error: 'invalid name' })

    const reportPath = join(app.probebench.outBaseDir, name, 'report.json')
    if (!existsSync(reportPath)) return reply.code(404).send({ error: 'not found' })

    try {
      const config = parseReportConfig(readFileSync(reportPath, 'utf8'))
      return reply.code(200).send(config)
    } catch (err) {
      // A corrupt report.json shouldn't 500; treat it as "no valid composition".
      return reply.code(404).send({ error: err instanceof Error ? err.message : 'invalid report.json' })
    }
  })

  // POST /exports/:name/report — persist a report composition. The body is
  // validated (unknown chart ids or skins are rejected 400) before it is written
  // to out/<name>/report.json, so bad compositions never reach disk.
  app.post<{ Params: { name: string }; Body: unknown }>('/exports/:name/report', async (request, reply) => {
    const { name } = request.params
    if (isUnsafeName(name)) return reply.code(400).send({ error: 'invalid name' })

    const dir = join(app.probebench.outBaseDir, name)
    if (!existsSync(dir)) return reply.code(404).send({ error: 'export not found' })

    let config
    try {
      config = parseReportConfig(request.body)
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : 'invalid composition' })
    }

    writeFileSync(join(dir, 'report.json'), JSON.stringify(config, null, 2))
    return reply.code(200).send(config)
  })

  // GET /exports/:name/report.html — the single self-contained findings export.
  // Inlines the runtime + the export data + the saved composition into one HTML
  // file. When no report.json exists, defaults to every chart id; the runtime
  // silently drops any whose requirements the data doesn't meet.
  app.get<{ Params: { name: string } }>('/exports/:name/report.html', async (request, reply) => {
    const { name } = request.params
    if (isUnsafeName(name)) return reply.code(400).send({ error: 'invalid name' })

    const grouped = readGroupedExport(app.probebench.outBaseDir, name)
    if (grouped === null) return reply.code(404).send({ error: 'not found' })

    // Composition: the saved report.json, or a default of all known charts.
    let composition: ReportConfig = { version: 1, charts: [...KNOWN_CHART_IDS], skin: 'light' }
    const reportPath = join(app.probebench.outBaseDir, name, 'report.json')
    if (existsSync(reportPath)) {
      try {
        composition = parseReportConfig(readFileSync(reportPath, 'utf8'))
      } catch {
        // Corrupt composition → fall back to the all-charts default.
      }
    }

    const { scores, ...exportPayload } = grouped
    const html = renderReportHtml(
      { name, exportPayload, scores, composition: { charts: composition.charts, skin: composition.skin } },
      readReportRuntime(),
    )
    return reply.code(200).header('content-type', 'text/html; charset=utf-8').send(html)
  })
}
