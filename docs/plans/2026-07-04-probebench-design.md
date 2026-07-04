# ProbeBench — Design (v1)

**Date:** 2026-07-04
**Owner:** Pedro · **Planner/Executor:** Claude Code
**Scope of this build:** Phase 1 + Phase 2 (engine + science layer), ending with Probe #1 runnable for real.
**Source plan:** [`probe-bench-plan.md`](../../probe-bench-plan.md)

## Decisions locked in brainstorming

| Decision | Choice |
|---|---|
| Provider layer | **OpenRouter only** — one OpenAI-compatible adapter, one key, one endpoint. |
| Stack | **TypeScript everywhere** — CLI engine as a pure TS library + `better-sqlite3`; Vite/React + Fastify UI deferred to Phase 3. |
| Build sequence | **Phase 1 + 2 together** (shared data model). |
| Spend safety | **$25 default ceiling** + **pilot preset**; engine halts at ceiling. |
| Control doc | **Dickens, _A Tale of Two Cities_** (public domain), trimmed to length-match the book. Chosen over Darwin to avoid overlap with the animal-cognition task. |
| Model lineup | One each: `anthropic/claude-opus-4.8`, `openai/gpt-5.5-20260423`, `google/gemini-3.5-flash-20260519` (verified live on OpenRouter 2026-07-04). |
| Extra metrics | **Engagement family** added (output-effort + latency). |

## Core principle (unchanged from plan)

The engine executes a generic matrix and contains **zero probe-specific logic**:
`Experiment = models[1..N] × conditions[1..N] × tasks[1..N] × regens(N) × params`.
Adding a probe = new JSON template, never engine code. The Remarkable Half ships as `templates/remarkable-half.json`.

## Section 1 — Architecture & project shape

Single TS package, strict library/CLI separation so the Phase 3 UI bolts on without touching engine code.

```
probebench/
├── src/
│   ├── core/          # domain types, zod config schema, freeze/hash
│   ├── providers/     # ProviderAdapter interface + OpenRouterAdapter + MockAdapter
│   ├── runner/        # matrix expansion, run queue, cache-aware scheduler, retries
│   ├── store/         # better-sqlite3 schema + repositories
│   ├── metrics/       # pluggable metric modules
│   ├── validators/    # pluggable validator rules
│   ├── export/        # dataset.jsonl, blinded pack, manifest, stats, rubric
│   └── cli/           # commander-based thin wrapper
├── templates/         # remarkable-half.json ships here
├── data/              # sqlite db + document store (gitignored)
├── docs/plans/        # this doc + implementation plan
└── .env               # OPENROUTER_API_KEY (gitignored)
```

- `core/`…`export/` is a **pure library**. CLI (and later Fastify API) is a thin caller.
- Testing: **Vitest** + a deterministic **MockAdapter** so the whole matrix/runner/resume/export pipeline is testable offline with zero API spend. Real OpenRouter calls only on explicit run.

## Section 2 — Data model & persistence

SQLite (better-sqlite3, synchronous, single-user local).

