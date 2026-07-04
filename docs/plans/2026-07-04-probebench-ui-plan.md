# ProbeBench UI Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (or subagent-driven-development) to implement this plan task-by-task.

**Goal:** A local web UI (Vite + React over a thin Fastify server) so probes are authored, frozen, run, browsed, and exported by clicking — the server wraps the existing engine with zero engine changes.

**Architecture:** A `server/` Fastify app imports engine functions (`freeze`, `estimateCost`, `runExperiment`, `exportAll`, store reads) and exposes them as localhost-only HTTP endpoints. A `web/` Vite+React app is the probe registrar + run/results/export UI, talking to the server over `fetch`. The `OPENROUTER_API_KEY` stays server-side. Everything is offline-testable with MockAdapter.

**Tech Stack:** Fastify, Vite, React, TypeScript (ESM/NodeNext to match the engine), Vitest + @testing-library/react, `@fastify/multipart` for uploads, `@fastify/static` to serve the built web app in production.

**Reference:** [`2026-07-04-probebench-ui-design.md`](2026-07-04-probebench-ui-design.md). Approved mockup: [`../mockups/ui-mockup-v1.html`](../mockups/ui-mockup-v1.html).

---

## Conventions

- TDD throughout (superpowers:test-driven-development): red → green → commit per task.
- Server tests call route handlers via `app.inject()` (Fastify's in-process HTTP) with an in-memory DB + injected MockAdapter — NO network, NO real key.
- Web tests use Vitest + Testing Library with `fetch` mocked.
- Reuse the engine's exported functions; do NOT reimplement engine logic in the server.
- Localhost only: server binds `127.0.0.1`.
- Commit after each task's tests pass.

---

## PART A — The server (`server/`)

### Task A0: Server scaffold + health check

**Files:** Create `server/index.ts`, `server/app.ts`, `server/app.test.ts`; modify `package.json` (deps + scripts).

**Steps:**
1. `npm i fastify @fastify/multipart @fastify/static` and `npm i -D @types/node` (already present).
2. `server/app.ts` exports `buildApp(opts: { dbPath: string; adapterFactory?: (model:string)=>ProviderAdapter }): FastifyInstance` — a factory so tests inject an in-memory db + MockAdapter. Register a `GET /health` → `{ ok: true }`.
3. `server/index.ts` — entry: `import 'dotenv/config'`, `buildApp({ dbPath: 'data/probebench.db' }).listen({ host: '127.0.0.1', port: 8787 })`. Guard behind `import.meta.url === ...` main check so tests importing app.ts don't start listening.
4. Test (`app.test.ts`): `const app = buildApp({ dbPath: ':memory:' }); const res = await app.inject({ method:'GET', url:'/health' }); expect(res.json()).toEqual({ ok:true })`.
5. `package.json` scripts: `"server": "tsx server/index.ts"`.
6. **Commit:** `feat(ui): server scaffold + health check`.

### Task A1: POST /estimate

**Files:** Create `server/routes/estimate.ts`, `server/routes/estimate.test.ts`; register in `app.ts`.

- Body = a probe config (raw JSON) + optional `docTokens` map. Handler parses with `ExperimentConfigSchema`, calls `estimateCost(config, docTokens ?? {}, DEFAULT_PRICE_TABLE)`, returns `{ worstCaseUsd, cachedUsd, runCount }` where runCount = expandMatrix length. On zod error → 400 with a clear message.
- Test: post the tone-probe-shaped config → asserts numeric worstCase/cached > 0 and runCount correct; post invalid config → 400.
- **Commit:** `feat(ui): POST /estimate`.

### Task A2: POST /documents (upload → hash + tokens)

**Files:** Create `server/routes/documents.ts`, test; register multipart in `app.ts`.

- Accept a multipart file upload; read content; `putDocument(db, content)` → hash; return `{ contentHash, tokenCount }`. (This is what the condition drop-zone calls; the hash is later referenced by the frozen config.)
- Test: inject a multipart payload (Fastify inject supports it, or call the handler with a stubbed file stream) → asserts a 64-hex hash + tokenCount>0, and the doc is retrievable via getDocument.
- **Commit:** `feat(ui): POST /documents upload`.

### Task A3: POST /freeze (with blocked-verdict handling)

**Files:** Create `server/routes/freeze.ts`, test; register.

- Body = resolved config (document refs already hashes) + optional pricingSnapshot. Call `freeze(db, config, DEFAULT_PRICE_TABLE)`. On success → `{ experimentId, configHash, runCount }`. On a validator BLOCK (freeze throws with the aggregated block message) → catch, return **422** with `{ blocked: string[] }` (split the thrown message into lines). On zod error → 400.
- Test: freeze a tiny valid config → 200 + ids; freeze a config whose `require-directional-rubric`/`length-match` blocks → 422 with `blocked` messages; nothing persisted on block.
- **Commit:** `feat(ui): POST /freeze with 422 blocked verdicts`.

### Task A4: POST /run/:id + GET /status/:id

**Files:** Create `server/routes/run.ts`, test; register. A small in-memory run registry (Map of experimentId → running promise) so a run proceeds server-side while status is polled.

- `POST /run/:id`: look up distinct pending/failed models, build adapters via `opts.adapterFactory` (injected; default = real OpenRouterAdapter from `OPENROUTER_API_KEY`), kick off `runExperiment(db, id, { adapters })` WITHOUT awaiting (store the promise), return `{ started: true }` immediately. Guard against double-start (if already running, return `{ started:false, alreadyRunning:true }`).
- `GET /status/:id`: return `{ counts: countRunsByStatus(db,id), spendUsd: currentSpendUsd(db,id,DEFAULT_PRICE_TABLE), ceiling, running: <bool from registry> }`.
- Test (MockAdapter via adapterFactory): freeze a tiny experiment, POST /run, poll GET /status until counts.ok === total, assert spend>0 and running flips false. Assert double-start returns alreadyRunning.
- **Commit:** `feat(ui): POST /run + GET /status (live polling)`.

### Task A5: GET /experiments/:id/runs (results)

**Files:** Create `server/routes/results.ts`, test; register.

- Return labeled run rows: join runs→conditions, include response_text, reasoning_text, usage_json (parsed), latency_ms, condition label, task_id, regen_index, status. Reuse/borrow the `collectDataset` shape. Ordered by condition, task, regen.
- Test: after a MockAdapter run, GET returns one row per ok run with response text + parsed usage.
- **Commit:** `feat(ui): GET experiment runs`.

### Task A6: POST /templates (save authored probe) + GET /templates

**Files:** Create `server/routes/templates.ts`, test; register.

- `POST /templates`: body = an authored probe config (+ optional `documentFiles`-style refs already uploaded as hashes). Validate with `ExperimentConfigSchema`. Write to `templates/<slug(name)>.json` (pretty JSON). Return `{ path }`. Reject if name empty or file exists (unless `overwrite:true`).
- `GET /templates`: list `templates/*.json` (name + path). `GET /templates/:name`: return the raw JSON (for clone).
- Test: POST a valid config → file written + parseable; GET lists it; invalid config → 400.
- **Commit:** `feat(ui): save + list authored probe templates`.

### Task A7: POST /export/:id

**Files:** Create `server/routes/export.ts`, test; register.

- Call `exportAll(db, id, join('out', slug), { adapterVersion, generatedAt: <injected now>, judgingQuestion, leakageSourceLabel })` reading judgingQuestion/leakageSourceLabel from stored config. Return `{ outDir, files: string[] }`.
- Test: after a run, POST /export writes dataset.jsonl + blinded_pack + key.json + manifest; assert files list + key.json at root.
- **Commit:** `feat(ui): POST /export artifacts`.

---

## PART B — The web app (`web/`)

### Task B0: Vite + React scaffold + design tokens

**Files:** `web/` via `npm create vite@latest web -- --template react-ts` (or hand-scaffold); `web/src/tokens.css` (the design system: colors, Inter @font-face data URI, type scale); `web/src/App.tsx` (the 5-step nav shell); a smoke test.

- Tokens from the design doc + mockup: `--ground/--ink/--accent/--hair/--wash`, semantic blocked/done, Inter self-hosted, mono stack, tabular-nums.
- App shell: masthead + numbered 01–05 nav + routed panels (client-side state, no router lib needed — a `step` state enum).
- Vite `server.proxy` so `/api/*` → `http://127.0.0.1:8787` in dev.
- Test: renders the masthead + 5 nav steps.
- **Commit:** `feat(ui): web scaffold + design tokens + nav shell`.

### Task B1: Build screen — probe authoring state + live estimate

**Files:** `web/src/build/useProbeDraft.ts` (the authoring state hook), `web/src/build/BuildScreen.tsx`, tests.

- `useProbeDraft`: state for name, brief, conditions[] (add/remove, label, doc ref, system/prefix/suffix), tasks[] (add/remove, id, prompt, category, proximity, quality criteria, regen override), models[] (selected), regens, spendCeiling. Derives the config object the server expects.
- Live estimate: on any change, debounce → POST /api/estimate → show runCount + cached/worst cost + under-ceiling check.
- Tests (Testing Library, fetch mocked): adding a condition/task updates the derived config; changing models/regens changes the matrix count sent to /estimate; the estimate response renders.
- **Commit:** `feat(ui): probe authoring state + live estimate`.

### Task B2: Build screen — conditions & tasks editors + document upload

**Files:** `web/src/build/ConditionEditor.tsx`, `TaskEditor.tsx`, `DocumentDrop.tsx`, tests.

- ConditionEditor: label input, DocumentDrop (posts to /api/documents, shows hash + token count + live length-match hint if two docs), optional prompts. Add/remove.
- TaskEditor: id, prompt, proximity select, quality criteria, regen override. Add/remove.
- Tests: DocumentDrop upload sets the condition's doc ref from the response; add/remove task mutates draft.
- **Commit:** `feat(ui): condition/task editors + document upload`.

### Task B3: Freeze screen — gate rendering

**Files:** `web/src/freeze/FreezeScreen.tsx`, test.

- POST /api/freeze; on 200 → show id/hash, enable "continue to run"; on 422 → render the red blocking gate listing `blocked[]` messages, disable freeze. Green rows for passed validators (derive from a successful freeze or a dry-run estimate that reports validator states — simplest: on 422 show blockers; on 200 show "all validators passed").
- Test: mock 422 → gate + disabled button; mock 200 → success + enabled advance.
- **Commit:** `feat(ui): freeze gate screen`.

### Task B4: Run screen — live progress polling

**Files:** `web/src/run/RunScreen.tsx`, `web/src/run/usePolledStatus.ts`, test.

- On mount (or Run click) POST /api/run/:id, then poll GET /api/status/:id every ~1000ms; render progress bar (ok/total), spend vs ceiling, in-flight, per-run table. Stop polling when running=false. Respect prefers-reduced-motion for the pulse.
- Test: mock a status sequence (2/6 → 6/6, running true→false) → progress + spend update, polling stops.
- **Commit:** `feat(ui): live run monitor`.

### Task B5: Results screen — side-by-side + reasoning

**Files:** `web/src/results/ResultsScreen.tsx`, test.

- GET /api/experiments/:id/runs; filter chips (task, condition pair, regen, show/hide reasoning); render responses side-by-side per condition with reasoning traces; a metric summary table.
- Test: mock runs → renders both conditions' responses; toggling "show reasoning" reveals traces.
- **Commit:** `feat(ui): results browser`.

### Task B6: Export screen

**Files:** `web/src/export/ExportScreen.tsx`, test.

- "Export all" → POST /api/export/:id → show the outDir path + file list with open affordance. (Open/Reveal-in-Finder can be a later native hook; for now show the path clearly + a copy button.)
- Test: mock export response → renders file list + path.
- **Commit:** `feat(ui): export screen`.

---

## PART C — Wire-up & run

### Task C0: `npm run ui` one-command startup

**Files:** modify `package.json`; optionally `server/static.ts` to serve `web/dist` in prod.

- Dev: `"ui": "concurrently \"npm run server\" \"npm --prefix web run dev\""` (add `concurrently` dev dep). Document in README.
- Test/verify: `npm run ui` starts both; browser at localhost:5173 loads the shell and can hit /health through the proxy.
- **Commit:** `feat(ui): one-command startup (npm run ui)`.

### Task C1: End-to-end manual verification (gated on you)

Not a coding task — a README section:
1. `npm run ui`.
2. Author a tiny probe (1 model, 1 condition, 1 task, 2 regens), watch the live estimate.
3. Freeze (see the gate if anything's missing), Run (watch live progress + spend), browse Results incl. reasoning, Export and open the folder.
3 real API calls, cents. Confirms the whole slice against OpenRouter.
- **Commit:** `docs: UI quickstart in README`.

---

## Done criteria

- `npm test` green (engine + server tests, all offline).
- `web` component tests green.
- `npm run ui` opens a working local console: author a probe from blank → freeze (gate enforced) → run (live) → results (with reasoning) → export (findable files).
- No engine changes; `OPENROUTER_API_KEY` never reaches the browser.
- The Build screen authors NEW probes and writes their JSON — not just reads pre-written templates.
