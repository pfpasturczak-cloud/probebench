# Reader v2 + DeepSeek registration — design

**Date:** 2026-07-05
**Branch:** `feat/reader-v2-and-deepseek`
**Status:** approved (Pedro, mockup-reviewed)

## Context

The reader ("06 Read" screen, `web/src/reader/`) reads past `out/` exports and shows
B-book vs C-control reasoning traces with leak highlighting. After reading
`book-feel-3` (4 models × 2 conditions × 3 tasks), Pedro asked for reading-experience
improvements. Mockup reviewed and approved at artifact
`reader-v2-with-dashboard`.

This design covers two independent pieces of work landing on one branch:

- **A. Reader v2** — UI-only, web package. No API spend.
- **B. DeepSeek registration** — add DeepSeek as a *selectable* model in CLI + UI.
  Not an experiment, not a re-run. `book-feel-3` is untouched.

## A. Reader v2

### A1. Collapsible model blocks
Each `ModelBlock` header becomes a toggle button. Default: **all expanded**;
click a header to fold that block. When collapsed, the header keeps the model
name + per-condition leak tags visible (so the page is scannable without
expanding). `aria-expanded` on the button; keyboard-operable.

### A2. Per-task metrics dashboard
A discreet strip below the leakage headline, above the task nav. Recomputes when
the active task changes. Cells (leak + effort summary, all from existing export
data):
- book · leak: `N / M` traces with ≥1 book term
- control · leak: `N / M` traces with ≥1 control term
- book · avg reasoning tokens (across that task's book-side regens)
- control · avg reasoning tokens

Book-side cells sit on the warmer `--book-paper`, consistent with the reader.

### A3. Compare modal (any-two, free)
A "Compare two" button in the task nav opens a wide modal. Two independent
pickers (each = model select + condition select), defaulting to a useful pair
(first two models, both B-book). Two columns, each showing the chosen run's
**full reasoning** (leak-highlighted via existing `highlightTerms`/`leakTerms`)
**+ full answer**, independently scrollable. Book/control accent per side.

**Body-scroll lock**: while ANY reader modal is open, lock `document.body`
scroll so the background page doesn't move (fixes a bug Pedro found in the
mockup). Restore on close. Existing modals get this too.

### A4. Empty reasoning
Already handled (`(no reasoning returned)` at ReaderScreen.tsx). Keep it; ensure
it reads as muted data, not error. Mistral in `book-feel-3` still shows its
answer. No change needed beyond a verification test.

## B. DeepSeek registration

Two single-source-of-truth registries:
- `src/core/pricing.ts` — `DEFAULT_PRICE_TABLE`: add DeepSeek's OpenRouter id +
  per-token input/output/cacheRead. **Price + exact id verified live against
  OpenRouter, not from memory** (the estimator throws on unknown ids; a wrong
  price would mis-estimate silently).
- `web/src/build/models.ts` — `KNOWN_MODELS`: add the same id so the UI picker
  offers it.

## Testing (TDD)

- **A1** collapse: test header toggles block visibility + `aria-expanded`.
- **A2** dashboard: test leak counts + avg-reasoning math from a fixture export;
  test it recomputes on task change.
- **A3** compare: test the modal opens, both pickers change the rendered run,
  reasoning + answer render, highlight applied.
- **A3** scroll-lock: test body scroll is locked when a modal opens, restored on
  close.
- **B** pricing: test the estimator prices a DeepSeek-containing config (no
  "unknown model" throw); test `KNOWN_MODELS` includes DeepSeek.

All offline. Web via vitest + testing-library; engine via vitest.

## Out of scope (tracked separately)
- Real distinctive terms for `leakTerms.ts` (still hand-seeded placeholders).
- Wiring prompt text through the export/API (reader shows the real question in
  the mockup; live reader still shows taskId until the API carries prompts).
- The Gemini/DeepSeek "model fingerprint" probe — a future experiment.
- Unifying the two default DBs (CLI vs UI).
