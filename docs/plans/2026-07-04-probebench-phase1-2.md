# ProbeBench Phase 1+2 Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Build the probe-agnostic experiment engine (generic matrix runner over OpenRouter with SQLite persistence, resumability, and cost control) plus the science layer (metrics, validators, freeze, blinded exports), ending with the Remarkable Half template runnable for real.

**Architecture:** A pure TypeScript library (`core`/`providers`/`runner`/`store`/`metrics`/`validators`/`export`) behind a thin `commander` CLI. Experiments are JSON config validated by zod, frozen to a SHA-256 hash, expanded into a randomized run matrix, and dispatched cache-aware to OpenRouter with a hard spend ceiling. The entire pipeline is testable offline via a deterministic MockAdapter — real API spend only on explicit run.

**Tech Stack:** TypeScript (ESM, NodeNext), `better-sqlite3`, `zod`, `commander`, `vitest`, `tsx`. Node ≥ 20.

**Reference:** [`2026-07-04-probebench-design.md`](2026-07-04-probebench-design.md)

---

## Conventions for the executor

- **TDD throughout** — use superpowers:test-driven-development. Red → green → commit per task.
- **Vitest** is the runner. Test files live beside source as `*.test.ts` or under `tests/`.
- **No real API calls in tests.** Use `MockAdapter`. Never put a real key in a test.
- Commit after each task's tests pass. Commit messages: `feat:` / `test:` / `chore:`.
- All money is USD; all token prices stored as **dollars per token** (OpenRouter's native unit) to avoid rounding drift.
- **Do not** commit `data/` or `.env`.

---

## Task 0: Project scaffold

**Files:**
- Create: `package.json`, `tsconfig.json`, `vitest.config.ts`, `src/index.ts`, `.env.example`

**Step 1: Init package**

```bash
npm init -y
npm i better-sqlite3 zod commander dotenv
npm i -D typescript tsx vitest @types/node @types/better-sqlite3
```

**Step 2: Write `tsconfig.json`**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "outDir": "dist",
    "rootDir": "src",
    "resolveJsonModule": true,
    "declaration": true
  },
  "include": ["src"]
}
```

**Step 3: Set `package.json` fields**

Add `"type": "module"`, and scripts:
```json
"scripts": {
  "build": "tsc",
  "test": "vitest run",
  "test:watch": "vitest",
  "cli": "tsx src/cli/index.ts"
}
```

**Step 4: Write `vitest.config.ts`**

```ts
import { defineConfig } from 'vitest/config'
export default defineConfig({ test: { environment: 'node', include: ['src/**/*.test.ts', 'tests/**/*.test.ts'] } })
```

**Step 5: Write `.env.example`**

```
OPENROUTER_API_KEY=sk-or-...
```

**Step 6: Verify toolchain**

Run: `npm run build && npm test`
Expected: build succeeds; vitest reports "no test files" (exit 0 acceptable) — add a trivial `src/index.test.ts` asserting `true` to get a green run, then remove it.

**Step 7: Commit**

```bash
git add -A && git commit -m "chore: project scaffold (ts + vitest + deps)"
```

---

## Task 1: Core domain types & zod config schema

**Files:**
- Create: `src/core/types.ts`, `src/core/schema.ts`
- Test: `src/core/schema.test.ts`

**Step 1: Write failing test** (`schema.test.ts`)

```ts
import { describe, it, expect } from 'vitest'
import { ExperimentConfigSchema } from './schema.js'

const valid = {
  name: 'demo', description: 'x',
  models: [{ id: 'openai/gpt-5.5-20260423' }],
  conditions: [{ label: 'A', documents: [], systemPrompt: null, prefix: null, suffix: null }],
  tasks: [{ id: 't1', category: 'c', prompt: 'hi', position: 0 }],
  regens: 2,
  params: { temperature: 1, maxTokens: 1024 },
  spendCeilingUsd: 25,
  validators: [], metrics: [],
}

