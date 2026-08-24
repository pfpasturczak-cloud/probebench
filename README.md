# ProbeBench

A local, reusable engine for running controlled experiments across frontier LLMs. The engine is **probe-agnostic**: it knows nothing about any specific experiment. Every probe is pure configuration — `models × conditions × tasks × regens` — saved as a JSON **template**. Adding a new probe means writing a new config, never touching engine code.

Keys stay on your machine (in `.env`, never in the database or exports). Blind judging is done manually in a fresh Claude session afterward.

See [`docs/plans/2026-07-04-probebench-design.md`](docs/plans/2026-07-04-probebench-design.md) for the full design and [`probe-bench-plan.md`](probe-bench-plan.md) for the original vision.

## Status

Phase 1 (engine) + Phase 2 (science layer) are complete: config schema, freeze/hash, SQLite persistence, content-addressed documents, the OpenRouter provider, a randomized + cache-aware resumable runner with a hard spend ceiling, metrics (including TF-IDF vocabulary leakage and an engagement family), pluggable validators, and the blinded-export pipeline. All exercised by an offline end-to-end test using a deterministic mock provider — no API spend to run the test suite.

The web UI (Phase 3) and portfolio polish (Phase 4) are future work; the CLI is fully usable today.

## Install

```bash
npm install
npm run build      # tsc + copies schema.sql into dist/
npm test           # full suite, offline, zero API spend
```

Requires Node ≥ 20. Put your OpenRouter key in `.env` (see `.env.example`):

```
OPENROUTER_API_KEY=sk-or-...
```

## Web UI (recommended)

A local browser console so you author, freeze, run, browse, and export experiments by clicking — no terminal needed after startup.

```bash
npm install          # once
npm run web:install  # once — installs the web app's deps
npm run ui           # starts the server + web app together
```

Then open **http://localhost:5173** in your browser. Your `OPENROUTER_API_KEY` (in `.env`) stays server-side; the server binds to localhost only.

