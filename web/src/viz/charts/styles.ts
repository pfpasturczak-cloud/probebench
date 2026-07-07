/**
 * Chart-kit CSS as a string, injected once per document.
 *
 * The charts are framework-free: they must style themselves whether they render
 * inside the React app or inside the standalone findings export (which has no
 * React and no bundler). A string + a one-shot injector satisfies both — the app
 * gets the styles the first time any chart mounts, and the export inlines this
 * same string into its <head>.
 *
 * Ported from the verified v7 mockup (motion + interaction rules). All motion is
 * gated behind `.inview` (entrance) or explicit state classes, and every rule is
 * disabled under `prefers-reduced-motion` — motion fires on attention, never
 * ambiently.
 */

const STYLE_ID = 'probebench-charts-styles'

/** The chart-kit stylesheet. Class names match those the chart cores emit. */
export const CHART_CSS = `
.pb-chart svg { display: block; width: 100%; height: auto; }
.pb-chart svg text { font-family: ui-monospace, 'SF Mono', Menlo, Consolas, monospace; }
.pb-chart .axis { stroke: #e6e6e6; }
.pb-chart .axis-strong { stroke: #cfcfcf; }

/* ----- slope (01) ----- */
.pb-chart .mline { transition: opacity 0.18s ease; cursor: pointer; }
.pb-chart .mline:focus { outline: none; }
.pb-chart .mline:focus-visible { outline: 2px dashed #cfcfcf; outline-offset: 4px; }
.pb-chart .mline.off { opacity: 0.05; pointer-events: none; }
.pb-chart .regen-dot, .pb-chart .endpt { cursor: pointer; }
.pb-chart .dim { opacity: 0.18; }
.pb-chart .mline line.slope-line { stroke-dasharray: 1; stroke-dashoffset: 1; }
.pb-chart.inview .mline line.slope-line { animation: pb-draw .9s cubic-bezier(.4,0,.2,1) var(--d, 0ms) forwards; }
.pb-chart .mline .endpt, .pb-chart .regen-dot { opacity: 0; }
.pb-chart.inview .mline .endpt { animation: pb-fadein .45s ease calc(var(--d, 0ms) + 650ms) forwards; }
.pb-chart.inview .regen-dot { animation: pb-fadein .6s ease calc(var(--d, 0ms) + 900ms) forwards; }
.pb-chart .endpt, .pb-chart .glowdot { transform-box: fill-box; transform-origin: center; }
.pb-chart .mline .glowdot { opacity: 0; transition: opacity .25s ease; }
.pb-chart .mline.sel .glowdot { opacity: .9; }
.pb-chart.inview .mline.sel .endpt { animation: pb-pulse 1.6s ease-in-out infinite; }

/* ----- strip (02) ----- */
.pb-chart .swarm-dot { opacity: 0; cursor: pointer; transform-box: fill-box; transform-origin: center; transition: r .18s ease; }
.pb-chart .swarm-dot.faded { opacity: 0.12 !important; }
.pb-chart.inview .swarm-dot { animation: pb-pop .35s ease var(--d, 0ms) both; }

/* ----- bubble matrix (03) ----- */
.pb-chart .bcell { transition: r .55s cubic-bezier(.4,0,.2,1); }
.pb-chart .mbtn { font-family: ui-monospace, Menlo, monospace; font-size: 11.5px; padding: 5px 12px; border: 1px solid #cfcfcf; background: #fff; cursor: pointer; }
.pb-chart .mbtn[aria-pressed="true"] { background: #111; color: #fff; border-color: #111; }
.pb-chart .mbtn:focus-visible { outline: 2px solid #111; outline-offset: 2px; }

/* ----- judge agreement (05): dots pop in, anchors fade up ----- */
.pb-chart .ruler-dot { opacity: 0; transform-box: fill-box; transform-origin: center; }
.pb-chart.inview .ruler-dot { animation: pb-pop .35s ease var(--d, 0ms) both; }
.pb-chart .ruler-anchor { opacity: 0; }
.pb-chart.inview .ruler-anchor { animation: pb-fadein .5s ease calc(var(--d, 0ms) + 700ms) forwards; }

/* ----- radar (04): fingerprints bloom in; overlay perimeter marches ----- */
.pb-chart .pb-radar-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 8px; }
.pb-chart .pb-radar-overlay { max-width: 420px; margin: 0 auto; }
.pb-chart .rshape, .pb-chart .rdot { transform-box: fill-box; transform-origin: center; opacity: 0; }
.pb-chart.inview .rshape { animation: pb-bloom .8s cubic-bezier(.34,1.3,.5,1) var(--d, 0ms) forwards; }
.pb-chart.inview .rdot { animation: pb-fadein .4s ease calc(var(--d, 0ms) + 500ms) forwards; }
.pb-chart .opoly { stroke-dasharray: 5 9; animation: pb-march 10s linear infinite; }
@keyframes pb-bloom { from { opacity: 0; transform: scale(.1); } to { opacity: 1; transform: scale(1); } }
@keyframes pb-march { to { stroke-dashoffset: -140; } }

/* ----- flow (06): dark poster field, ribbons draw in on reveal ----- */
.pb-chart.pb-flow { background: #0e0e12; padding: 12px 16px; }
.pb-chart .flow-ribbon { stroke-dasharray: 1; stroke-dashoffset: 1; fill: none; cursor: pointer; transition: stroke-opacity .2s ease; }
.pb-chart.inview .flow-ribbon { animation: pb-draw 1.1s cubic-bezier(.4,0,.2,1) var(--d, 0ms) forwards; }
.pb-chart .flow-ribbon.faded { stroke-opacity: 0.06 !important; }
.pb-chart .flow-label { opacity: 0; cursor: pointer; }
.pb-chart.inview .flow-label { animation: pb-fadein .6s ease calc(var(--d, 0ms) + 500ms) forwards; }

/* ----- behavior map (07): inherently a dark field so runs read as light-on-dark ----- */
.pb-chart.pb-map canvas { background: #0e0e12; border: 1px solid #26262c; }

/* ----- report skins (used by the standalone findings export) ----- */
.pb-report { padding: 8px 0; }
.pb-provenance {
  font-family: ui-monospace, 'SF Mono', Menlo, Consolas, monospace;
  font-size: 12px; line-height: 1.5; color: #8a5a00;
  background: #fff7e6; border: 1px solid #f0d090; border-radius: 3px;
  padding: 10px 14px; margin: 0 0 24px;
}
.pb-report-dark .pb-provenance { color: #f2c66b; background: #2a2410; border-color: #5a4a20; }
.pb-report-item { margin: 0 0 40px; }
.pb-report-cap {
  font-family: ui-monospace, 'SF Mono', Menlo, Consolas, monospace;
  font-size: 11px; letter-spacing: 0.1em; text-transform: uppercase;
  color: #888; margin: 0 0 10px;
}
/* dark "poster" skin: near-black ground, light chrome. Chart marks keep their
   fixed model colors, which read on both grounds. */
.pb-report-dark { background: #0e0e12; color: #e8e8ee; padding: 12px 16px; }
.pb-report-dark .pb-report-cap { color: #8f8f98; }
.pb-report-dark .pb-chart .axis { stroke: #26262c; }
.pb-report-dark .pb-chart .axis-strong { stroke: #3a3a44; }
.pb-report-dark .pb-chart svg text { fill: #c9c9d2; }
.pb-report-dark .pb-chip { background: #16161c; border-color: #3a3a44; color: #c9c9d2; }
.pb-report-dark .pb-chip[aria-pressed='true'] { background: #26262c; border-color: #6a6a7a; }
.pb-report-dark .mbtn { background: #16161c; border-color: #3a3a44; color: #c9c9d2; }
.pb-report-dark .mbtn[aria-pressed='true'] { background: #e8e8ee; color: #0e0e12; border-color: #e8e8ee; }
.pb-report-dark .pb-chart-note { color: #8f8f98; }

/* ----- keyframes ----- */
@keyframes pb-draw { to { stroke-dashoffset: 0; } }
@keyframes pb-fadein { to { opacity: var(--o, 1); } }
@keyframes pb-pop { from { opacity: 0; transform: scale(.2); } to { opacity: var(--o, 1); transform: scale(1); } }
@keyframes pb-pulse { 0%, 100% { transform: scale(1); opacity: 1; } 50% { transform: scale(1.4); opacity: .75; } }

@media (prefers-reduced-motion: reduce) {
  .pb-chart .mline line.slope-line { stroke-dashoffset: 0; animation: none !important; }
  .pb-chart .mline .endpt, .pb-chart .regen-dot, .pb-chart .swarm-dot { animation: none !important; opacity: var(--o, 1); transform: none; }
  .pb-chart.inview .mline.sel .endpt { animation: none !important; }
  .pb-chart .mline.sel .glowdot { opacity: 0; }
  .pb-chart .flow-ribbon { stroke-dashoffset: 0; animation: none !important; }
  .pb-chart .flow-label { opacity: 1; animation: none !important; }
  .pb-chart .rshape, .pb-chart .rdot { opacity: 1; animation: none !important; transform: none; }
  .pb-chart .opoly { animation: none; }
  .pb-chart .ruler-dot, .pb-chart .ruler-anchor { opacity: var(--o, 1); animation: none !important; transform: none; }
}
`

/**
 * Ensure the chart stylesheet is present in `doc` exactly once. Idempotent:
 * charts call this on every render, but the `<style>` is created only the first
 * time. No-op if there is no document head to attach to (defensive).
 */
export function ensureChartStyles(doc: Document = document): void {
  if (doc.getElementById(STYLE_ID)) return
  const head = doc.head ?? doc.getElementsByTagName('head')[0]
  if (!head) return
  const style = doc.createElement('style')
  style.id = STYLE_ID
  style.textContent = CHART_CSS
  head.appendChild(style)
}
