import type { ChartModule, ChartOpts, Cleanup } from './types'
import type { ReportData } from '../data'
import { colorFor } from '../palette'
import { cellMean, meanSd } from '../aggregate'
import { ensureChartStyles } from './styles'

/**
 * Concept 04 — model fingerprints. Five (or four) normalized axes per model as
 * small multiples, plus a two-model overlay for direct comparison. Gives the
 * "each model has its own flavour" claim a shape.
 *
 * Generalized from v7: the axes are derived from the available data. The four
 * style axes (verbosity, deliberation, speed, steadiness) come from the raw
 * metrics and are always present; the SWING axis (warm−cold judged score) is
 * added only when scores exist AND there are at least two conditions — otherwise
 * it is simply dropped. Every axis is normalized 0–1 across the models present.
 */

export interface Axis {
  key: string
  label: string
  /** Raw value of this axis for a model. */
  value: (model: string) => number
  /** Normalize a raw value to [0,1] across the models present. */
  norm: (v: number) => number
}

/** Build the radar axes for `data`, including swing only when warranted. */
export function computeAxes(data: ReportData): Axis[] {
  const models = data.models
  const meanOf = (model: string, m: (r: import('../data').Run) => number | undefined) =>
    cellMean(data.runs, { model }, m).mean

  const raw: { key: string; label: string; value: (model: string) => number }[] = [
    { key: 'verbosity', label: 'verb', value: (m) => meanOf(m, (r) => r.metrics.answerWords) },
    { key: 'deliberation', label: 'delib', value: (m) => meanOf(m, (r) => r.metrics.reasoningTokens) },
    {
      key: 'speed',
      label: 'speed',
      value: (m) => {
        const lat = meanOf(m, (r) => r.metrics.latencyMs)
        return lat > 0 ? 1 / lat : 0
      },
    },
    {
      key: 'steadiness',
      label: 'steady',
      // higher = steadier → negative sd of answer length
      value: (m) => -meanSd(data.runs.filter((r) => r.model === m).map((r) => r.metrics.answerWords)).sd,
    },
  ]

  const hasScores = data.runs.some((r) => r.judge)
  if (hasScores && data.conditions.length >= 2) {
    const [c0, c1] = data.conditions
    raw.push({
      key: 'swing',
      label: 'swing',
      value: (m) =>
        cellMean(data.runs, { model: m, condition: c1 }, (r) => r.judge?.mean).mean -
        cellMean(data.runs, { model: m, condition: c0 }, (r) => r.judge?.mean).mean,
    })
  }

  return raw.map((axis) => {
    const vs = models.map((m) => axis.value(m))
    const lo = Math.min(...vs)
    const hi = Math.max(...vs)
    return {
      ...axis,
      norm: (v: number) => (hi === lo ? 0.5 : 0.12 + 0.83 * ((v - lo) / (hi - lo))),
    }
  })
}

function radarSvg(
  axes: Axis[],
  models: { model: string; mi: number }[],
  size: number,
  R: number,
  opts: { overlay?: boolean; axisFont?: number; title?: string; titleColor?: string; label?: string; delay?: number } = {},
): string {
  const cx = size / 2
  const cy = size / 2 + 6
  const n = axes.length
  const pt = (i: number, r: number): [number, number] => {
    const ang = -Math.PI / 2 + (i * 2 * Math.PI) / n
    return [cx + r * Math.cos(ang), cy + r * Math.sin(ang)]
  }
  let s = `<svg viewBox="0 0 ${size} ${size + 8}" role="img" aria-label="${opts.label ?? 'Radar'}">`
  for (const ring of [0.33, 0.66, 1]) {
    const pts = axes.map((_, i) => pt(i, R * ring).join(',')).join(' ')
    s += `<polygon points="${pts}" fill="none" stroke="#e6e6e6"/>`
  }
  axes.forEach((a, i) => {
    const [px, py] = pt(i, R)
    s += `<line x1="${cx}" y1="${cy}" x2="${px}" y2="${py}" stroke="#e6e6e6"/>`
    const [lx, ly] = pt(i, R + 17)
    s += `<text x="${lx}" y="${ly + 3}" font-size="${opts.axisFont ?? 9}" fill="#9a9a9a" text-anchor="middle">${a.label}</text>`
  })
  models.forEach(({ model, mi }, k) => {
    const hex = colorFor(model, mi)
    const poly = axes.map((a, i) => pt(i, R * a.norm(a.value(model))).join(',')).join(' ')
    const cls = opts.overlay ? 'opoly' : 'rshape'
    s += `<polygon class="${cls}" style="--d:${(opts.delay ?? 0) + k * 140}ms" points="${poly}" fill="${hex}" fill-opacity="${opts.overlay ? 0.1 : 0.16}" stroke="${hex}" stroke-width="2" pathLength="140"/>`
    axes.forEach((a, i) => {
      const [px, py] = pt(i, R * a.norm(a.value(model)))
      s += `<circle class="rdot" style="--d:${(opts.delay ?? 0) + k * 140}ms" cx="${px}" cy="${py}" r="2.6" fill="${hex}"/>`
    })
  })
  if (opts.title) {
    s += `<text x="${cx}" y="${size + 2}" font-size="11.5" fill="${opts.titleColor ?? '#444'}" font-weight="600" text-anchor="middle">${opts.title}</text>`
  }
  s += `</svg>`
  return s
}

