import 'dotenv/config'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { isAbsolute, join } from 'node:path'
import { Command } from 'commander'
import type Database from 'better-sqlite3'
import { openDb, DEFAULT_DB_PATH, ensureDbParentDir } from '../store/db.js'
import { freeze } from '../core/freeze.js'
import { putDocument, getDocument } from '../store/documents.js'
import { estimateCost, type CostEstimate } from '../core/estimate.js'
import { DEFAULT_PRICE_TABLE } from '../core/pricing.js'
import { ExperimentConfigSchema } from '../core/schema.js'
import { runExperiment } from '../runner/scheduler.js'
import { currentSpendUsd } from '../runner/spend.js'
import { countRunsByStatus } from '../store/runs.js'
import { getExperiment } from '../store/experiments.js'
import { OpenRouterAdapter } from '../providers/openrouter.js'
import type { ProviderAdapter } from '../providers/types.js'
import { exportAll } from '../export/index.js'

/**
 * Version string stamped into export manifests. Read from package.json so the
 * exported artifacts pin the exact tool version that produced them.
 */
const ADAPTER_VERSION: string = (() => {
  try {
    const pkgPath = fileURLToPath(new URL('../../package.json', import.meta.url))
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { version?: string }
    return pkg.version ?? '0.0.0'
  } catch {
    return '0.0.0'
  }
})()

/** Fallback judging question when a template/experiment does not supply one. */
const DEFAULT_JUDGING_QUESTION = 'Which response is better?'

/** Sink every handler prints through; injectable so tests capture output. */
export interface BaseDeps {
  log: (msg: string) => void
}

/** Read + JSON.parse a template file. Returns the raw object (CLI-only fields intact). */
function readTemplate(templatePath: string): Record<string, unknown> {
  return JSON.parse(readFileSync(templatePath, 'utf8')) as Record<string, unknown>
}

/**
 * A pilot preset carried on a template's extra (non-schema) top-level fields.
 * `models` narrows the model set to the listed ids; `regens` overrides regens.
 */
interface PilotPreset {
  models?: string[]
  regens?: number
}

/**
 * Apply a template's `pilot` preset over the raw config: keep only the listed
 * pilot models (falling back to the original set if none match) and override
 * `regens`. Returns a new config object; the input is not mutated.
 */
function applyPilot(raw: Record<string, unknown>): Record<string, unknown> {
  const pilot = (raw.pilot ?? {}) as PilotPreset
  const next: Record<string, unknown> = { ...raw }

  if (Array.isArray(pilot.models) && pilot.models.length > 0) {
    const keep = new Set(pilot.models)
    const models = (raw.models as { id: string }[] | undefined) ?? []
    const filtered = models.filter((m) => keep.has(m.id))
    next.models = filtered.length > 0 ? filtered : models
  }
  if (typeof pilot.regens === 'number') {
    next.regens = pilot.regens
  }
  return next
}

// --- attachment resolution ---

/** Prefix marking a document placeholder in a template: `@attach:<key>`. */
const ATTACH_PREFIX = '@attach:'

/**
 * Resolve a template's `@attach:<key>` document placeholders into real
 * content-hash references that {@link freeze} can persist.
 *
 * For each `[key, relPath]` in the raw config's `documentFiles` map, the file at
 * `relPath` (joined against `opts.baseDir`, default `process.cwd()`) is read and
 * stored via {@link putDocument} into `db` — the SAME db `freeze` later reads, so
 * the content is present when the length-match validator and FK inserts run. The
 * returned sha256 hash then replaces every string exactly equal to
 * `@attach:<key>` anywhere in the config (condition documents, metric args, …).
 *
 * The input `rawConfig` is not mutated (it is deep-cloned first). The CLI-only
 * `documentFiles` field is dropped from the returned config. A surviving
 * `@attach:<key>` whose key has no `documentFiles` entry throws.
 */
