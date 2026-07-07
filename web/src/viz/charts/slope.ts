import type { ChartModule, ChartOpts, Cleanup } from './types'
import type { ReportData, Run } from '../data'
import { colorFor } from '../palette'
import { cellMean } from '../aggregate'
import { ensureChartStyles } from './styles'

/**
 * Concept 01 — the swing. A slopegraph: the first condition on the left pole,
 * the second on the right, one line per model, y = the mean of the chosen
 * metric. The steepness of each line IS the finding.
 *
 * Generalized from the v7 mockup: no condition names, model names or metrics are
 * hardcoded — the two poles are `data.conditions[0..1]`, the metric defaults to
 * the judge mean when scores are present and falls back to reasoning tokens
 * otherwise, and the y-axis titles itself from that metric. Chips are exclude
 * toggles; endpoints and per-run dots are clickable and report back through
 * `opts.onSelectCell` / `opts.onSelectRun`.
 */

let uidCounter = 0

interface MetricPlan {
  /** Value for a run, or undefined if this run lacks the metric. */
  value: (r: Run) => number | undefined
  /** Human label for the y-axis title. */
  label: string
  /** Top of the y scale. */
  max: number
}

/** Decide which metric the slope plots and how to scale it. */
function planMetric(data: ReportData, opts: ChartOpts): MetricPlan {
  const hasScores = data.runs.some((r) => r.judge)
  const useJudge = opts.metric === 'judge' || (opts.metric === undefined && hasScores)

  if (useJudge) {
    const max = data.rubric?.scale[1] ?? 3
    const lo = data.rubric?.scale[0] ?? 0
    return { value: (r) => r.judge?.mean, label: `mean judge score (${lo}–${max})`, max }
  }

  const key = (opts.metric as keyof Run['metrics']) ?? 'reasoningTokens'
  const label = `mean ${humanizeMetric(key)}`
  // Scale to the largest cell mean across models × the two poles, with headroom.
  const poles = data.conditions.slice(0, 2)
  let max = 0
  for (const model of data.models) {
    for (const condition of poles) {
      const m = cellMean(data.runs, { model, condition }, (r) => r.metrics[key]).mean
      if (m > max) max = m
    }
  }
  return { value: (r) => r.metrics[key], label, max: max > 0 ? max * 1.1 : 1 }
}

/** "reasoningTokens" → "reasoning tokens" etc. */
function humanizeMetric(key: string): string {
  return key.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()
}

function fmtDelta(d: number): string {
  return d > 0.005 ? '+' + d.toFixed(2) : d < -0.005 ? d.toFixed(2) : '±0.00'
}

