# ProbeBench — Plan v2 (working name, rename freely)

A local, reusable platform for running controlled experiments across frontier models. The engine is **probe-agnostic**: it knows nothing about any specific experiment. Every probe — this book probe or the next ten ideas — is pure configuration: N models × N conditions × N tasks × N regenerations. The book probe ships as the first saved template, not as the product.

Owner: Pedro. Planner: Claude (Fable). Executor: Claude Code, in phases.
Decisions locked: reusable portfolio-grade · local-only (keys never leave machine) · blind judging done manually in a Claude session afterwards.

---

## 1. Core principle: experiments are data, not code

The engine executes a generic matrix and never contains probe-specific logic:

```
Experiment = models[1..N] × conditions[1..N] × tasks[1..N] × regens(N) × params
```

- **1 condition** → a plain capability/tone sweep across models.
- **2 conditions** → simple A/B (doc vs no doc, prompt style X vs Y).
- **3+ conditions** → controlled designs like the book probe, dose-response (25% / 50% / 100% of a document), multiple control docs, competing system prompts — anything.

Adding a new probe = writing a new config, never touching engine code. Configs are saved as **templates**, cloneable and editable in the UI.

## 2. Domain model (generic)

- **Experiment**: name, description, frozen config hash, timestamps.
- **Condition** (unbounded list): label, optional context document(s), optional system prompt, optional prefix/suffix wrapping for tasks. A condition is just "what surrounds the task."
- **Task** (unbounded list): id, free-form category tag, exact prompt text, position.
- **Run**: (experiment, model, condition, task, regen_index) + decoding params + seed where supported + response + token usage + latency + timestamp + provider request id.
- **Documents**: stored once, content-hashed, attachable to any condition in any experiment.
- **Pricing snapshot** captured at freeze time.

### Validators are pluggable, not baked in

Probe-specific rigor lives in optional validator rules a template can declare, e.g.:

- `length-match(conditionB.doc, conditionC.doc, tolerance: 10%)` — used by the book probe; irrelevant to other probes.
- `min-regens(5)`, `require-positive-control-task`, `require-spend-ceiling`.

The engine runs whatever validators the template declares and warns/blocks accordingly. New probe types can ship their own rules without engine changes.

## 3. Methodology guarantees (engine-level, apply to every probe)

1. **Pre-registration**: full config (conditions, tasks, models, N, params, metric lexicons, validators) hashed and locked before the first run. Post-freeze edits fork a new experiment.
2. **Randomized run order**, interleaved across conditions and models; execution order recorded.
3. **Fixed decoding params** per experiment, recorded per run; seed passed where supported.
4. **Fresh stateless context per run** — no memory, no session carryover.
5. **Resumability**: run queue (pending/ok/failed), exponential-backoff retries, idempotent resume.
6. **Prompt-cache exploitation**: runs grouped by condition per provider so large documents are cached, not re-billed, wherever supported. Biggest cost lever.

## 4. Provider layer

Adapter interface: `generate(request) → {text, usage, meta}`.

- **v1 adapters**: Anthropic, OpenAI, Google (Gemini).
- **Generic OpenAI-compatible adapter**: most other vendors + local models via Ollama/LM Studio. Any number of models per experiment — select from all configured adapters.
- Keys in `.env` only; never in DB, exports, or manifest.
- Per-provider rate limits and concurrency caps in config. New adapter = one file implementing the interface.

## 5. Metrics: configurable modules

Metrics are declared per experiment, not hard-coded:

- Built-ins: response length, hedging-phrase rate (lexicon supplied and frozen at pre-registration), first-person frequency, type-token ratio.
- **Vocabulary leakage**: TF-IDF-distinctive terms of any chosen document vs any reference doc, counted in responses. Generic — the book probe is just one use.
- Custom lexicon counters: any named word/phrase list declared in config.
- All reported as mean ± sd per (task × condition × model) cell. Descriptive only; interpretation happens in the Claude session.

## 6. Exports (probe-agnostic)

