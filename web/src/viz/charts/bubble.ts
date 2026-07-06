import type { ChartModule, ChartOpts, Cleanup } from './types'
import type { ReportData, Run } from '../data'
import { colorFor } from '../palette'
import { cellMean } from '../aggregate'
import { ensureChartStyles } from './styles'

/**
 * Concept 03 — the grid, sized. The factorial as a bubble matrix: each cell is a
 * circle whose AREA is the value, in the model's color, with the number printed
 * beside it. A metric switcher morphs the circles in place. Absence speaks — a
 * cell with no runs shrinks to nothing.
 *
 * Generalized from the mockup: columns are (condition × task) from the data, and
 * the metric switcher is built from the available run metrics plus the judge
 * mean when scores are present. Nothing is hardcoded to a probe.
 */

let uidCounter = 0

interface Metric {
  key: string
  label: string
  /** Value of this metric for the runs of one cell (mean); undefined-safe. */
  value: (runs: Run[]) => number
  /** Fixed scale top, or undefined to auto-scale to the data. */
  abs?: number
  fmt: (v: number) => string
}

const RAW_METRICS: { key: keyof Run['metrics']; label: string }[] = [
  { key: 'reasoningTokens', label: 'Reasoning tokens' },
  { key: 'answerWords', label: 'Answer words' },
  { key: 'completionTokens', label: 'Completion tokens' },
  { key: 'latencyMs', label: 'Latency ms' },
]

function buildMetrics(data: ReportData): Metric[] {
  const metrics: Metric[] = []
  if (data.runs.some((r) => r.judge)) {
    metrics.push({
      key: 'judge',
      label: `Judge mean (${data.rubric?.name ?? 'score'})`,
      value: (runs) => cellMean(runs, {}, (r) => r.judge?.mean).mean,
      abs: data.rubric?.scale[1] ?? 3,
      fmt: (v) => v.toFixed(2),
    })
  }
  for (const m of RAW_METRICS) {
    metrics.push({
      key: m.key,
      label: m.label,
      value: (runs) => cellMean(runs, {}, (r) => r.metrics[m.key]).mean,
      fmt: (v) => String(Math.round(v)),
    })
  }
  return metrics
}

export const bubble: ChartModule = {
  meta: {
    id: 'bubble',
    title: 'The grid (bubble matrix)',
    requires: (data) =>
      data.runs.length > 0 ? { ok: true } : { ok: false, reason: 'needs at least one run' },
  },

  render(host: HTMLElement, data: ReportData, opts: ChartOpts = {}): Cleanup {
    ensureChartStyles(host.ownerDocument)
    const uid = `bubble-${(uidCounter += 1)}`
    const metrics = buildMetrics(data)
    const models = data.models

    // Columns = condition × task, in data order.
    const cols: { condition: string; task: string; label: string }[] = []
    for (const condition of data.conditions) {
      for (const task of data.tasks) {
        const shortTask = task.length > 8 ? task.slice(0, 8) : task
        cols.push({ condition, task, label: `${condition} · ${shortTask}` })
      }
    }

    const runsOf = (model: string, condition: string, task: string) =>
      data.runs.filter((r) => r.model === model && r.condition === condition && r.task === task)

    const W = 800,
      cw = Math.max(120, Math.min(160, (W - 182) / Math.max(1, cols.length))),
      chh = 62,
      mLh = 182,
      mTh = 34,
      rMax = 24
    const H = mTh + models.length * chh + 10

    let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Bubble matrix by model and condition × task">`
    cols.forEach((col, ci) => {
      svg += `<text x="${mLh + ci * cw + cw / 2}" y="${mTh - 12}" font-size="10.5" fill="#666" text-anchor="middle">${col.label}</text>`
    })
    models.forEach((model, mi) => {
      const hex = colorFor(model, mi)
      const rowY = mTh + mi * chh
      const shortName = model.split('/').pop() ?? model
      svg += `<text x="0" y="${rowY + chh / 2 + 4}" font-size="12.5" fill="${hex}" font-weight="600">${shortName}</text>`
      if (mi > 0) svg += `<line class="axis" x1="0" x2="${W}" y1="${rowY}" y2="${rowY}"/>`
      cols.forEach((_col, ci) => {
        const delay = (mi * cols.length + ci) * 45
        const cx = mLh + ci * cw + cw / 2 - 14
        const cy = rowY + chh / 2
        svg += `<circle class="bcell" id="${uid}-bc-${mi}-${ci}" style="--d:${delay}ms;r:0px" cx="${cx}" cy="${cy}" fill="${hex}" fill-opacity="0.88"/>`
        svg += `<text class="hval" id="${uid}-hv-${mi}-${ci}" style="--d:${delay}ms" x="${mLh + ci * cw + cw - 8}" y="${cy + 4}" font-size="11.5" fill="#666" text-anchor="end"></text>`
      })
    })
    svg += `</svg>`

    const wrap = document.createElement('div')
    wrap.className = 'pb-chart'
    const btns = document.createElement('div')
    btns.className = 'pb-chips'
    btns.setAttribute('role', 'group')
    btns.setAttribute('aria-label', 'Choose a metric')
    const svgHost = document.createElement('div')
    svgHost.innerHTML = svg
    const note = document.createElement('div')
    note.className = 'pb-chart-note'
    wrap.appendChild(btns)
    wrap.appendChild(svgHost)
    wrap.appendChild(note)
    host.appendChild(wrap)

    function renderMetric(mk: string) {
      const metric = metrics.find((m) => m.key === mk)!
      const cellVals = models.map((model) => cols.map((col) => metric.value(runsOf(model, col.condition, col.task))))
      const maxV = metric.abs ?? Math.max(1, ...cellVals.flat())
      models.forEach((_, mi) => {
        cols.forEach((_, ci) => {
          const v = cellVals[mi][ci]
          const r = Math.sqrt(Math.max(0, v) / maxV) * rMax
          const circle = wrap.querySelector<SVGCircleElement>(`#${uid}-bc-${mi}-${ci}`)!
          const label = wrap.querySelector<SVGTextElement>(`#${uid}-hv-${mi}-${ci}`)!
          circle.style.r = r.toFixed(1) + 'px'
          label.textContent = metric.fmt(v)
        })
      })
      note.textContent = `circle area = ${metric.label.toLowerCase()} (mean over regens) · area is value-true`
      btns.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String((b as HTMLElement).dataset.k === mk)))
    }

    const buttons: { el: HTMLButtonElement; fn: () => void }[] = []
    for (const m of metrics) {
      const b = document.createElement('button')
      b.className = 'mbtn'
      b.dataset.k = m.key
      b.setAttribute('aria-pressed', 'false')
      b.textContent = m.label
      const fn = () => renderMetric(m.key)
      b.addEventListener('click', fn)
      btns.appendChild(b)
      buttons.push({ el: b, fn })
    }

    renderMetric(opts.metric && metrics.some((m) => m.key === opts.metric) ? opts.metric : metrics[0].key)

    return () => {
      for (const b of buttons) b.el.removeEventListener('click', b.fn)
      host.innerHTML = ''
    }
  },
}