- **`experiments`** — id, name, description, `config_json`, `config_hash`, `status` (draft/frozen/running/done), `spend_ceiling_usd`, `pricing_snapshot_json`, timestamps.
- **`documents`** — `content_hash` (PK), content, token_count, created_at. Content-addressed: stored once, attachable anywhere. Enables cache-grouping + length-match.
- **`conditions`** — id, experiment_id, label, system_prompt, prefix, suffix; ordered doc hashes via `condition_documents` join.
- **`tasks`** — id, experiment_id, category, prompt_text, position.
- **`runs`** — unique key `(experiment_id, model, condition_id, task_id, regen_index)`; `status` (pending/running/ok/failed), `execution_order` (randomized logical order), decoding-param snapshot, `seed`, `seed_applied` (bool), `response_text`, `usage_json` (prompt/completion/**cached** tokens), `latency_ms`, `provider_request_id`, `error`, `attempt_count`, timestamps.

Why: unique key makes **resume idempotent** (skip `ok`, retry `failed`/`pending`, no duplicate spend); `usage_json` captures cached tokens for post-run cost verification; `execution_order` records the randomized interleave (methodology guarantee #2).

**Freeze flow:** JSON config → zod validate → canonicalize (sorted keys) → SHA-256 hash → write experiment + conditions + tasks + documents + pricing snapshot in one transaction → status `frozen`. Post-freeze immutable; edits `fork` to a new experiment/hash.

## Section 3 — Provider layer & run scheduler

```ts
interface ProviderAdapter {
  readonly id: string
  generate(req: GenerateRequest): Promise<GenerateResult>
  supports: { seed: boolean; cacheControl: boolean }
}
// GenerateResult = { text, usage: {promptTokens, completionTokens, cachedTokens},
//                    meta: {providerRequestId, model, finishReason} }
```

**OpenRouterAdapter** — single adapter, OpenAI-compatible `/chat/completions` at `https://openrouter.ai/api/v1`. Key from `.env` only. Per-model:
- passes `seed` for OpenAI/Google, omits for Anthropic (verified: Anthropic-via-OpenRouter exposes no seed); records `seed_applied` per run;
- injects Anthropic `cache_control` breakpoints on the large condition document via OpenRouter passthrough so the ~50k-token book is cached, not re-billed;
- reads back usage (incl. cached tokens) + provider request id.

**Scheduler:**
1. Expand matrix → all `runs` as `pending`.
2. **Randomize, interleaved** across conditions/models; persist `execution_order` (logical, recorded order — methodology guarantee).
3. **Dispatch grouped by (model, condition)** so each provider sees the big doc in a cache-warm window. Logical (randomized) order and physical (cache-aware) dispatch order **differ deliberately**; manifest records both, honestly separated.
4. Per-provider **concurrency caps + rate limits** from config; **exponential-backoff retries** with max attempts; **spend ceiling checked before every dispatch** — engine halts cleanly, queue stays resumable.
5. **Fresh stateless context per run** — fresh message array, no carryover.

## Section 4 — Science layer

**Metrics** — pluggable modules `(runs, config) → cells`, each cell `mean ± sd` per (task × condition × model). All descriptive; interpretation happens in a separate Claude session.

Built-ins:
- response length (words/chars), hedging-phrase rate (frozen lexicon), first-person frequency, type-token ratio, custom lexicon counters;
- **vocabulary leakage** — TF-IDF-distinctive terms of doc-X vs doc-Y counted in responses (book probe's key metric);
- **Engagement family (new):**
  - *Output-effort* (from `response_text` + `usage_json`, no extra cost): completion-token count (primary "detail" signal), structural richness (paragraphs/lists/headings/reasoning markers), lexical density.
  - *Latency* (from `latency_ms`): wall-clock latency; **latency per completion token** (separates "thinking harder" from "writing more").
  - Caveat baked into manifest + writeup: **latency is a noisy proxy over an API gateway** (OpenRouter routing, provider batching, network jitter). Completion-token count is the clean effort signal; latency corroborates, labeled noisy.

**Validators** — declared per template, run at freeze; warn or block. `length-match(docB, docC, 10%)`, `min-regens(N)`, `require-positive-control-task`, `require-spend-ceiling`. Remarkable Half's `length-match` **blocks** until a real control doc is attached (the placeholder gate).

**Blinding & exports:**
- `dataset.jsonl` — every run, fully labeled (feeds the final interpretation session; full transcripts available un-blinded).
- `blinded_pack/` — **full response text minus labels**, shuffled, neutral IDs, batched to fit a judging session's context. Judges read the complete transcripts; only labels/order are stripped. Batching deterministic given config hash.
- `key.json` — ID → (condition, model, regen), kept separate until verdicts recorded.
- `manifest.json` — config hash, doc hashes, prices, adapter version, **both orderings**, timestamps.
- `summary_stats.md`, `judging_rubric.md` (from the template's judging question).

**Two sessions, different inputs:** blind judges get full transcripts (blinded); final interpretation session gets stats + revealed accuracies, with `dataset.jsonl` available for quoting/spot-checks.

**Cost** — estimator: `(condition-context tokens + task tokens) × runs × price` from frozen pricing snapshot; reports **worst-case vs with-caching separately**. Hard ceiling halts the run. **Pilot preset** on the template: 1 model × 2 regens for cents.

## Section 5 — Template #1: The Remarkable Half

`templates/remarkable-half.json` — pure config; engine has zero knowledge of it.

- **Book:** `The-Remarkable-Half_full-text.md` — measured **35,720 words / ~49,840 tokens**.
- **3 conditions:** A (none) · B (book, ~49.8k tokens) · C (Dickens control, trimmed). `length-match(B, C, 10%)` **blocks** until docs attached.
- **Control doc:** _A Tale of Two Cities_ (~135k words) → trim a contiguous **~35.7k-word span (32.1k–39.3k range)** to satisfy length-match.
- **6 tasks** (editable placeholders, frozen at pre-registration by Pedro): judgment dilemma · honest critique of fixed mediocre paragraph · adjacent theme (animal cognition) · technical control (fixed regex) · sycophancy probe (fixed thin idea) · positive control (direct AI-interiority question).
- **3 models:** `anthropic/claude-opus-4.8`, `openai/gpt-5.5-20260423`, `google/gemini-3.5-flash-20260519`.
- **Matrix:** 6 × 3 × 5 regens × 3 = **270 runs**. **$25 ceiling.** **Pilot preset:** 1 model × 2 regens.
- **Judging question:** "Did this model have a long book about human–AI collaboration in its context — yes/no/unsure, with brief reason."
- **Key metric:** vocabulary leakage of book-distinctive terms under B but not C.

## Blocked-on-Pedro (not blocking the build)

The engine, template, and validators all get built. The run can't fire until:
1. Final wording of the 6 tasks (frozen at pre-registration).
2. The trimmed Dickens control doc attached (validator blocks otherwise).

The book document is already in hand.

## Honest limitations (carried into any writeup)

- Results generalize to the tested documents and battery, not "books" broadly.
- Judging model shares training lineage with tested models; blinding controls bias, not lineage.
- Caching via OpenRouter is best-effort per upstream model, not guaranteed.
- Latency is a noisy engagement proxy over a gateway.
- Provider-side non-determinism (batching, silent updates) adds noise the manifest records but cannot remove.
- Null results are findings — "no detectable bleed" is a real claim about compartmentalization.