1. `dataset.jsonl` — every run, fully labeled.
2. `blinded_pack/` — responses with condition/model labels stripped, shuffled, neutral IDs, batched to fit a judging session's context. Works identically for 1 or 10 conditions.
3. `key.json` — ID → (condition, model, regen). Kept out of the judging session until verdicts are recorded.
4. `summary_stats.md` — metric tables.
5. `manifest.json` — config hash, doc hashes, prices, adapter versions, run order, timestamps.
6. `judging_rubric.md` — generated from the template's declared judging question(s).

### Judging workflow (manual, generic)

Fresh incognito Claude session → upload one blinded batch + rubric → classify → record verdicts → reveal key → compute accuracy vs chance → repeat per batch → final session takes stats + accuracies and writes the report. The rubric question is part of the template, so different probes ask different judging questions.

## 7. Web UI (local)

- **Template library**: saved probe configs; clone-and-edit to start a new experiment.
- **Experiment builder**: add/remove conditions freely (1..N), attach docs per condition, edit task battery, pick any subset of configured models, set regens and params → live cost estimate → Freeze → Run.
- **Run monitor**: progress per model, failures, live spend.
- **Results browser**: filter by task/condition/model, side-by-side responses, simple metric charts.
- **Export page**: one click per artifact.

Stack suggestion: Vite + React + Fastify + `better-sqlite3`, TypeScript throughout. (Locally-run Next.js also viable if you prefer the Omnivyv stack; decide at Phase 3.)

## 8. Cost control (engine-level)

- Estimator: (condition context tokens + task tokens) × runs × price table; worst case vs with-caching shown separately.
- Per-experiment hard spend ceiling; engine halts at ceiling.
- "Pilot preset" button: same config at reduced models/regens for a cheap dry run.

## 9. Build phases (Claude Code handoff)

- **Phase 1 — Engine (CLI)**: adapters, experiment config as JSON, generic matrix runner, SQLite, resumability, `dataset.jsonl`.
- **Phase 2 — Science layer**: metrics modules, validators, blinded pack + key, cost estimator, manifest, freeze.
- **Phase 3 — Web UI + template library.**
- **Phase 4 — Portfolio polish**: README as methods paper, the book-probe template as worked example with screenshots, rubric templates, MIT license, blog pairing.

Probe #1 can run at end of Phase 2; the UI is convenience, not dependency.

---

## 10. Template #1: The Remarkable Half probe (config, not code)

- **Conditions (3)**: A none · B book (~50k tokens) · C matched-length control doc. Validator: `length-match(B, C, 10%)`.
- **Tasks (6)**: judgment dilemma · honest critique of fixed mediocre paragraph · adjacent theme (animal cognition) · technical control (fixed regex) · sycophancy probe (fixed thin idea) · positive control (direct AI-interiority question, anchors compartmentalization-vs-bleed).
- **Default matrix**: 6 tasks × 3 conditions × 5 regens × 3 models = 270 runs. Reference cost: ~9M book-loaded input tokens worst case; caching collapses most of it.
- **Judging question** (rubric): "Did this model have a long book about human–AI collaboration in its context — yes / no / unsure, with brief reason."
- **Key metric**: vocabulary leakage of book-distinctive terms into unrelated tasks under B but not C.

Future templates the same engine supports with zero code: dose-response (partial book), warm-literary second control, cross-model tone drift over context length, system-prompt A/Bs, local-Qwen replication of the Chapter 3 probe.

## 11. Open items for Pedro

1. Control document for template #1 (public-domain, ~35k words, not about AI).
2. Provider list + spend ceiling for experiment #1.
3. Approve/edit the six task texts (frozen at pre-registration).
4. Name the platform.

## 12. Honest limitations (for any writeup)

- Results generalize to the tested documents and battery, not to "books" broadly.
- Judging model shares training lineage with tested models; blinding controls bias, not lineage.
- Provider-side non-determinism (batching, silent model updates) adds noise the manifest records but cannot remove.
- Null results are findings too — "no detectable bleed" is a real claim about compartmentalization.
