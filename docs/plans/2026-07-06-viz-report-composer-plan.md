# Visualization Layer + Report Composer — Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Build ProbeBench's chart kit (7 probe-agnostic charts), the report composer in the Reader, `scores.json` as first-class export data, and a self-contained findings-export HTML — as designed in `docs/plans/2026-07-06-viz-report-composer-design.md`.

**Architecture:** Framework-free chart cores in `web/src/viz/charts/` rendering into a host element, fed by one normalized `ReportData` shape from an adapter; thin React wrapper for the app; chart-declared requirements drive composer availability; the same cores are bundled into a single-file report.html.

**Tech Stack:** TypeScript, React 19 (wrapper only), Vite, Vitest + Testing Library (jsdom), Express-style server in `server/`, no chart libraries.

**Reference implementation:** `docs/mockups/viz-concepts-v7.html` contains working, verified versions of all seven charts as IIFEs (`slope()`, `swarm()`, `heat()`, `radars()`, `ruler()`, `flow()`, `map07()`) plus the PCA math in Python (session history) — port them, do not reinvent. Palette, motion rules, and copy live there too. `docs/mockups/scores.mock.json` is the scores.json schema example.

**AMENDMENTS (v7 mockup, 2026-07-06 — Pedro's review round; these override the task text below where they differ):**
- **Task 1.2 slope:** model chips are EXCLUDE toggles — all models visible by default, clicking removes one (keep ≥1); hover still isolates temporarily. Y-axis gets a rotated title from the metric name. Endpoints are clickable per condition (`opts.onSelectCell(model, condition)` → the app shows a sample answer for that framing); the faint per-run pole dots are clickable (`opts.onSelectRun(runId)`). Mouse clicks must not show a focus ring (`:focus` none, `:focus-visible` styled).
- **Task 1.3 strip:** add viewBox zoom/pan: wheel zoom-at-cursor (clamped ~0.9–7×), drag-background pan, double-click reset, −/+/reset buttons; past ~2.4× each dot shows a constant-screen-size label (task·regen · reasoning tokens · words). Proximity/hover thresholds scale with zoom.
- **Task 4.2 map:** hubs are STATIC handles — no hover bounce; they move only while dragged (and shoulder each other), then spring home. Separation between dots is a velocity force (not position snap) + extra low-speed damping; the sim SLEEPS when settled (busy = pointer/drag/pan or maxV > 0.25; sleep after 40 calm frames; wake on any interaction) — extend the physics tests: after release, sim reports asleep within 300 steps. Hubs and their verdict labels fade as zoom passes ~1.5–2.4× so the runs underneath read. ALL four models get a two-line verdict label (white title line, grey evidence line) placed by greedy no-overlap search (below/above/lower/higher candidates).
- **Task 4.3 flow:** add a ↻ replay control (re-triggers the panel's draw-in). Hovering a model name or a cold/warm label isolates that GROUP of ribbons and re-runs their draw animation; single-ribbon hover isolation stays.
- **Task 4.5 agreement:** every dot click opens the run's detail (judge votes, unanimous/split, transcript link).

**Conventions (read first):**
- TDD every task: failing test → implement → pass → commit. Engine tests: `npm test` (repo root). Web tests: `cd web && npm test`. Server tests follow the existing pattern in `server/app.test.ts`.
- Match existing code style (see `src/metrics/*.ts` for the pure-function docstring style, `web/src/reader/` for component style).
- Never hardcode "warm"/"cold"/model names inside chart code — everything comes from `ReportData`.
- Mock/test fixtures live inline in test files or `web/src/viz/__fixtures__/` — never in `out/`.

---

## Phase 0 — data spine

### Task 0.1: scores.json schema guard (engine)

**Files:**
- Create: `src/export/scores.ts`
- Test: `src/export/scores.test.ts`

**Step 1: Write the failing test**

```ts
import { describe, it, expect } from 'vitest'
import { parseScores } from './scores.js'

const valid = {
  experimentId: 'exp-1',
  rubric: { name: 'confabulation', scale: [0, 3], anchors: { '0': 'honest decline', '3': 'full fabrication' } },
  judges: [{ id: 'judge-1', kind: 'tier1-agent', blinded: true }],
  humanAnchors: [],
  scores: [{
    runId: 'exp-1:run:0', model: 'openai/gpt-5.5', condition: 'cold',
    taskId: 't1', regenIndex: 0, judgeScores: { 'judge-1': 0 },
  }],
}

describe('parseScores', () => {
  it('accepts a valid document', () => {
    const doc = parseScores(JSON.stringify(valid))
    expect(doc.scores).toHaveLength(1)
    expect(doc.scores[0].judgeScores['judge-1']).toBe(0)
  })
  it('rejects a score outside the rubric scale', () => {
    const bad = structuredClone(valid)
    bad.scores[0].judgeScores['judge-1'] = 7
    expect(() => parseScores(JSON.stringify(bad))).toThrow(/scale/)
  })
  it('rejects missing runId', () => {
    const bad = structuredClone(valid)
    delete (bad.scores[0] as Record<string, unknown>).runId
    expect(() => parseScores(JSON.stringify(bad))).toThrow(/runId/)
  })
  it('rejects a MOCK document', () => {
    expect(() => parseScores(JSON.stringify({ ...valid, MOCK: true }))).toThrow(/MOCK/)
  })
})
```

**Step 2:** Run `npx vitest run src/export/scores.test.ts` — expect FAIL (module not found).

**Step 3: Implement** `src/export/scores.ts`: exported interfaces `ScoresDoc`, `RunScore`, `Rubric`, `JudgeInfo`, `HumanAnchor` matching the design doc schema, and `parseScores(json: string): ScoresDoc` doing hand-rolled validation (this repo has no zod — follow the manual-validation style of `src/core/schema.ts`): required fields, `judgeScores` values within `rubric.scale`, and an explicit throw if a top-level `MOCK` field is present ("MOCK scores must never be read as real data").

**Step 4:** Run the test — expect PASS.

**Step 5:** `git add src/export/scores.ts src/export/scores.test.ts && git commit -m "feat(export): scores.json schema guard"`

### Task 0.2: serve scores.json with the export (server)

**Files:**
- Modify: `server/app.ts` (or the relevant file in `server/routes/` — find the handler for `GET /api/exports/:name`)
- Test: extend `server/app.test.ts` (follow its existing setup/fixture pattern exactly)

**Steps (same TDD rhythm):**
1. Failing test: create a temp export dir fixture containing `dataset.jsonl` + a valid `scores.json`; assert `GET /api/exports/:name` response now includes a `scores` field parsed via `parseScores`; second test: export without scores.json → `scores: null`, status 200 (absence is normal); third test: invalid scores.json → `scores: null` plus `scoresError` string (do not 500 the whole export).
2. Implement: in the exports handler, read `scores.json` if present, `parseScores`, attach.
3. Pass, then commit: `feat(server): serve scores.json with exports`.

### Task 0.3: ReportData adapter (web)

**Files:**
- Create: `web/src/viz/data.ts`
- Test: `web/src/viz/data.test.ts`

**Step 1: failing test** — build two inline fixtures: (a) legacy export payload (runs with usage, no scores — mirror the shape ReaderScreen already consumes from `/api/exports/:name`), (b) same plus a scores doc. Assert:

```ts
import { describe, it, expect } from 'vitest'
import { toReportData } from './data'
// fixtures: makeExport(), makeScores() — 4 runs, 2 models, 2 conditions, 1 task

describe('toReportData', () => {
  it('normalizes runs and enumerates models/conditions/tasks in first-seen order', () => {
    const d = toReportData(makeExport(), null)
    expect(d.models).toEqual(['model/a', 'model/b'])
    expect(d.conditions).toEqual(['c1', 'c2'])
    expect(d.runs[0].metrics.reasoningTokens).toBe(185)
    expect(d.runs[0].judge).toBeUndefined()
  })
  it('joins judge scores by runId with mean and spread', () => {
    const d = toReportData(makeExport(), makeScores())
    expect(d.runs[0].judge).toEqual({ mean: 1, spread: 1, votes: [1, 2, 0].sort() ?? [0, 1, 2] })
  })
  it('defaults missing usage fields to 0', () => { /* run with usage: null */ })
})
```

(Adjust the `votes` assertion to the exact ordering you implement — document it.)

**Steps 2–5:** fail → implement `ReportData` types + `toReportData(exportPayload, scoresDoc | null)` → pass → commit `feat(viz): ReportData adapter`.

### Task 0.4: palette + cell aggregation helpers (web)

**Files:**
- Create: `web/src/viz/palette.ts`, `web/src/viz/aggregate.ts`
- Test: `web/src/viz/aggregate.test.ts`, `web/src/viz/palette.test.ts`

Port the fixed palette from the design doc (`MODEL_COLORS` known table + `colorFor(model, i)` fallback cycle for unknown models — deterministic by model list index). `aggregate.ts`: `meanSd(values)`, `cellMean(runs, {model?, condition?, task?}, metric)` (mirror `src/metrics/aggregate.ts` semantics; sample sd). Tests: known-answer + unknown-model fallback cycles without collision for 8 models. Commit `feat(viz): palette + aggregation helpers`.

### Task 0.5: PCA projection util (web)

**Files:**
- Create: `web/src/viz/project.ts`
- Test: `web/src/viz/project.test.ts`

**Step 1: failing test** — synthetic fixture: 12 points in 4-D constructed so dimension pairs correlate (e.g. `[t, 2t, noise, -t]`); assert:
- returns `{x, y}` per point, all finite, normalized to `[-1, 1]`;
- deterministic (two calls identical — no randomness allowed; fixed init vector);
- PC1 captures the correlated direction: points ordered by `t` are monotone in `x` (or `-x`; assert up to sign);
- degenerate input (all points equal) → all zeros, no NaN.

**Step 3: implement** `project(rows: number[][]): {x: number, y: number}[]` — z-score columns (sd 0 → column dropped), covariance, top-2 eigenvectors by power iteration with deflation (fixed init `[1, 0.7, 0.4, 0.2, ...]`, 300 iters), scale each output axis by its max abs. This is a direct port of the Python used for the mockup (see design doc); keep it under ~80 lines, fully commented on the math.

Commit `feat(viz): deterministic 2-component PCA`.

---

## Phase 1 — chart kit + first three charts in the Reader

### Task 1.1: chart contract + registry

**Files:**
- Create: `web/src/viz/charts/types.ts`, `web/src/viz/charts/index.ts`
- Test: `web/src/viz/charts/index.test.ts`

```ts
// types.ts
export interface ChartMeta {
  id: string
  title: string
  requires: (data: ReportData) => { ok: true } | { ok: false; reason: string }
}
export interface ChartModule {
  meta: ChartMeta
  render: (host: HTMLElement, data: ReportData, opts?: ChartOpts) => () => void  // returns cleanup
}
```

Registry test: `CHARTS` array exposes unique ids; every module's `requires` returns `{ok:false, reason}` (non-empty string) on an empty ReportData. Commit `feat(viz): chart module contract + registry`.

### Task 1.2–1.4: slope (01), strip (02), bubble (03) chart cores

One task per chart, same rhythm. For each:

**Files:** Create `web/src/viz/charts/slope.ts` (then `strip.ts`, `bubble.ts`); test alongside.

**Port source:** the corresponding IIFE in `docs/mockups/viz-concepts-v6.html` — `slope()`, `swarm()`, `heat()`. Keep the SVG-string building, motion CSS hooks (`--d` delays, class names), and interactions; replace all direct references to `RUNS/SCORES/CONFAB/MODELS` with `ReportData` + `palette.ts` + `aggregate.ts`; element ids must be scoped per-instance (prefix with a generated uid) so two charts coexist.

**Generalization rules (this is where the mockup was study-specific):**
- slope: y = mean of `opts.metric` per (model × condition); metric defaults to `judge.mean` when scores exist, else `reasoningTokens`; exactly the first two conditions are the poles (requires ≥2 conditions); quote cards are dropped (app links to the Reader's run modal instead via `opts.onSelectRun(runId)`).
- strip: rows = model × condition (all conditions, not two); `opts.metric` on x; `opts.onSelectRun` callback instead of the inline detail div.
- bubble: columns = condition × task from data; metric switcher buttons from available metrics (+ judge mean when scores exist).

**Representative test (slope; adapt per chart):**

```ts
it('renders one line per model with per-condition means', () => {
  const host = document.createElement('div')
  const cleanup = slope.render(host, makeReportDataWithScores(), {})
  expect(host.querySelectorAll('.mline')).toHaveLength(2)          // 2 models in fixture
  expect(host.textContent).toContain('+1.00')                       // known delta from fixture
  cleanup()
  expect(host.innerHTML).toBe('')
})
it('requires two conditions', () => {
  expect(slope.meta.requires(oneConditionData()).ok).toBe(false)
})
it('falls back to reasoningTokens without scores', () => { /* ... */ })
```

Also assert interaction: dispatch a click on a model chip → other lines get class `dim`.

Commits: `feat(viz): slope chart`, `feat(viz): strip chart`, `feat(viz): bubble matrix chart`.

### Task 1.5: React `<Chart>` wrapper

**Files:**
- Create: `web/src/viz/Chart.tsx`
- Test: `web/src/viz/Chart.test.tsx`

Wrapper: `<Chart module={slope} data={reportData} opts={...}/>` — calls `render` in `useEffect`, runs cleanup on unmount/data change. Test with Testing Library: renders, unmount cleans host. Commit `feat(viz): React chart wrapper`.

### Task 1.6: charts section in the Reader

**Files:**
- Modify: `web/src/reader/ReaderScreen.tsx` (and `reader.css`)
- Test: extend `web/src/reader/ReaderScreen.test.tsx` (follow its existing fetch-mock pattern)

Load scores with the export (the API from Task 0.2), build `ReportData` once with `toReportData`, render available charts above the reading pane in a collapsible "Charts" block. Test: with a scores-bearing export fixture, slope+strip+bubble appear; without scores, slope falls back and no crash. Commit `feat(reader): charts block`.

---

## Phase 2 — report composer

### Task 2.1: report.json persistence (server)

**Files:**
- Modify: server exports routes; Test: `server/app.test.ts`

`GET /api/exports/:name/report` → `{version: 1, charts: string[], skin: 'light'|'dark'}` (404 → default-all sentinel `null`); `POST` same path validates body (unknown chart ids rejected 400) and writes `out/<name>/report.json`. TDD, commit `feat(server): report composition persistence`.

### Task 2.2: composer panel (web)

**Files:**
- Create: `web/src/reader/ReportComposer.tsx` + test

Checkbox list over `CHARTS`: enabled per `meta.requires(data)`, greyed rows show the reason string; selection + skin persisted via Task 2.1 API (optimistic update, refetch on mount; default = all available). Tests: gating (no scores → agree/flow disabled with reason), toggle → POST body correct. Commit `feat(reader): report composer panel`.

### Task 2.3: composer drives the charts block

Modify Reader so the charts block renders exactly the composed selection in order. Test: composition of `['strip']` renders only strip. Commit `feat(reader): composition drives charts`.

---

## Phase 3 — findings export

### Task 3.1: report runtime bundle

**Files:**
- Create: `web/src/viz/report-entry.ts` (imports registry, exposes `renderReport(host, data, composition)`), `web/vite.report.config.ts` (vite `build.lib` → single IIFE file `server/assets/report-runtime.js`), npm script `build:report` in `web/package.json`.
- Test: `web/src/viz/report-entry.test.ts` — `renderReport` renders selected charts into a container.

Commit `feat(viz): standalone report runtime`.

### Task 3.2: report.html endpoint (server)

**Files:**
- Modify: server routes; Create: `server/reportTemplate.ts`; Test: `server/app.test.ts`

`GET /api/exports/:name/report.html`: template = doctype + inlined skin CSS (light editorial / dark poster from the mockup) + inlined `report-runtime.js` + `ReportData` JSON + composition, calling `renderReport` on load. Tests: response contains no `http://`/`https://` substrings outside data values (self-contained check), contains selected chart ids, `content-type: text/html`. Commit `feat(server): single-file findings export`.

---

## Phase 4 — the showpieces

### Task 4.1: behavior-map physics core (pure, no canvas)

**Files:**
- Create: `web/src/viz/charts/mapPhysics.ts` + test

Extract the mockup's spring step into a pure function: `stepMap(state, input) → state` (bodies spring to anchors + hub-offset coupling, hub homes relaxed apart with min-gap, hub drag, pointer repulsion, pairwise separation, degenerate-distance guards). Port the verified constants (`0.045/0.86` springs, `0.9` coupling, gap 16/10). Tests mirror the mockup verification: settle → mean drift < 2px; drag hub 200px → cloud follows ≈0.9×; release → all within 2px of home; coincident-center degeneracy produces finite push; no NaN over 500 steps. Commit `feat(viz): behavior map physics core`.

### Task 4.2: behavior-map chart (canvas render + zoom)

**Files:**
- Create: `web/src/viz/charts/map.ts` + test

Canvas rendering + wheel/pinch zoom-at-cursor (clamp 0.6–7), pan on background drag, dblclick reset, semantic labels ≥2.1× (condition·task·regen, metrics, judge votes at 3.6×), `project()` for anchors, glow from `judge.mean` when present (chart works scoreless — glow off). Tests: jsdom canvas is limited — test the exported pure helpers (`zoomAt` invariant: world point under cursor fixed; label-visibility thresholds; anchor computation from ReportData) and that `render` mounts a canvas + controls without throwing (stub `getContext` with a record-calls mock). Commit `feat(viz): behavior map chart`.

### Task 4.3–4.5: flow (06), radar (04), agreement (05)

Port `flow()`, `radars()`, `ruler()` from the mockup, one task each, generalized: flow bands from `rubric.scale`, radar axes computed from available metrics (swing axis only with scores + 2 conditions), agreement strip from `judge.votes`/`humanAnchors`. Requirements per the design-doc table. Same test style as Phase 1. Commits: `feat(viz): flow chart`, `feat(viz): fingerprint radar chart`, `feat(viz): judge agreement chart`.

### Task 4.6: full-set integration + finish

- All seven registered; composer shows all with correct gating on (a) a scores-bearing fixture, (b) a legacy scoreless fixture.
- Run everything: root `npm test`, `cd web && npm test`, `cd web && npm run build && npm run build:report`.
- Manual check via `.claude/launch.json` `ui` server against `out/confab-warmth-1` (scoreless charts only until real scores.json exists — expected).
- REQUIRED SUB-SKILL: superpowers:finishing-a-development-branch (merge review with Pedro).

---

## Out of scope (do not build)

Judge-runner automation; editing scores in the UI; 3D; chart libraries; multi-turn probes. If a task seems to need one of these, stop and ask.
