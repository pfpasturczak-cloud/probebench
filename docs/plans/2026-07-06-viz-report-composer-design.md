# Visualization layer + report composer — design

**Date:** 2026-07-06
**Status:** approved direction (Pedro, via mockup iterations v1–v6); this doc locks the architecture.
**Mockup:** `docs/mockups/viz-concepts-v7.html` (self-contained, real study-02 data) · Artifact `a6410f6e-a14f-4072-992e-d5778c0269d5`
**v7 (2026-07-06, after Pedro's chart-by-chart review):** slope = exclude-chips + per-condition
quote endpoints + clickable run dots + axis title; strip gains zoom/pan + semantic labels;
agreement strip gains click-to-run; flow gains replay + group isolation (model / framing)
with re-draw; map hubs are static handles that fade on zoom, all four models carry
no-overlap verdict labels, and the simulation settles + sleeps (no idle jiggle).
**Mock data:** `docs/mockups/scores.mock.json` (synthetic per-run judge scores, real cell means, flagged MOCK)

## Goal

Give ProbeBench a visualization layer so findings stop being dry tables:

1. Seven chart components (prototyped in the mockup) that work on **any** probe's export.
2. A **report composer** in the Reader: per experiment, choose which charts the report
   includes; unavailable charts are shown greyed with the reason.
3. A **publishable findings export**: one self-contained HTML file per study that bakes
   the data plus the chosen charts. That file is the shareable portfolio artifact.
4. `scores.json` — judge scores become first-class export data instead of living only
   in a chat writeup.

## Decisions already made (with Pedro, during mockup rounds)

- **No 3D.** Factorial data is not spatial. The flow diagram and behavior map deliver
  the "wow" honestly.
- **Motion fires on attention** (select, hover, scroll-arrival), never ambiently.
  Everything respects `prefers-reduced-motion`.
- **Fixed model palette**, used identically in every chart:
  deepseek `#b3382c`, opus `#c0761f`, gemini `#3b5fa8`, gpt `#33756b`
  (bright variants for dark skin: `#ff6a55`, `#f2a03d`, `#7d9cff`, `#3cc9a7`).
  New models get a color appended to this table once, centrally.
- **App stays light editorial; the dark "poster" skin belongs to the findings export.**
- **Mock data never sits inside `out/<exp>/`** — real exports only. Mocks live in
  `docs/mockups/`.
- Two-story rule from the map: **position/size encodings must come from real run data;
  judged-score encodings are labeled with their source.** Charts state what is measured.

## The seven charts and what each requires

| id | chart | needs runs | needs ≥2 conditions | needs scores.json |
|------|----------------------|:---:|:---:|:---:|
| slope | 01 Slopegraph (the swing) | ✓ | ✓ | for score metric (falls back to any run metric) |
| strip | 02 Strip plot (every run) | ✓ | — | — |
| bubble | 03 Bubble matrix (the grid) | ✓ | — | for the confab metric option |
| radar | 04 Fingerprints + overlay | ✓ | for the swing axis (axis dropped if absent) | for the swing axis |
| agree | 05 Judge agreement strip | ✓ | — | ✓ (≥2 judges) |
| flow | 06 Ribbon flow (poster hero) | ✓ | — | ✓ |
| map | 07 Behavior map (physics + zoom) | ✓ | — | glow only (map renders without) |

Nothing is warmth-specific: condition labels, task ids, model list, and metrics all come
from the export. Requirements are **declared by each chart** and evaluated against the
loaded data — that single mechanism drives composer availability.

## Architecture

### 1. `scores.json` (per export, written by the judging workflow)

Schema = `docs/mockups/scores.mock.json` minus the `MOCK`/`note` fields:

```
{ experimentId, rubric{name, scale, anchors}, judges[{id, kind, blinded}],
  humanAnchors[{runId, humanScore, judgeMean, agrees}],
  scores[{runId, model, condition, taskId, regenIndex, judgeScores{judgeId: n}}] }
```

Lives at `out/<exp>/scores.json`. The server export route serves it when present;
absence is normal (unjudged probe) and simply gates the score-dependent charts.
A zod-style schema guard in `src/export/scores.ts` validates on read AND gives the
Tier-1 judging session a documented target to write.

### 2. `ReportData` — one normalized shape feeds every chart

`web/src/viz/data.ts`: adapter from the existing export payload (+ optional scores) to

```
ReportData {
  experimentId, models[], conditions[], tasks[],
  runs[{ id, model, condition, task, regen,
         metrics{ reasoningTokens, answerWords, completionTokens, latencyMs },
         judge?{ mean, spread, votes[] } }],
  rubric?, judges?, humanAnchors?
}
```

Charts never touch raw export JSON. The adapter is where task-prompt lookups,
usage-field fallbacks, and score joins happen — tested once, reused everywhere.

### 3. Chart kit — framework-free core, thin React wrappers

`web/src/viz/charts/<id>.ts`: each chart is a plain TS module

```
export const meta = { id, title, requires(data): { ok: boolean, reason?: string } }
export function render(host: HTMLElement, data: ReportData, opts): Cleanup
```

SVG-string or canvas rendering exactly as prototyped in the mockup (no chart library).
**Why framework-free:** the same modules are inlined into the standalone findings
export, which must run without React. The Reader uses a single `<Chart id=.../>`
React wrapper that calls `render` in an effect and disposes the cleanup.
Shared helpers: `web/src/viz/project.ts` (z-score + 2-component PCA by power iteration,
deterministic init, fixture-tested), `palette.ts`, `aggregate.ts` (mean/sd per cell).

### 4. Report composer (Reader screen)

- A "Report" panel in the Reader per experiment: the seven charts listed with
  checkboxes; `meta.requires(data)` decides enabled/greyed (grey shows the reason,
  e.g. "needs scores.json — run judging first").
- Default selection: every available chart.
- Selection persists to `out/<exp>/report.json` (`{version, charts[], skin}`) via a
  small server POST — the composition is part of the export, so it travels with the
  data and the export reproduces it.

### 5. Findings export

`GET /api/exports/:name/report.html` renders a single self-contained HTML file:
embedded ReportData + the selected charts' render code + the chosen skin
(`light` editorial default, `dark` poster). No external requests, works from `file://`
— same properties as the v6 mockup. This file is the thing Pedro shares.

## Build order

- **Phase 0 — data spine:** scores schema guard, ReportData adapter, PCA util. All TDD.
- **Phase 1 — first charts, wired into the Reader:** slope (01), strip (02),
  bubble (03) + the `<Chart>` wrapper. Immediately useful on existing exports.
- **Phase 2 — composer:** report panel, requirements gating, report.json persistence.
- **Phase 3 — findings export:** the single-file HTML endpoint, both skins.
- **Phase 4 — the showpieces:** map (07, with zoom + semantic labels), flow (06),
  radar (04), agreement (05).

Rationale: the spine unblocks everything; phase 1 delivers value on day one for
already-run probes; the showpieces land last because 06/05 wait on real scores.json
anyway.

## Testing

- Chart cores: jsdom render → assert on SVG structure/values (counts, labels, cell
  numbers) — same assertions the mockup verification used.
- PCA: golden fixture (the 80-run study-02 projection, tolerances) + invariance tests.
- Adapter: old exports (book-feel-3, no scores) and new (confab-warmth-1 + scores).
- Map physics: pure-function step with seeded state → settle/drag/release assertions
  (mirrors the `__map7._tick()` checks used on the mockup).
- Export: generated report.html contains no `http` references, parses, and embeds the
  selected chart ids.

## Non-goals

- No automated judge-runner (that is Track A, separate design).
- No 3D, no chart library dependency, no multi-turn probe support.
- No editing of scores in the UI — scores.json is written by the judging workflow only.