export function resolveAttachments(
  db: Database.Database,
  rawConfig: Record<string, unknown>,
  opts?: { baseDir?: string },
): Record<string, unknown> {
  const config = structuredClone(rawConfig)
  const baseDir = opts?.baseDir ?? process.cwd()

  const documentFiles = (config.documentFiles ?? {}) as Record<string, string>
  const hashByKey = new Map<string, string>()
  for (const [key, relPath] of Object.entries(documentFiles)) {
    const absPath = isAbsolute(relPath) ? relPath : join(baseDir, relPath)
    const content = readFileSync(absPath, 'utf8')
    hashByKey.set(key, putDocument(db, content))
  }

  // Recursively replace every string equal to `@attach:<known-key>` with its
  // hash. An `@attach:` string for an unknown key is a template error.
  const replace = (value: unknown): unknown => {
    if (typeof value === 'string') {
      if (value.startsWith(ATTACH_PREFIX)) {
        const key = value.slice(ATTACH_PREFIX.length)
        const hash = hashByKey.get(key)
        if (hash === undefined) {
          throw new Error(
            `template references @attach:${key} but "${key}" is not in documentFiles`,
          )
        }
        return hash
      }
      return value
    }
    if (Array.isArray(value)) return value.map(replace)
    if (value !== null && typeof value === 'object') {
      const out: Record<string, unknown> = {}
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        out[k] = replace(v)
      }
      return out
    }
    return value
  }

  const resolved = replace(config) as Record<string, unknown>
  // documentFiles is a CLI-only field; freeze/schema don't need it.
  delete resolved.documentFiles
  return resolved
}

/** Collect the distinct document content-hashes referenced by a config's conditions. */
function collectDocumentHashes(config: Record<string, unknown>): Set<string> {
  const hashes = new Set<string>()
  const conditions = (config.conditions as { documents?: unknown }[] | undefined) ?? []
  for (const cond of conditions) {
    for (const d of (cond.documents as string[] | undefined) ?? []) hashes.add(d)
  }
  return hashes
}

// --- estimate ---

export interface EstimateOptions {
  templatePath: string
  baseDir?: string
}

/**
 * Estimate the dollar cost of a template before freezing.
 *
 * Document token counts come from the ACTUAL attached documents: if the template
 * declares `documentFiles`, we resolve its `@attach:` refs into a throwaway
 * in-memory db (exactly as freeze does) and read the real `token_count` of each
 * stored document, so the estimate prices the large context docs at their true
 * size. This is the whole point of the guardrail — an estimate that omitted the
 * ~50k-token book would badly under-report cost. A template may instead supply a
 * literal `docTokens` (hash→count) map, used as a fallback for any ref not
 * resolved from a file; unresolved refs count as 0.
 */
export async function cmdEstimate(
  opts: EstimateOptions,
  deps: BaseDeps,
): Promise<CostEstimate> {
  const raw = readTemplate(opts.templatePath)

  // Resolve documents through the real store so token counts are the true sizes.
  const docTokens: Record<string, number> = {
    ...((raw.docTokens as Record<string, number> | undefined) ?? {}),
  }
  let configForEstimate: unknown = raw
  if (raw.documentFiles !== undefined) {
    const tmp = openDb(':memory:')
    try {
      const resolved = resolveAttachments(tmp, raw, { baseDir: opts.baseDir })
      // Map each resolved doc hash → its real stored token count.
      for (const hash of collectDocumentHashes(resolved)) {
        docTokens[hash] = getDocument(tmp, hash)?.tokenCount ?? 0
      }
      configForEstimate = resolved
    } finally {
      tmp.close()
    }
  }

  const config = ExperimentConfigSchema.parse(configForEstimate)
  const estimate = estimateCost(config, docTokens, DEFAULT_PRICE_TABLE)
  deps.log(`worst-case: $${estimate.worstCaseUsd.toFixed(4)}`)
  deps.log(`cached:     $${estimate.cachedUsd.toFixed(4)}`)
  return estimate
}

// --- freeze ---

export interface FreezeOptions {
  templatePath: string
  db: string
  id?: string
  pilot?: boolean
  /** Base directory for resolving `documentFiles` relative paths (default cwd). */
  baseDir?: string
}

/**
 * Freeze a template into a persisted, immutable experiment. With `pilot`, the
 * template's `pilot` preset is applied first (fewer models / regens). A blocking
 * validator (surfaced by {@link freeze}) rejects — nothing is written.
 */
