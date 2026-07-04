import type { FastifyInstance } from 'fastify'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join, relative } from 'node:path'
import { exportAll } from '../../src/export/index.js'
import { getExperiment } from '../../src/store/experiments.js'

/** Params for the id-keyed export route. */
interface IdParams {
  id: string
}

/**
 * Adapter/tooling version stamped into the export manifest. Read from the
 * package version so a bundle records which build produced it; falls back to a
 * placeholder if package.json is unreadable. Mirrors the CLI's constant.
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

/** Fallback judging question when the experiment config supplies none. */
const DEFAULT_JUDGING_QUESTION = 'Which response is better?'

/**
 * Derive a filesystem-safe slug from a name: lowercase, collapse runs of
 * non-alphanumeric characters into a single hyphen, trim edge hyphens. Same
 * rules as the templates route so a probe's export dir matches its template.
 */
function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/** Read a string field from a parsed config object, if present. */
function configString(config: Record<string, unknown> | undefined, field: string): string | undefined {
  const value = config?.[field]
  return typeof value === 'string' ? value : undefined
}

/**
 * Recursively list files under `dir`, returning POSIX-style paths relative to
 * it (e.g. `blinded_pack/batch_01.json`). Used to report exactly what the
 * export wrote back to the caller.
 */
function listFilesRelative(dir: string): string[] {
  const out: string[] = []
  const walk = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = join(current, entry.name)
      if (entry.isDirectory()) {
        walk(full)
      } else if (entry.isFile()) {
        out.push(relative(dir, full).split('\\').join('/'))
      }
    }
  }
  walk(dir)
  return out.sort()
}

/**
 * Register POST /export/:id — write a completed experiment's artifact bundle
 * (dataset, blinded pack + key, manifest, stats, rubric) into a per-experiment
 * slug subdir of `app.probebench.outBaseDir`.
 *
 * This is a thin wrapper over the engine's {@link exportAll}: it reads the
 * judging question / leakage label off the stored config (mirroring the CLI's
 * cmdExport) and stamps `generatedAt` from the clock at this app boundary — the
 * export logic itself calls no clock.
 */
export function registerExport(app: FastifyInstance): void {
  app.post<{ Params: IdParams }>('/export/:id', async (request, reply) => {
    const { id } = request.params
    const db = app.probebench.db

    const row = getExperiment(db, id)
    if (row === undefined) {
      return reply.code(404).send({ error: 'experiment not found' })
    }

    // Parse the stored config once for the slug + judging fields. A bad/absent
    // config is tolerated: we fall back to the id for the slug and to the
    // default judging question.
    let config: Record<string, unknown> | undefined
    const configJson = row.config_json
    if (typeof configJson === 'string') {
      try {
        config = JSON.parse(configJson) as Record<string, unknown>
      } catch {
        config = undefined
      }
    }

    const name = configString(config, 'name')
    const slug = (name && slugify(name)) || id
    const outDir = join(app.probebench.outBaseDir, slug)

    const judgingQuestion = configString(config, 'judgingQuestion') ?? DEFAULT_JUDGING_QUESTION
    const leakageSourceLabel = configString(config, 'leakageSourceLabel')

    exportAll(db, id, outDir, {
      adapterVersion: ADAPTER_VERSION,
      generatedAt: Date.now(),
      judgingQuestion,
      leakageSourceLabel,
    })

    return reply.code(200).send({ outDir, files: listFilesRelative(outDir) })
  })
}