describe('ExperimentConfigSchema', () => {
  it('accepts a minimal valid config', () => {
    expect(ExperimentConfigSchema.parse(valid)).toBeTruthy()
  })
  it('rejects zero conditions', () => {
    expect(() => ExperimentConfigSchema.parse({ ...valid, conditions: [] })).toThrow()
  })
  it('rejects regens < 1', () => {
    expect(() => ExperimentConfigSchema.parse({ ...valid, regens: 0 })).toThrow()
  })
})
```

**Step 2: Run — expect FAIL** (`ExperimentConfigSchema` not defined).

**Step 3: Implement** `src/core/schema.ts` with zod: `models` (nonempty array of `{id, seed?}`), `conditions` (nonempty; each `{label, documents: string[] (content hashes or inline refs), systemPrompt, prefix, suffix}`), `tasks` (nonempty; `{id, category, prompt, position}`), `regens` (int ≥ 1), `params` (`{temperature, maxTokens, topP?}`), `spendCeilingUsd` (positive), `validators` (array of `{rule: string, args?: object}`), `metrics` (array of `{module: string, args?: object}`). Export inferred TS types from `src/core/types.ts` via `z.infer`.

**Step 4: Run — expect PASS.**

**Step 5: Commit** `feat: core config schema + domain types`.

---

## Task 2: Canonicalize + hash (freeze fingerprint)

**Files:**
- Create: `src/core/hash.ts`
- Test: `src/core/hash.test.ts`

**Step 1: Failing test** — `canonicalHash(config)` returns a stable 64-char hex; reordering object keys yields the **same** hash; changing any value changes it.

```ts
import { canonicalHash } from './hash.js'
it('is stable under key reordering', () => {
  expect(canonicalHash({ a: 1, b: 2 })).toBe(canonicalHash({ b: 2, a: 1 }))
})
it('changes when a value changes', () => {
  expect(canonicalHash({ a: 1 })).not.toBe(canonicalHash({ a: 2 }))
})
```

**Step 2: Run — FAIL.**

**Step 3: Implement** — recursively sort object keys (arrays keep order), `JSON.stringify`, `crypto.createHash('sha256')`, hex digest.

**Step 4: PASS. Step 5: Commit** `feat: canonical config hashing`.

---

## Task 3: SQLite store — schema & migrations

**Files:**
- Create: `src/store/db.ts`, `src/store/schema.sql`
- Test: `src/store/db.test.ts`

**Step 1: Failing test** — `openDb(':memory:')` creates all tables; querying `sqlite_master` lists `experiments, documents, conditions, condition_documents, tasks, runs`.

**Step 2: FAIL.**

**Step 3: Implement** `schema.sql` per design Section 2 (all columns; `runs` UNIQUE on `(experiment_id, model, condition_id, task_id, regen_index)`; indexes on `runs(experiment_id, status)` and `runs(experiment_id, execution_order)`). `openDb(path)` sets `PRAGMA journal_mode=WAL; foreign_keys=ON`, executes schema idempotently.

**Step 4: PASS. Step 5: Commit** `feat: sqlite schema + openDb`.

---

## Task 4: Document store (content-addressed)

**Files:**
- Create: `src/store/documents.ts`, `src/core/tokens.ts`
- Test: `src/store/documents.test.ts`

**Step 1: Failing tests** — `putDocument(db, content)` returns a content hash, stores once (second put of same content is a no-op returning same hash, row count stays 1), and records `token_count`. `getDocument(db, hash)` round-trips content.

**Step 2: FAIL.**

**Step 3: Implement** — `src/core/tokens.ts` exports `estimateTokens(text)` (chars/4 heuristic for the estimator; document a TODO to swap for a real tokenizer later). `putDocument` hashes content (sha256), inserts `OR IGNORE`, returns hash.

**Step 4: PASS. Step 5: Commit** `feat: content-addressed document store + token estimate`.

---

## Task 5: Provider adapter interface + MockAdapter

**Files:**
- Create: `src/providers/types.ts`, `src/providers/mock.ts`
- Test: `src/providers/mock.test.ts`

**Step 1: Failing test** — `MockAdapter` implements `generate()`, returns deterministic text derived from the prompt, reports `usage` with prompt/completion/cached tokens and a fake `providerRequestId`; `supports` reflects configured capabilities.

**Step 2: FAIL.**

**Step 3: Implement** `types.ts` (`ProviderAdapter`, `GenerateRequest`, `GenerateResult` per design Section 3). `MockAdapter`: deterministic — e.g. `text = "ECHO:" + hash(prompt).slice(0,8)`, usage derived from token estimates, latency a fixed number (no wall-clock in tests). Supports flags configurable via constructor.

**Step 4: PASS. Step 5: Commit** `feat: provider interface + deterministic MockAdapter`.

---

## Task 6: Matrix expansion

**Files:**
- Create: `src/runner/matrix.ts`
- Test: `src/runner/matrix.test.ts`

**Step 1: Failing test** — `expandMatrix(config)` yields exactly `models × conditions × tasks × regens` run specs, each with the correct tuple and a `regen_index` in `[0, regens)`. For 2×2×2×3 → 24 specs, all unique on the tuple.

**Step 2: FAIL. Step 3: Implement** nested iteration producing `RunSpec[]`. **Step 4: PASS. Step 5: Commit** `feat: matrix expansion`.

---

## Task 7: Randomized, seeded run ordering

**Files:**
- Create: `src/runner/order.ts`
- Test: `src/runner/order.test.ts`

**Step 1: Failing test** — `orderRuns(specs, seed)` returns a permutation (same set, different order) that is **deterministic given the seed** (same seed → same order) and interleaves conditions (no single condition fully clustered at the front — assert the first K entries span ≥2 conditions when possible).

**Step 2: FAIL.**

**Step 3: Implement** a seeded PRNG (e.g. mulberry32) + Fisher–Yates. The seed comes from the config hash so ordering is reproducible and recorded. Assign `execution_order = index`.

**Step 4: PASS. Step 5: Commit** `feat: deterministic randomized run ordering`.

---

## Task 8: Freeze — persist experiment + expanded pending runs

**Files:**
- Create: `src/core/freeze.ts`, `src/store/experiments.ts`, `src/store/runs.ts`
- Test: `src/core/freeze.test.ts`

**Step 1: Failing test** — `freeze(db, config, pricingSnapshot)`:
- validates config (zod) — invalid config throws before any write;
- writes experiment (`status='frozen'`, stores `config_hash`, `pricing_snapshot_json`, `spend_ceiling_usd`), conditions, tasks, documents;
- expands + orders the matrix, inserts all `runs` as `pending` with `execution_order`;
- is **transactional** (a failure mid-way leaves no partial experiment);
- returns `{ experimentId, configHash, runCount }`.
Assert `runCount === models×conditions×tasks×regens`.

**Step 2: FAIL. Step 3: Implement** using a `db.transaction(...)`. **Step 4: PASS. Step 5: Commit** `feat: freeze pipeline (config → persisted pending matrix)`.

---

## Task 9: Cost estimator + pricing snapshot

**Files:**
- Create: `src/core/pricing.ts`, `src/core/estimate.ts`
- Test: `src/core/estimate.test.ts`

**Step 1: Failing test** — `estimateCost(config, docsTokenMap, priceTable)` returns `{ worstCaseUsd, cachedUsd }` where:
- worst case bills every condition document on every run at full input price;
- cached case bills each condition's documents once per (model, condition) group at input price, remaining runs at cache-read price;
- both include task tokens + estimated completion tokens (from `params.maxTokens`) at output price.
Use a fixed price table and assert exact dollar figures for a small config.

**Step 2: FAIL. Step 3: Implement** the arithmetic; `pricing.ts` defines `PriceTable` (`{ [modelId]: { input, output, cacheRead } }` in $/token) and a bundled snapshot of the three template models from the design doc.

**Step 4: PASS. Step 5: Commit** `feat: cost estimator (worst-case vs cached) + pricing snapshot`.

---

## Task 10: Validators (pluggable) + freeze-time gate

**Files:**
- Create: `src/validators/index.ts`, `src/validators/lengthMatch.ts`, `src/validators/rules.ts`
- Test: `src/validators/lengthMatch.test.ts`, `src/validators/rules.test.ts`

**Step 1: Failing tests**
- `lengthMatch(docA, docB, tolerance)` → `{ ok: true }` when token counts within tolerance; `{ ok:false, level:'block', message }` when outside.
- `minRegens(n)`, `requirePositiveControlTask`, `requireSpendCeiling` return warn/block verdicts.
- `runValidators(config, ctx)` aggregates verdicts; **any `block` prevents freeze**; `warn` is surfaced but allows freeze.

**Step 2: FAIL. Step 3: Implement** a registry mapping `rule` name → validator fn; wire `runValidators` into `freeze()` (Task 8) so a `block` throws with the aggregated messages. Update Task 8's test if needed to cover a blocking validator.

**Step 4: PASS. Step 5: Commit** `feat: pluggable validators + freeze gate`.

---

## Task 11: OpenRouter adapter

**Files:**
- Create: `src/providers/openrouter.ts`
- Test: `src/providers/openrouter.test.ts` (mock `fetch`, no real calls)

**Step 1: Failing test** — with a stubbed `fetch`, `OpenRouterAdapter.generate(req)`:
- POSTs to `https://openrouter.ai/api/v1/chat/completions` with `Authorization: Bearer <key>`;
- includes `seed` in the body only when the model supports it; omits for Anthropic;
- adds `cache_control` breakpoint on the large document message for Anthropic models;
- parses `choices[0].message.content`, `usage` (prompt/completion + cached tokens from `usage.prompt_tokens_details.cached_tokens` when present), and the `id` as `providerRequestId`.