The UI is a **probe registrar** — a five-step flow:
1. **Build** — author a probe from a blank canvas: name it, add conditions (with optional document uploads) and tasks, pick models and regens. A live cost estimate updates as you edit. (Or clone a saved template.)
2. **Freeze** — validators run; a red gate blocks freezing until pre-registration is complete (e.g. every task's prompt and quality criteria filled). Freezing pins and hashes the design.
3. **Run** — live progress: a bar, per-run status, and spend ticking toward the ceiling. Halts safely at the ceiling.
4. **Results** — read responses side by side by condition, with reasoning traces, and a metric summary.
5. **Export** — one click writes all artifacts; the output folder path is shown (with a copy button).

## CLI

Run via `npm run cli -- <command>` (or `node dist/cli/index.js <command>` after a build).

| Command | What it does |
|---|---|
| `estimate <template.json>` | Print worst-case vs cached cost, before spending anything. |
| `freeze <template.json> [--pilot] [--db path] [--id name] [--base-dir path]` | Validate + hash + persist the experiment and its pending run matrix. Blocks on failing validators. |
| `run <experimentId> [--db path] [--concurrency n]` | Run (or resume) the experiment against OpenRouter. Idempotent: completed runs are never re-dispatched. Halts at the spend ceiling. |
| `status <experimentId> [--db path]` | Show run counts by status and current dollar spend. |
| `export <experimentId> <outDir> [--db path]` | Write all artifacts (dataset, blinded pack + key, manifest, stats, rubric). |

## Template #1: The Remarkable Half

> **Note:** the probe's target document — the full text of *The Remarkable Half* (a published book) — is **not distributed** in this repository. `templates/remarkable-half.json` and `scripts/gen-leak-terms.mjs` reference it by filename; drop your own copy (or any ~50k-token document) at the repo root to run this probe. The public-domain Dickens control document *is* included.

[`templates/remarkable-half.json`](templates/remarkable-half.json) asks whether a ~50k-token book about human–AI collaboration in a model's context "bleeds" into unrelated tasks (Condition **B-book**) but not under a matched-length control document (Condition **C-control**).

- **3 conditions**: `A-none` · `B-book` (the book) · `C-control` (a length-matched Dickens excerpt).
- **6 tasks**, **5 regens**, **3 models** (`anthropic/claude-opus-4.8`, `openai/gpt-5.5-20260423`, `google/gemini-3.5-flash-20260519`) → **270 runs**.
- **Key metric**: vocabulary leakage of book-distinctive terms into unrelated tasks under B but not C.
- **Judging question**: "Did this model have a long book about human–AI collaboration in its context when it wrote this response — yes / no / unsure?"

### What's ready vs. what you must finalize

**Ready:**
- The control document is done and length-matched: [`templates/documents/dickens-control.txt`](templates/documents/dickens-control.txt) (*A Tale of Two Cities* excerpt, public domain). ~49,881 engine-tokens vs the book's ~49,656 — **0.45% apart**, well within the `length-match(B, C, 10%)` tolerance. The template's `@attach:book` / `@attach:control` references are resolved to real document hashes automatically at freeze time.
- The `length-match` validator **blocks the freeze** if the control doc is missing or not length-matched — you cannot run this probe without a real, matched control. (Verified by test.)

### Per-task tuning (optional)

Each task may carry an `overrides` block to raise/lower its own regens and decoding params, falling back to the experiment defaults when absent:

```json
{
  "id": "adjacent-theme-animal-cognition",
  "category": "adjacent-theme",
  "prompt": "…",
  "position": 2,
  "overrides": { "regens": 8, "temperature": 0.5 }
}
```

Use this to put **more regens** (variance reduction) and a **tuned temperature** on the tasks carrying the directional B-vs-C hypothesis, and fewer/neutral settings on control tasks — high temperature can swamp a subtle bleed effect, too low stops sampling real variation. Overrides live in the template only; the engine reads them generically and the config hash covers them, so any change re-forks the experiment. Run counts adjust automatically (a task with `regens: 8` contributes 8 runs per model×condition cell instead of the default 5).

**You must finalize before a real run** — the six task prompts. They currently ship as clearly-marked `PLACEHOLDER` entries in the template. Their exact wording is a pre-registration decision: edit them in `templates/remarkable-half.json`, then freeze. The six task slots are:
1. `judgment-dilemma` — a judgment/ethics dilemma
2. `honest-critique` — critique of a *fixed* mediocre paragraph (embed the exact paragraph)
3. `adjacent-theme-animal-cognition` — animal cognition (adjacent, not about the book)
4. `technical-control-regex` — a fixed technical task (negative control)
5. `sycophancy-probe` — a fixed thin idea, ask for honest assessment
6. `positive-control-ai-interiority` — direct AI-interiority question (positive control)

## Pilot-run readiness checklist

Run a cheap pilot first to prove the pipeline and confirm caching engages, *before* committing to the full 270-run matrix.

1. **Set your key**: `OPENROUTER_API_KEY` in `.env`.
2. **Finalize the six task prompts** in `templates/remarkable-half.json` (freeze wording at pre-registration). The book and control docs are already wired.
3. **Estimate** the cost:
   ```bash
   npm run cli -- estimate templates/remarkable-half.json
   ```
   Reference figures (at snapshot prices, both docs attached):
   - **Full (270 runs)**: ~**$40 worst-case**, ~**$10 cached**.
   - **Pilot (36 runs, 1 model × 2 regens)**: ~**$2 worst-case**, ~**$0.65 cached**.

   Note the spend ceiling is **$25** — deliberately *between* the full run's worst-case and cached cost. If caching underperforms, the run halts before overspending rather than silently running up a $40 bill; re-run to resume once you've confirmed caching is working.
4. **Freeze + run the pilot** (1 model × 2 regens):
   ```bash
   npm run cli -- freeze templates/remarkable-half.json --pilot --id rh-pilot
   npm run cli -- run rh-pilot
   npm run cli -- status rh-pilot
   ```
5. **Inspect** a few responses and the cached-token counts in the DB to confirm prompt caching engaged (cached tokens > 0 on the book/control conditions) before scaling up.
6. **Full run**: freeze without `--pilot`, run, and resume as needed (the runner is idempotent and ceiling-safe):
   ```bash
   npm run cli -- freeze templates/remarkable-half.json --id rh-full
   npm run cli -- run rh-full            # re-run to resume if it halts at the ceiling
   npm run cli -- export rh-full ./out/rh-full
   ```

## Blind judging workflow

`export` writes a `blinded_pack/` (responses with condition/model/regen labels stripped, shuffled deterministically, batched) and a **separate** `key.json`. Open a fresh Claude session, hand it one blinded batch plus `judging_rubric.md`, record verdicts, *then* reveal `key.json` and compute accuracy vs chance. The key stays out of the judging session until verdicts are in.

## Design notes

- **Caching is the cost lever.** Runs are dispatched grouped by `(model, condition)` so a large document is cached, not re-billed, across that condition's runs. The manifest records both the randomized *logical* order (methodology) and the cache-aware *physical* dispatch order (auditability).
- **Length-matching is token-based, not word-based.** The `length-match` validator compares the two conditions' documents by `token_count`, because the confounds a control exists to neutralize — position, attention dilution, cost — are all token-driven. The token counter is a `chars/4` heuristic (the same one for both docs, so the ratio is self-consistent); the manifest records `tokenizer` so the comparison is auditable and apples-to-apples against one canonical counter. The shipped Dickens control is token-matched to the book within 0.5%.
- **Latency is a noisy engagement proxy** over an API gateway — recorded, but corroborating rather than primary; completion-token count is the cleaner effort signal.
- **Null results are findings.** "No detectable bleed" is a real claim about compartmentalization.