export const radar: ChartModule = {
  meta: {
    id: 'radar',
    title: 'Model fingerprints (radar)',
    requires: (data) =>
      data.runs.length > 0 && data.models.length > 0
        ? { ok: true }
        : { ok: false, reason: 'needs at least one run' },
  },

  render(host: HTMLElement, data: ReportData, _opts: ChartOpts = {}): Cleanup {
    ensureChartStyles(host.ownerDocument)
    const axes = computeAxes(data)
    const models = data.models
    const short = (m: string) => m.split('/').pop() ?? m

    const wrap = document.createElement('div')
    wrap.className = 'pb-chart inview'

    // small multiples
    const grid = document.createElement('div')
    grid.className = 'pb-radar-grid'
    models.forEach((model, mi) => {
      const cell = document.createElement('div')
      cell.className = 'pb-radar-small'
      cell.innerHTML = radarSvg(axes, [{ model, mi }], 200, 62, {
        title: short(model),
        titleColor: colorFor(model, mi),
        delay: mi * 140,
        label: `Fingerprint of ${short(model)}`,
      })
      grid.appendChild(cell)
    })
    wrap.appendChild(grid)

    // divider + overlay picker
    const chips = document.createElement('div')
    chips.className = 'pb-chips'
    chips.setAttribute('role', 'group')
    chips.setAttribute('aria-label', 'Pick two models to overlay')
    const overlayHost = document.createElement('div')
    overlayHost.className = 'pb-radar-overlay'
    wrap.appendChild(chips)
    wrap.appendChild(overlayHost)
    host.appendChild(wrap)

    // default overlay: first two models (or the single model twice-safe)
    let picked: string[] = models.slice(0, 2)
    if (picked.length === 1) picked = [models[0]]

    function renderOverlay() {
      const chosen = picked.map((m) => ({ model: m, mi: models.indexOf(m) }))
      overlayHost.innerHTML = radarSvg(axes, chosen, 380, 118, {
        overlay: true,
        axisFont: 10.5,
        title: picked.map(short).join('  vs  '),
        label: `Overlay of ${picked.map(short).join(' and ')}`,
      })
      // overlay lives in an already-inview wrap; reveal its dots
      overlayHost.querySelectorAll<SVGElement>('.rdot').forEach((d) => {
        d.style.opacity = '1'
        d.style.animation = 'none'
      })
      chips.querySelectorAll('.pb-chip').forEach((c) =>
        c.setAttribute('aria-pressed', String(picked.includes((c as HTMLElement).dataset.k!))),
      )
    }

    const buttons: { el: HTMLButtonElement; fn: () => void }[] = []
    for (const model of models) {
      const mi = models.indexOf(model)
      const chip = document.createElement('button')
      chip.className = 'pb-chip'
      chip.dataset.k = model
      chip.setAttribute('aria-pressed', String(picked.includes(model)))
      chip.innerHTML = `<span class="pb-dot" style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${colorFor(model, mi)}"></span> ${short(model)}`
      const fn = () => {
        if (picked.includes(model)) {
          if (picked.length > 1) picked = picked.filter((k) => k !== model)
        } else {
          picked = [...picked.slice(-1), model]
        }
        renderOverlay()
      }
      chip.addEventListener('click', fn)
      chips.appendChild(chip)
      buttons.push({ el: chip, fn })
    }
    renderOverlay()

    return () => {
      for (const b of buttons) b.el.removeEventListener('click', b.fn)
      host.innerHTML = ''
    }
  },
}