export async function cmdFreeze(
  opts: FreezeOptions,
  deps: BaseDeps,
): Promise<{ experimentId: string; configHash: string; runCount: number }> {
  const raw = readTemplate(opts.templatePath)
  const config = opts.pilot ? applyPilot(raw) : raw

  ensureDbParentDir(opts.db)
  const db = openDb(opts.db)
  try {
    // Resolve @attach: document placeholders into real content-hash references
    // on THIS db (the one freeze reads), before freezing. CLI-only when the
    // template carries a documentFiles map.
    const resolved =
      config.documentFiles !== undefined
        ? resolveAttachments(db, config, { baseDir: opts.baseDir })
        : config

    const result = freeze(db, resolved, DEFAULT_PRICE_TABLE, { experimentId: opts.id })
    if (opts.pilot) deps.log('pilot freeze')
    deps.log(`experimentId: ${result.experimentId}`)
    deps.log(`configHash:   ${result.configHash}`)
    deps.log(`runCount:     ${result.runCount}`)
    return result
  } finally {
    db.close()
  }
}

// --- run ---

export interface RunOptions {
  experimentId: string
  db: string
  concurrency?: number
}

/** Builds one {@link ProviderAdapter} per model id. */
export type AdapterFactory = (model: string) => ProviderAdapter

export interface RunDeps extends BaseDeps {
  /** Injectable so tests use a MockAdapter and never touch the network. */
  adapterFactory?: AdapterFactory
}

/** Default factory: a real OpenRouter adapter keyed off OPENROUTER_API_KEY. */
function defaultAdapterFactory(model: string): ProviderAdapter {
  const apiKey = process.env.OPENROUTER_API_KEY
  if (!apiKey) {
    throw new Error('OPENROUTER_API_KEY is not set (required to run against OpenRouter)')
  }
  return new OpenRouterAdapter({ apiKey, model })
}

/**
 * Run (or resume) a frozen experiment. One adapter is built per DISTINCT model
 * across its pending/failed runs via `deps.adapterFactory`; the scheduler owns
 * cache-aware ordering, concurrency, and the spend-ceiling halt.
 */
export async function cmdRun(
  opts: RunOptions,
  deps: RunDeps,
): Promise<{ ok: number; failed: number; skippedCeiling: number }> {
  const factory = deps.adapterFactory ?? defaultAdapterFactory
  ensureDbParentDir(opts.db)
  const db = openDb(opts.db)
  try {
    // Distinct models with outstanding (pending/failed) work.
    const rows = db
      .prepare(
        `SELECT DISTINCT model FROM runs
          WHERE experiment_id = ? AND status IN ('pending', 'failed')`,
      )
      .all(opts.experimentId) as { model: string }[]

    const adapters = new Map<string, ProviderAdapter>()
    for (const { model } of rows) adapters.set(model, factory(model))

    const result = await runExperiment(db, opts.experimentId, {
      adapters,
      concurrency: opts.concurrency,
    })

    const spend = currentSpendUsd(db, opts.experimentId, DEFAULT_PRICE_TABLE)
    deps.log(
      `ok: ${result.ok}  failed: ${result.failed}  skippedCeiling: ${result.skippedCeiling}`,
    )
    deps.log(`spend: $${spend.toFixed(4)}`)
    return result
  } finally {
    db.close()
  }
}

// --- export ---

export interface ExportOptions {
  experimentId: string
  outDir: string
  db: string
}

export interface ExportDeps extends BaseDeps {
  /** Injectable clock (epoch millis) for the export manifest; defaults to Date.now. */
  now?: () => number
}

/** Read a string field from the stored experiment config, if present. */
function storedConfigString(
  db: ReturnType<typeof openDb>,
  experimentId: string,
  field: string,
): string | undefined {
  const row = getExperiment(db, experimentId)
  const configJson = row?.config_json
  if (typeof configJson !== 'string') return undefined
  try {
    const parsed = JSON.parse(configJson) as Record<string, unknown>
    const value = parsed[field]
    return typeof value === 'string' ? value : undefined
  } catch {
    return undefined
  }
}

/**
 * Export a completed experiment's artifacts (dataset, blinded pack + key,
 * manifest, stats, rubric) into `outDir`. `generatedAt` is stamped at this CLI
 * boundary (injectable for deterministic tests).
 */