**Step 2: FAIL.**

**Step 3: Implement** — read key from `process.env.OPENROUTER_API_KEY`; build the OpenAI-style message array (system prompt, then condition documents with optional `cache_control`, then prefix+task+suffix as the user turn); per-model capability table (Anthropic: seed=false, cacheControl=true; OpenAI/Google: seed=true). **Confirm the request/response shape against current OpenRouter docs before finalizing** (use context7 `query-docs` or fetch `https://openrouter.ai/docs`) — do not trust memorized API shape.

**Step 4: PASS. Step 5: Commit** `feat: OpenRouter adapter (seed + cache_control passthrough)`.

---

## Task 12: Run executor with retries + spend ceiling

**Files:**
- Create: `src/runner/execute.ts`, `src/runner/spend.ts`
- Test: `src/runner/execute.test.ts` (MockAdapter)

**Step 1: Failing tests**
- `executeRun(db, adapter, run, ctx)` calls the adapter, writes `status='ok'`, `response_text`, `usage_json`, `latency_ms`, `seed_applied`, `provider_request_id`.
- On adapter error, marks `failed`, increments `attempt_count`, and is retried with **exponential backoff** up to max attempts (inject a fake clock / fake sleep so tests don't wait).
- `currentSpend(db, experimentId)` sums usage×price; the runner **halts before dispatching** a run that would exceed `spend_ceiling_usd`, leaving remaining runs `pending`.

**Step 2: FAIL. Step 3: Implement.** Inject `sleep` and price table for testability. **Step 4: PASS. Step 5: Commit** `feat: run executor (retries + spend ceiling)`.

---

## Task 13: Scheduler — cache-aware dispatch, concurrency, resume

**Files:**
- Create: `src/runner/scheduler.ts`
- Test: `src/runner/scheduler.test.ts` (MockAdapter)

**Step 1: Failing tests**
- `runExperiment(db, adapters, experimentId, opts)` processes all `pending` runs to `ok` (MockAdapter), respecting a **concurrency cap** (assert no more than N in flight via an instrumented adapter).
- **Cache-aware dispatch:** physical send order groups by `(model, conditionId)` even though `execution_order` (logical) is randomized — assert the dispatch sequence clusters conditions while `execution_order` stored in rows remains the randomized one.
- **Resume/idempotency:** pre-mark some runs `ok`; re-running skips them (adapter not called for `ok` rows) and only processes `pending`/`failed`.
- Halts cleanly on spend ceiling, leaving a resumable queue.

**Step 2: FAIL. Step 3: Implement** a simple promise-pool with per-provider concurrency caps + rate-limit delay from config; select `pending`/`failed` runs, sort physically by `(model, conditionId)`, dispatch via `executeRun`. **Step 4: PASS. Step 5: Commit** `feat: cache-aware resumable scheduler`.

---

## Task 14: Metrics modules

**Files:**
- Create: `src/metrics/index.ts`, `src/metrics/length.ts`, `src/metrics/lexicon.ts`, `src/metrics/ttr.ts`, `src/metrics/leakage.ts`, `src/metrics/engagement.ts`, `src/metrics/aggregate.ts`
- Test: one `*.test.ts` per module

**Step 1: Failing tests** (one module per red/green/commit cycle — treat each as a sub-task):
- `length`: word/char counts per response.
- `lexicon`: counts frozen hedging-phrase / first-person / custom lists (case-insensitive, word-boundary).
- `ttr`: type-token ratio.
- `leakage`: given docX + docY, compute TF-IDF-distinctive terms of docX vs docY, count their occurrences in a response. Assert a response containing distinctive terms scores > one that doesn't.
- `engagement`: completion-token count, structural richness (count of paragraphs/list items/headings/reasoning markers via regex), latency, **latency per completion token** (guard divide-by-zero).
- `aggregate`: `mean ± sd` per `(task, condition, model)` cell over a set of runs.

**Step 2–4:** Red/green per module. **Step 5:** Commit each: `feat: metric — <name>`.

---

## Task 15: Exports — dataset, blinded pack, key, manifest, stats, rubric

**Files:**
- Create: `src/export/dataset.ts`, `src/export/blinded.ts`, `src/export/manifest.ts`, `src/export/stats.ts`, `src/export/rubric.ts`, `src/export/index.ts`
- Test: `*.test.ts` per module

**Step 1: Failing tests**
- `dataset`: writes one JSONL line per run, fully labeled; line count == run count.
- `blinded`: strips condition/model/regen labels, keeps **full response text**, assigns neutral IDs, shuffles **deterministically from the config hash**, batches to a configurable char/token budget; produces `key.json` mapping neutral ID → (condition, model, regen). Assert every neutral ID appears in exactly one batch and the key covers all IDs, and re-running yields identical batches.
- `manifest`: includes config hash, doc hashes, price snapshot, adapter version, **both logical and physical orderings**, timestamps (timestamps injected, not `Date.now()` in tests).
- `stats`: renders the aggregate cells to `summary_stats.md` tables.
- `rubric`: renders `judging_rubric.md` from the template's judging question(s).

**Step 2–4:** Red/green per module. **Step 5:** Commit each: `feat: export — <name>`.

---

## Task 16: CLI wrapper

**Files:**
- Create: `src/cli/index.ts`
- Test: `src/cli/index.test.ts` (invoke command handlers directly, not via spawned process)

**Step 1: Failing test** — command handlers exist and call the right library functions (mock the library layer):
- `estimate <template.json>` → prints worst-case vs cached.
- `freeze <template.json>` → validates + freezes, prints experiment id + hash (blocks on validator failure).
- `run <experimentId> [--pilot]` → runs/ resumes; `--pilot` overrides to the template's pilot preset.
- `export <experimentId> <outDir>` → writes all artifacts.
- `status <experimentId>` → prints pending/ok/failed counts + current spend.

**Step 2: FAIL. Step 3: Implement** with `commander`, `dotenv/config` at entry. **Step 4: PASS. Step 5: Commit** `feat: CLI (estimate/freeze/run/export/status)`.

---

## Task 17: Remarkable Half template

**Files:**
- Create: `templates/remarkable-half.json`
- Test: `templates/remarkable-half.test.ts`

**Step 1: Failing test** — the template parses against `ExperimentConfigSchema`; declares 3 conditions (A none / B book / C control), 6 tasks with the six categories, 3 models (the pinned IDs), `regens: 5`, `spendCeilingUsd: 25`, a `pilot` preset (1 model × 2 regens), the `length-match(B, C, 10%)` validator, and the engagement + leakage + lexicon metrics. Freezing it **without** a real control doc attached is **blocked** by `length-match`.

**Step 2: FAIL.**

**Step 3: Implement** the JSON. Tasks ship as **placeholder prompt text** with a clear `PLACEHOLDER — freeze at pre-registration` marker (Pedro fills final wording). Condition B references the book document hash; condition C references a control-doc placeholder that must be attached before freeze. Add a `pilot` block the CLI's `--pilot` reads.

**Step 4: PASS. Step 5: Commit** `feat: Remarkable Half template (blocked until docs/tasks finalized)`.

---

## Task 18: End-to-end offline pipeline test

**Files:**
- Create: `tests/e2e.test.ts`

**Step 1: Failing test** — using MockAdapter and a tiny inline config (2 models × 2 conditions × 2 tasks × 2 regens):
freeze → run → assert all runs `ok` → resume is a no-op → compute metrics → export all artifacts to a temp dir → assert `dataset.jsonl` line count, blinded batches + key cover all runs, manifest hash matches freeze hash. **Zero real API calls.**

**Step 2: FAIL (until wired). Step 3:** Fix any integration gaps surfaced. **Step 4: PASS. Step 5: Commit** `test: end-to-end offline pipeline`.

---

## Task 19: Pilot run readiness (manual, gated on Pedro)

**Not a coding task** — a documented checklist in `README.md`:
1. Put `OPENROUTER_API_KEY` in `.env`.
2. Attach the book doc (already in repo) and the trimmed Dickens control (~35.7k words) to the template.
3. Freeze final task wording.
4. `npm run cli -- estimate templates/remarkable-half.json` → confirm cached estimate ≪ $25.
5. `npm run cli -- freeze ...` then `run <id> --pilot` → verify a handful of real runs land in SQLite with real usage/latency.
6. Inspect one response + the cached-token counts to confirm caching engaged before the full 270-run matrix.

**Commit** the README section: `docs: pilot run readiness checklist`.

---

## Done criteria

- `npm test` green (all unit + e2e, offline).
- Template freezes only with real, length-matched docs + finalized tasks.
- A pilot run writes real rows with usage/latency; exports produce a coherent blinded pack + key + manifest.
- No probe-specific logic in `src/` — the Remarkable Half lives entirely in `templates/`.