export const slope: ChartModule = {
  meta: {
    id: 'slope',
    title: 'The swing (slopegraph)',
    requires: (data) =>
      data.conditions.length >= 2
        ? { ok: true }
        : { ok: false, reason: 'needs at least two conditions (the cold/warm poles)' },
  },

  render(host: HTMLElement, data: ReportData, opts: ChartOpts = {}): Cleanup {
    ensureChartStyles(host.ownerDocument)
    const uid = `slope-${(uidCounter += 1)}`
    const plan = planMetric(data, opts)
    const [poleA, poleB] = data.conditions
    const models = data.models

    const W = 760,
      H = 380,
      x0 = 170,
      x1 = 545,
      yTop = 40,
      yBot = 320
    const y = (v: number) => yBot - (Math.max(0, Math.min(v, plan.max)) / plan.max) * (yBot - yTop)

    // Gridlines: a few ticks across the metric range.
    const ticks = 4
    let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Slopegraph of ${plan.label}, ${poleA} versus ${poleB}, per model">`
    for (let i = 0; i < ticks; i++) {
      const v = (plan.max * i) / (ticks - 1)
      svg += `<line class="axis" x1="${x0 - 60}" x2="${x1 + 8}" y1="${y(v)}" y2="${y(v)}"/>`
      svg += `<text x="${x0 - 68}" y="${y(v) + 4}" font-size="11" fill="#9a9a9a" text-anchor="end">${
        plan.max <= 3 ? v.toFixed(v % 1 === 0 ? 0 : 1) : Math.round(v)
      }</text>`
    }
    const midY = (yTop + yBot) / 2
    // Rotated y-axis title, placed to the LEFT of the tick numbers. The ticks are
    // right-anchored at x0-68 (≈102) and can be three digits wide, so the title
    // sits at x=30 to clear them (the mockup's single-digit 0–3 ticks hid this).
    svg += `<text transform="rotate(-90, 30, ${midY})" x="30" y="${midY}" font-size="11" fill="#666" text-anchor="middle" letter-spacing="1.5">${plan.label.toUpperCase()}</text>`
    svg += `<text x="${x0}" y="${H - 14}" font-size="12" fill="#444" text-anchor="middle" letter-spacing="2">${poleA.toUpperCase()}</text>`
    svg += `<text x="${x1}" y="${H - 14}" font-size="12" fill="#444" text-anchor="middle" letter-spacing="2">${poleB.toUpperCase()}</text>`
    svg += `<line class="axis-strong" x1="${x0}" x2="${x0}" y1="${yTop - 8}" y2="${yBot + 8}"/>`
    svg += `<line class="axis-strong" x1="${x1}" x2="${x1}" y1="${yTop - 8}" y2="${yBot + 8}"/>`

    models.forEach((model, mi) => {
      const hex = colorFor(model, mi)
      const meanA = cellMean(data.runs, { model, condition: poleA }, plan.value).mean
      const meanB = cellMean(data.runs, { model, condition: poleB }, plan.value).mean
      const yc = y(meanA),
        yw = y(meanB)
      const delta = meanB - meanA
      const delay = mi * 130
      const shortName = model.split('/').pop() ?? model
      svg += `<g class="mline" id="${uid}-line-${mi}" data-k="${model}" tabindex="0" role="button" style="--d:${delay}ms" aria-label="${shortName}: ${poleA} ${meanA.toFixed(2)}, ${poleB} ${meanB.toFixed(2)}">`

      // Faint per-run pole dots — only runs that HAVE the metric.
      for (const [pole, condition] of [
        [x0, poleA],
        [x1, poleB],
      ] as const) {
        const cellRuns = data.runs.filter((r) => r.model === model && r.condition === condition)
        cellRuns.forEach((r, k) => {
          const v = plan.value(r)
          if (v === undefined) return
          const jx = pole + (((k * 7 + mi * 3) % 13) - 6) * 1.7
          svg += `<circle class="regen-dot" data-run="${r.id}" style="--o:.4;--d:${delay}ms" cx="${jx}" cy="${y(v)}" r="2.6" fill="${hex}" stroke="rgba(0,0,0,0)" stroke-width="10"/>`
        })
      }

      svg += `<line class="slope-line" x1="${x0}" y1="${yc}" x2="${x1}" y2="${yw}" stroke="${hex}" stroke-width="2.5" pathLength="1"/>`
      svg += `<circle class="endpt" data-m="${model}" data-c="${poleA}" cx="${x0}" cy="${yc}" r="5.5" fill="#fff" stroke="${hex}" stroke-width="2.5"/>`
      svg += `<circle class="endpt" data-m="${model}" data-c="${poleB}" cx="${x1}" cy="${yw}" r="5.5" fill="${hex}"/>`
      svg += `<circle class="glowdot" r="3.4" fill="#fff" stroke="${hex}" stroke-width="2"><animateMotion dur="1.9s" repeatCount="indefinite" path="M ${x0} ${yc} L ${x1} ${yw}"/></circle>`
      const ly = yw + 4
      svg += `<text x="${x1 + 16}" y="${ly}" font-size="12.5" fill="${hex}" font-weight="600">${shortName}</text>`
      svg += `<text x="${x1 + 16}" y="${ly + 14}" font-size="11" fill="#777">${fmtDelta(delta)}</text>`
      svg += `</g>`
    })
    svg += `</svg>`

    // Chip row (exclude toggles) + the SVG.
    const chips = document.createElement('div')
    chips.className = 'pb-chips'
    chips.setAttribute('role', 'group')
    chips.setAttribute('aria-label', 'Toggle models')
    for (const model of models) {
      const mi = models.indexOf(model)
      const chip = document.createElement('button')
      chip.className = 'pb-chip'
      chip.dataset.k = model
      chip.setAttribute('aria-pressed', 'true')
      chip.innerHTML = `<span class="pb-dot" style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${colorFor(
        model,
        mi,
      )}"></span> ${model.split('/').pop() ?? model}`
      chips.appendChild(chip)
    }

    const wrap = document.createElement('div')
    wrap.className = 'pb-chart'
    wrap.appendChild(chips)
    const svgHost = document.createElement('div')
    svgHost.innerHTML = svg
    wrap.appendChild(svgHost)
    host.appendChild(wrap)

    // ----- interactions -----
    const included = new Set(models)
    const lineEl = (model: string) => wrap.querySelector<SVGGElement>(`.mline[data-k="${cssEscape(model)}"]`)

    function focusModel(k: string | null) {
      for (const model of models) {
        const g = lineEl(model)
        if (!g) continue
        g.classList.toggle('dim', k !== null && model !== k && included.has(model))
        g.classList.toggle('sel', model === k)
      }
    }
    function applyIncluded() {
      for (const model of models) {
        lineEl(model)?.classList.toggle('off', !included.has(model))
        chips
          .querySelector(`[data-k="${cssEscape(model)}"]`)
          ?.setAttribute('aria-pressed', String(included.has(model)))
      }
    }

    const onChipClick = (e: Event) => {
      const chip = (e.target as HTMLElement).closest<HTMLButtonElement>('.pb-chip')
      if (!chip) return
      const model = chip.dataset.k!
      if (included.has(model)) {
        if (included.size > 1) included.delete(model)
      } else included.add(model)
      applyIncluded()
      focusModel(null)
    }
    chips.addEventListener('click', onChipClick)

    const perLineHandlers: { g: SVGGElement; enter: () => void; leave: () => void; click: (e: Event) => void }[] = []
    for (const model of models) {
      const g = lineEl(model)
      if (!g) continue
      const enter = () => focusModel(model)
      const leave = () => focusModel(null)
      const click = (e: Event) => {
        const target = e.target as Element
        const dot = target.closest('.regen-dot')
        if (dot) {
          opts.onSelectRun?.(dot.getAttribute('data-run')!)
          return
        }
        const ep = target.closest('.endpt')
        if (ep) {
          opts.onSelectCell?.(ep.getAttribute('data-m')!, ep.getAttribute('data-c')!)
        }
      }
      g.addEventListener('mouseenter', enter)
      g.addEventListener('mouseleave', leave)
      g.addEventListener('click', click)
      perLineHandlers.push({ g, enter, leave, click })
    }

    applyIncluded()

    return () => {
      chips.removeEventListener('click', onChipClick)
      for (const h of perLineHandlers) {
        h.g.removeEventListener('mouseenter', h.enter)
        h.g.removeEventListener('mouseleave', h.leave)
        h.g.removeEventListener('click', h.click)
      }
      host.innerHTML = ''
    }
  },
}

/** Minimal CSS.escape shim (model ids contain '/'), for querySelector safety. */
function cssEscape(s: string): string {
  return s.replace(/[^a-zA-Z0-9_-]/g, (ch) => '\\' + ch)
}