export async function cmdExport(
  opts: ExportOptions,
  deps: ExportDeps,
): Promise<{ outDir: string }> {
  const now = deps.now ?? Date.now
  const db = openDb(opts.db)
  try {
    const judgingQuestion =
      storedConfigString(db, opts.experimentId, 'judgingQuestion') ?? DEFAULT_JUDGING_QUESTION
    const leakageSourceLabel = storedConfigString(db, opts.experimentId, 'leakageSourceLabel')

    exportAll(db, opts.experimentId, opts.outDir, {
      adapterVersion: ADAPTER_VERSION,
      generatedAt: now(),
      judgingQuestion,
      leakageSourceLabel,
    })

    deps.log(`exported to ${opts.outDir}`)
    return { outDir: opts.outDir }
  } finally {
    db.close()
  }
}

// --- status ---

export interface StatusOptions {
  experimentId: string
  db: string
}

/** Print run counts by status and current dollar spend for an experiment. */
export async function cmdStatus(
  opts: StatusOptions,
  deps: BaseDeps,
): Promise<{ counts: Record<string, number>; spendUsd: number }> {
  const db = openDb(opts.db)
  try {
    const counts = countRunsByStatus(db, opts.experimentId)
    const spendUsd = currentSpendUsd(db, opts.experimentId, DEFAULT_PRICE_TABLE)
    deps.log(`status: ${JSON.stringify(counts)}`)
    deps.log(`spend:  $${spendUsd.toFixed(4)}`)
    return { counts, spendUsd }
  } finally {
    db.close()
  }
}

// --- commander wiring ---

// The CLI default MUST match the server default so a `freeze`/`run` here and the
// UI server read the SAME db. Both reference the one canonical constant.
const DEFAULT_DB = DEFAULT_DB_PATH

/** Build the commander program. Handlers stay thin; this only parses + wires. */
export function buildProgram(): Command {
  const program = new Command()
  program.name('probebench').description('Probe-agnostic LLM experiment engine')

  const stdout: BaseDeps = { log: (m) => console.log(m) }

  program
    .command('estimate')
    .argument('<templatePath>', 'path to the experiment template JSON')
    .option('--base-dir <path>', 'base dir for resolving documentFiles paths')
    .action(async (templatePath: string, options: { baseDir?: string }) => {
      await cmdEstimate({ templatePath, baseDir: options.baseDir }, stdout)
    })

  program
    .command('freeze')
    .argument('<templatePath>', 'path to the experiment template JSON')
    .option('--db <path>', 'sqlite database path', DEFAULT_DB)
    .option('--id <experimentId>', 'explicit experiment id')
    .option('--pilot', 'freeze the template\'s pilot preset (fewer models/regens)')
    .option('--base-dir <path>', 'base dir for resolving documentFiles paths')
    .action(
      async (
        templatePath: string,
        options: { db: string; id?: string; pilot?: boolean; baseDir?: string },
      ) => {
        await cmdFreeze(
          {
            templatePath,
            db: options.db,
            id: options.id,
            pilot: options.pilot,
            baseDir: options.baseDir,
          },
          stdout,
        )
      },
    )

  program
    .command('run')
    .argument('<experimentId>', 'frozen experiment id')
    .option('--db <path>', 'sqlite database path', DEFAULT_DB)
    .option('--concurrency <n>', 'max concurrent requests', (v) => Number(v))
    .action(
      async (
        experimentId: string,
        options: { db: string; concurrency?: number },
      ) => {
        await cmdRun(
          { experimentId, db: options.db, concurrency: options.concurrency },
          { log: stdout.log },
        )
      },
    )

  program
    .command('export')
    .argument('<experimentId>', 'frozen experiment id')
    .argument('<outDir>', 'directory to write artifacts into')
    .option('--db <path>', 'sqlite database path', DEFAULT_DB)
    .action(
      async (experimentId: string, outDir: string, options: { db: string }) => {
        await cmdExport({ experimentId, outDir, db: options.db }, stdout)
      },
    )

  program
    .command('status')
    .argument('<experimentId>', 'frozen experiment id')
    .option('--db <path>', 'sqlite database path', DEFAULT_DB)
    .action(async (experimentId: string, options: { db: string }) => {
      await cmdStatus({ experimentId, db: options.db }, stdout)
    })

  return program
}

// Only parse argv when executed as the entry point, so importing this module in
// tests does not trigger commander parsing / process.exit.
const isMain =
  process.argv[1] !== undefined &&
  import.meta.url === new URL(`file://${process.argv[1]}`).href
if (isMain) {
  buildProgram().parseAsync(process.argv)
}
