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
