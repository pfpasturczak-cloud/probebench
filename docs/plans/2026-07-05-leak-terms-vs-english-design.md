# Leak terms: distinctive-vs-general-English — design

**Date:** 2026-07-05
**Status:** approved (Pedro)

## Problem

The reader highlights document "leakage" — words from the in-context document
surfacing in a model's reasoning — using term lists in
`web/src/reader/leakTerms.ts`. Two bugs in how those lists were built:

1. **Multi-word placeholders never match.** The current main lists contain
   phrases like "Honest Therapy", "asymmetry of caring". The shared tokenizer
   (`words()`) is single-word, so these can never highlight anything.
2. **TF-IDF-vs-Dickens produces FALSE POSITIVES.** Regenerating via the engine's
   `distinctiveTerms(book, dickens)` flags generic AI/tech words (model, system,
   output, input, text, user, language, training) as "book-distinctive" — because
   Dickens contains none of them. But these are ambient to the AI *topic*, not
   distinctive to the *book*. Proven: they appear in CONTROL-condition reasoning
   of book-feel-3 (book absent → any hit is a false positive), across Opus/GPT/
   Gemini on friend-dilemma + regex.

Root cause: `distinctiveTerms` ranks a word by its absence from ONE reference
doc. A single doc can't represent "ordinary English", so common words that
happen to be absent from that doc score high.

## Fix

Rank the target document's vocabulary against a **general-English common-words
list**, not a single reference doc. A word that is ordinary English (incl.
common tech words) is dropped; only genuinely rare-in-English words survive as
fingerprints.

### Engine: `distinctiveVsCommon(targetDoc, commonWords, opts)`
New function in `src/metrics/leakage.ts` (keep existing `distinctiveTerms` — it's
correct for two-doc contrast, just wrong for this use):
- Tokenize target with the shared `words()`.
- Drop tokens shorter than `minLength` (default 4 for reader use).
- Drop any token present in `commonWords` (a Set of general-English words).
- Rank remaining by frequency in the target, ties alphabetical, cap `topN`.
- Returns single-word lowercase tokens (matches the tokenizer + highlighter).

### Data: bundled common-words list
`src/metrics/common-words-en.ts` — the ~2500 most-frequent English words
(source: google-10000-english, MIT/public-domain, frequency-ordered), inlined
as a string array + exported `COMMON_WORDS_EN: Set<string>`. Offline,
reproducible, forkable. Size (~2500) is a documented knob; chosen because it
catches ambient tech vocab (system/model/output/user/text/input/data/video all
present in top-2500) while leaving true fingerprints.

### Regenerate leakTerms.ts
Use `distinctiveVsCommon` on both docs (book, dickens-control) → new
BOOK_TERMS / CONTROL_TERMS, single-word, real fingerprints. Keep the exported
API (BOOK_TERMS, CONTROL_TERMS, termsForCondition) unchanged. A committed script
`scripts/gen-leak-terms.mjs` regenerates them (documented, not a runtime step).

## Testing (TDD)

- **Engine**: `distinctiveVsCommon` drops common words, keeps rare ones, respects
  minLength/topN, single-word output, deterministic order. On the real book it
  keeps names/coined terms and DROPS model/system/output/user/text/input.
- **The regression guard** (the bug that started this): a test asserting that
  ZERO regenerated BOOK_TERMS appear in book-feel-3's CONTROL-condition reasoning
  traces. This is the false-positive check; it can never silently regress.
- **Reader**: leakTerms lists non-empty, disjoint, contain expected real terms
  (pedro/claude for book; manette/defarge for control), EXCLUDE the false
  positives (model/system/output/user/text). termsForCondition routing.
- All offline. Web + engine suites stay green; typechecks clean.

## Out of scope
- Confab study (next).
- LLM-judge feature.
