import type { FastifyInstance } from 'fastify'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { ExperimentConfigSchema } from '../../src/core/schema.js'

/** Request body for POST /templates. */
interface SaveBody {
  config: unknown
  overwrite?: boolean
}

/**
 * Derive a filesystem-safe slug from a probe name: lowercase, collapse every run
 * of non-alphanumeric characters into a single hyphen, and trim leading/trailing
 * hyphens. "Refusal Drift v2" → "refusal-drift-v2". A name that is only symbols
 * yields "" — the caller rejects that rather than write a `.json` file.
 */
function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/**
 * Register the authored-probe template routes. These persist probe configs as
 * pretty JSON under `app.probebench.templatesDir` (injected so tests write to a
 * temp dir, never the real `templates/`). This is the "author probes in the UI"
 * store: the server writes the probe's JSON and lists what has been saved.
 */
export function registerTemplates(app: FastifyInstance): void {
  // POST /templates — validate + persist an authored probe config.
  app.post('/templates', async (request, reply) => {
    const { config: rawConfig, overwrite } = (request.body ?? {}) as SaveBody

    const parsed = ExperimentConfigSchema.safeParse(rawConfig)
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid config', issues: parsed.error.issues })
    }

    const slug = slugify(parsed.data.name)
    if (slug === '') {
      return reply.code(400).send({ error: 'template name produces an empty filename' })
    }

    const dir = app.probebench.templatesDir
    const path = join(dir, slug + '.json')

    if (existsSync(path) && overwrite !== true) {
      return reply.code(409).send({ error: 'a template with this name already exists', slug })
    }

    mkdirSync(dirname(path), { recursive: true })
    // Write the RAW config the client sent so the round-trip is lossless (the
    // parsed value drops unknown keys like `judgingQuestion`).
    writeFileSync(path, JSON.stringify(rawConfig, null, 2) + '\n')
    return reply.code(200).send({ slug, path })
  })

  // GET /templates — list saved probes (top-level *.json only; ignores
  // subdirs like documents/). A missing dir is not an error — nothing saved yet.
  app.get('/templates', async (_request, reply) => {
    const dir = app.probebench.templatesDir
    if (!existsSync(dir)) {
      return reply.code(200).send({ templates: [] })
    }

    const templates = readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
      .map((entry) => {
        const slug = entry.name.slice(0, -'.json'.length)
        const path = join(dir, entry.name)
        let name = slug
        try {
          const config = JSON.parse(readFileSync(path, 'utf8'))
          if (typeof config?.name === 'string') name = config.name
        } catch {
          // Unreadable/invalid JSON: still list it, falling back to the slug.
        }
        return { slug, name, path }
      })
      .sort((a, b) => a.slug.localeCompare(b.slug))

    return reply.code(200).send({ templates })
  })

  // GET /templates/:slug — read one raw config (for the UI to clone).
  app.get<{ Params: { slug: string } }>('/templates/:slug', async (request, reply) => {
    const { slug } = request.params
    // Path-traversal guard: a slug is a bare filename, never a path.
    if (slug.includes('/') || slug.includes('\\') || slug.includes('..')) {
      return reply.code(400).send({ error: 'invalid slug' })
    }

    const path = join(app.probebench.templatesDir, slug + '.json')
    if (!existsSync(path)) {
      return reply.code(404).send({ error: 'not found' })
    }

    const config = JSON.parse(readFileSync(path, 'utf8'))
    return reply.code(200).send(config)
  })
}
