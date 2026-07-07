import { chartById } from './charts'
import { ensureChartStyles } from './charts/styles'
import { toReportData } from './data'
import type { ReportData, ExportPayload, ScoresDoc } from './data'
import type { Cleanup } from './charts/types'

// Re-exported so the standalone bundle exposes normalization too: the findings
// export embeds the raw server payload and lets the runtime build ReportData in
// the browser, keeping one source of truth for the adapter.
export { toReportData } from './data'

/**
 * The standalone report runtime — the framework-free entry point the single-file
 * findings export calls on load. It renders the composed charts into a host
 * element WITHOUT React, which is exactly why the chart cores never depend on
 * React: the same modules run in the app and in a bare `file://` HTML page.
 *
 * Built by `vite.report.config.ts` into one IIFE bundle exposing `renderReport`
 * as a global; the server inlines that bundle plus the data and composition.
 */

/** A report composition: which charts, in order, and which skin. */
export interface ReportComposition {
  charts: string[]
  skin: 'light' | 'dark'
}

/**
 * Render `composition.charts` (in order) into `host` from `data`. Ids that are
 * not registered charts, or charts whose `requires(data)` fails, are skipped —
 * the export is defensive because a saved composition may name a chart the data
 * can't support. Returns a cleanup that disposes every chart and empties `host`.
 */
export function renderReport(host: HTMLElement, data: ReportData, composition: ReportComposition): Cleanup {
  ensureChartStyles(host.ownerDocument)

  const root = host.ownerDocument.createElement('div')
  root.className = composition.skin === 'dark' ? 'pb-report pb-report-dark' : 'pb-report'
  host.appendChild(root)

  // Provenance caveat: never let provisional local-agent scores pass as final.
  if (data.provenance === 'local-agent-judge') {
    const banner = host.ownerDocument.createElement('div')
    banner.className = 'pb-provenance'
    banner.textContent =
      '⚠ Judge scores here are from local agent judges (non-isolated, provisional) — not the final Tier-1 judging pass.'
    root.appendChild(banner)
  }

  const cleanups: Cleanup[] = []
  for (const id of composition.charts) {
    const chart = chartById(id)
    if (!chart) continue
    if (!chart.meta.requires(data).ok) continue

    const item = host.ownerDocument.createElement('figure')
    item.className = 'pb-report-item'
    const cap = host.ownerDocument.createElement('figcaption')
    cap.className = 'pb-report-cap'
    cap.textContent = chart.meta.title
    item.appendChild(cap)
    const mount = host.ownerDocument.createElement('div')
    item.appendChild(mount)
    root.appendChild(item)

    cleanups.push(chart.render(mount, data, { skin: composition.skin }))

    // Reveal on load: the export has no scroll-driven IntersectionObserver, so
    // without this the entrance-animation marks (slope lines, strip dots) would
    // stay at opacity 0. The animations run once and settle at their final state.
    mount.querySelectorAll('.pb-chart').forEach((c) => c.classList.add('inview'))
  }

  return () => {
    for (const c of cleanups) c()
    host.innerHTML = ''
  }
}

/**
 * Convenience for the findings export: normalize a raw grouped export payload
 * (+ optional scores) into {@link ReportData} and render it. The single-file
 * HTML embeds the exact server payload and calls this, so the browser does the
 * same normalization the app does — no duplicated adapter on the server.
 */
export function renderReportFromExport(
  host: HTMLElement,
  exportPayload: ExportPayload,
  scores: ScoresDoc | null,
  composition: ReportComposition,
): Cleanup {
  return renderReport(host, toReportData(exportPayload, scores), composition)
}
