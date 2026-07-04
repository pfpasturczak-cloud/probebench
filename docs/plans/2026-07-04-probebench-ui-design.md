# ProbeBench UI — Design (v1)

**Date:** 2026-07-04
**Owner:** Pedro · **Executor:** Claude Code
**Scope:** Phase 3 — a local web UI so experiments are authored and run by clicking, not by typing CLI commands.
**Depends on:** the completed engine (`src/`, unchanged). Mockup approved before this doc.

## Decisions locked in brainstorming

| Decision | Choice |
|---|---|
| Stack | **Vite + React** front-end + a **thin local Fastify server** wrapping the engine. No engine changes. |
| First-version scope | **Vertical slice**: the whole flow for ONE experiment (author → freeze → run → results → export). Multi-template library deferred. |
| Build screen | **Probe registrar** — author a NEW probe from a blank canvas (name, brief, 1..N conditions, 1..N tasks, models, regens); the UI GENERATES the JSON config. Cloning a saved template is a secondary option, not the default. |
| Run progress | **Live-updating** — the run page polls a status endpoint (~1s), showing progress, per-run status, and spend ticking toward the ceiling. |
| Visual identity | **Minimalist, editorial, black & white, dark-grey accent, Inter.** Hairline rules not cards; monospace for data (ids/hashes/tokens); muted grey-red/grey-green only for blocked/passed states. |

## Core principle (carried from the engine)

**The engine stays probe-agnostic; so does the UI.** The UI is a probe *author* — it composes an arbitrary experiment (any number of conditions/tasks, any models) and emits the same JSON config the CLI consumes. Reading a pre-written template is the lesser feature; authoring new probes on the spot is the point.

## Architecture

Two new local pieces on top of the untouched engine:

```
probebench/
├── src/            ← engine (done — untouched)
├── server/         ← NEW: thin Fastify HTTP API importing engine functions directly
│   └── index.ts
└── web/            ← NEW: Vite + React app
    └── src/...
```

**Startup:** one command (`npm run ui`) starts the API + web dev server and serves the app at `http://localhost:5173`. After that, everything is clicks.

**Server endpoints** (thin wrappers over `freeze`, `estimateCost`, `runExperiment`, `exportAll`, plus reads):
- `POST /estimate` — body: a probe config → `{ worstCaseUsd, cachedUsd, runCount }`.
- `POST /templates` — save an authored probe config as `templates/<name>.json` (+ handle document uploads → `putDocument`, rewriting refs). Returns the saved path.
- `GET /templates`, `GET /templates/:name` — list / read saved probes (for clone).
- `POST /documents` — upload a document (multipart) → content hash + token count (for the condition drop-zones + live length-match feedback).
- `POST /freeze` — body: config (+ resolved doc refs) → `{ experimentId, configHash, runCount }` OR `{ blocked: [validator messages] }` (422) so the UI shows the gate.
- `POST /run/:id` — start (or resume) a run; returns immediately, run proceeds server-side.
- `GET /status/:id` — `{ counts, spendUsd, ceiling, inFlight }` — polled by the Run screen.
- `GET /experiments/:id/runs` — labeled run rows (responses, reasoning, usage, latency) for the Results screen.
- `POST /export/:id` — write artifacts to `out/<name>/`; returns the folder path + file list.

**Key safety:** `OPENROUTER_API_KEY` stays in `.env`, read by the server only. Never sent to the browser. The server binds to `127.0.0.1` (localhost only).

## Visual system

- **Color:** `#FFFFFF` ground · `#111` ink · `#3A3A3A` dark-grey accent (primary buttons, key figures) · `#E6E6E6` hairlines · `#F7F7F7` wash. Semantic (separate from accent): muted `#8A5A5A` blocked/failed, `#566F56` done/passed — desaturated to hold the monochrome.
- **Type:** Inter, self-hosted as a `@font-face` data URI (CSP blocks CDNs). Editorial scale, big heading↔body jumps, `tabular-nums` for all figures, a mono stack for ids/hashes/tokens.
- **Layout:** narrow centered column (~960px), hairline rules instead of shadowed cards, generous whitespace, left-aligned. A research notebook, not a SaaS dashboard.
- The five steps are numbered 01–05 because the flow genuinely is a sequence.

## The five screens (vertical slice)

**01 Build — probe registrar.** Start-from selector (Blank / clone saved). Name + brief. Conditions section: add/remove 1..N, each with editable label, optional document drop-zone (upload → hash + token count, live length-match hint), optional system-prompt/prefix/suffix. Tasks section: add/remove 1..N, each with editable id, prompt, proximity tag, optional quality criteria, optional per-task regens override. Models: checkboxes over configured models (+ pricing); regens-per-cell and spend-ceiling numeric fields. Live matrix count + cost estimate recompute on every edit. "Continue to freeze" and "Save as template" (writes the `.json`).

**02 Freeze.** Runs validators; renders each verdict — green pass rows, a red **blocking** panel listing exactly which fields are missing/placeholder (e.g. `require-directional-rubric`, `length-match`). Freeze button disabled while any blocker stands. On success → experiment id + hash, advance to Run.

**03 Run.** Live monitor: progress bar (N/total), in-flight count, spend vs ceiling, per-run table (condition, regen, status dot ok/running/pending/failed, tokens, reasoning tokens, latency). Polls `GET /status/:id`. Pause / view-results controls.

**04 Results.** Side-by-side response comparison by condition, with reasoning traces beneath each; filter chips (task, condition pair, regen, show/hide reasoning); a metric summary table (mean over regens).

**05 Export.** Artifact list with per-file "open"; the **output folder path shown plainly** + "Reveal in Finder" (fixes the "where are the files?" problem). "Export all" writes to `out/<name>/`.

## Data flow

Author in Build (React state) → live `POST /estimate` on edits → `POST /documents` for uploads → `POST /freeze` (blocked verdicts render the gate) → `POST /run/:id` then poll `GET /status/:id` → `GET /experiments/:id/runs` for Results → `POST /export/:id` for artifacts. The browser holds only the config being authored; all persistence and keys live server-side.

## Error handling

- Validator blocks come back as structured messages (422) → rendered as the red gate, never a raw error.
- A failed run row shows its error inline; the run continues (engine already contains failures) and stays resumable (re-run resets orphaned `running`).
- Spend ceiling hit → run halts, UI shows "halted at ceiling — raise it or resume."
- Upload/parse errors state what went wrong and how to fix it.

## Testing

- **Server:** endpoint tests calling handlers with an in-memory DB + MockAdapter (no network) — mirrors the CLI-handler test style. Assert freeze-blocked → 422 with messages, estimate math, status shape, export writes files.
- **Web:** component tests for the Build authoring logic (add/remove condition & task, live matrix count, model/regen → estimate request shape) and the gate rendering. Vitest + Testing Library.
- **Manual:** `npm run ui`, author a tiny probe, freeze, run against OpenRouter (cents), confirm live progress + export land.

## Out of scope (later phases)

Multi-template library browser, results charts beyond simple tables, editing a frozen experiment (forking), auth/multi-user, deployment. Phase 4 polish (README-as-paper, screenshots, license) unchanged.
