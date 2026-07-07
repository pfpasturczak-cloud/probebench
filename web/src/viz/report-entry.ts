import { chartById } from './charts'
import { ensureChartStyles } from './charts/styles'
import type { ReportData } from './data'
import type { Cleanup } from './charts/types'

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
  }

  return () => {
    for (const c of cleanups) c()
    host.innerHTML = ''
  }
}
