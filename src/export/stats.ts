import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { aggregateByCell, type CellStat } from '../metrics/aggregate.js'
import type { CellKey } from '../metrics/index.js'

/** One metric's aggregated cells, ready to render as a table. */
export interface MetricSection {
  metric: string
  cells: Map<string, CellStat>
}

/**
 * Aggregate raw per-run metric values into mean/sd per (task, condition, model)
 * cell. Thin wrapper over {@link aggregateByCell} so the export layer has a
 * single entry point.
 */
export function computeMetricCells(
  items: { key: CellKey; value: number }[],
): Map<string, CellStat> {
  return aggregateByCell(items)
}

/** Round to 3 decimals for compact, stable table cells. */
function fmt(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(3)
}

/**
 * Render `summary_stats.md`: one markdown table per metric, columns
 * task / condition / model / n / mean / sd. Cell keys are the stable
 * `task|condition|model` strings produced by the metrics layer.
 */
export function renderSummaryStats(sections: MetricSection[]): string {
  const lines: string[] = ['# Summary statistics', '']
  for (const { metric, cells } of sections) {
    lines.push(`## ${metric}`, '')
    lines.push('| task | condition | model | n | mean | sd |')
    lines.push('| --- | --- | --- | --- | --- | --- |')
    // Sort by cell key for stable output.
    for (const key of [...cells.keys()].sort()) {
      const stat = cells.get(key)!
      const [task, condition, model] = key.split('|')
      lines.push(
        `| ${task} | ${condition} | ${model} | ${stat.n} | ${fmt(stat.mean)} | ${fmt(stat.sd)} |`,
      )
    }
    lines.push('')
  }
  return lines.join('\n')
}

/** Write the summary-stats markdown to disk, creating parent directories. */
export function writeSummaryStats(md: string, filePath: string): void {
  mkdirSync(dirname(filePath), { recursive: true })
  writeFileSync(filePath, md.endsWith('\n') ? md : md + '\n', 'utf8')
}
