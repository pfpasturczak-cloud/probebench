import type { ChartModule, ChartOpts, Cleanup } from './types'
import type { ReportData, Run } from '../data'
import { colorFor } from '../palette'
import { ensureChartStyles } from './styles'

/**
 * Concept 02 — every run is a dot. A strip plot: one row per (model, condition),
 * every run placed by the chosen metric, so the spread the mean hides is visible.
 * Hover focuses a model; cursor proximity magnifies nearby dots; clicking a dot
 * asks the host to open that run.
 *
 * v7 adds viewBox zoom/pan: wheel zoom-at-cursor (clamped ~0.9–7×), background
 * drag to pan, double-click / buttons to reset, and past ~2.4× each dot labels
 * itself at a constant on-screen size. Generalized from the mockup: rows cover
 * ALL conditions, and the metric comes from `opts.metric` (default reasoning
 * tokens). The first condition reads hollow, the rest filled — preserving the
 * mockup's ○cold/●warm legibility for any condition set.
 */

const W = 800
const ZOOM_MAX = 7
const ZOOM_MIN = 0.9
const LABEL_ZOOM = 2.4

let uidCounter = 0

/** A viewBox rectangle in user (SVG) units. */
export interface ViewBox {
  x: number
  y: number
  w: number
  h: number
}

/**
 * Zoom `vb` by `factor` about the user-space point (sx, sy), keeping that point
 * fixed on screen, clamped to [W/ZOOM_MAX, W/ZOOM_MIN] width and preserving the
 * W:H aspect. Pure — the render wires it to wheel/button events.
 */
export function zoomViewBox(vb: ViewBox, sx: number, sy: number, factor: number, w: number, h: number): ViewBox {
  const nw = Math.min(w / ZOOM_MIN, Math.max(w / ZOOM_MAX, vb.w / factor))
  const f = nw / vb.w
  return {
    x: sx - (sx - vb.x) * f,
    y: sy - (sy - vb.y) * f,
    w: nw,
    h: nw * (h / w),
  }
}

/** Per-dot labels appear once the zoom level reaches LABEL_ZOOM. */
export function labelsVisible(zoomLevel: number): boolean {
  return zoomLevel >= LABEL_ZOOM
}

function humanizeMetric(key: string): string {
  return key.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()
}

export const strip: ChartModule = {
  meta: {
    id: 'strip',
    title: 'Every run (strip plot)',
    requires: (data) =>
      data.runs.length > 0 ? { ok: true } : { ok: false, reason: 'needs at least one run' },
  },

  render(host: HTMLElement, data: ReportData, opts: ChartOpts = {}): Cleanup {
    ensureChartStyles(host.ownerDocument)
    const uid = `strip-${(uidCounter += 1)}`
    const metricKey = (opts.metric as keyof Run['metrics']) ?? 'reasoningTokens'
    const metricLabel = humanizeMetric(metricKey)
    const firstCondition = data.conditions[0]

    // Rows: model × condition, in data order.
    const rows: { model: string; condition: string; mi: number }[] = []
    data.models.forEach((model, mi) => {
      for (const condition of data.conditions) rows.push({ model, condition, mi })
    })

    const rowH = 40,
      mL = 190,
      mR = 30,
      mT = 26
    const H = mT + rows.length * rowH + 34
    const maxV = Math.max(1, ...data.runs.map((r) => r.metrics[metricKey])) * 1.05
    const x = (v: number) => mL + (v / maxV) * (W - mL - mR)

    let svg = `<svg id="${uid}-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Strip plot of ${metricLabel} per run" style="touch-action:none">`

    // x gridlines at rounded intervals
    const gridStep = niceStep(maxV)
    for (let gv = 0; gv <= maxV; gv += gridStep) {
      svg += `<line class="axis" x1="${x(gv)}" x2="${x(gv)}" y1="${mT - 8}" y2="${H - 30}"/>`
      svg += `<text x="${x(gv)}" y="${H - 14}" font-size="10.5" fill="#9a9a9a" text-anchor="middle">${Math.round(gv)}</text>`
    }

    let labelStr = ''
    rows.forEach((row, i) => {
      const cy = mT + i * rowH + rowH / 2
      const hex = colorFor(row.model, row.mi)
      const shortName = row.model.split('/').pop() ?? row.model
      // Model name once, on its first condition row.
      if (row.condition === data.conditions[0]) {
        svg += `<text x="0" y="${cy + 8}" font-size="12.5" fill="${hex}" font-weight="600">${shortName}</text>`
      }
      svg += `<text x="${mL - 14}" y="${cy + 4}" font-size="10.5" fill="#9a9a9a" text-anchor="end">${row.condition}</text>`
      svg += `<line class="axis" x1="${mL}" x2="${W - mR}" y1="${cy}" y2="${cy}"/>`
      const cellRuns = data.runs.filter((r) => r.model === row.model && r.condition === row.condition)
      cellRuns.forEach((r, k) => {
        const jitter = (((k * 37) % 15) - 7) * 0.9
        const filled = row.condition !== firstCondition
        const fill = filled ? hex : '#ffffff'
        const delay = i * 60 + (k % 10) * 28
        const cx = x(r.metrics[metricKey])
        const cyy = cy + jitter
        svg += `<circle class="swarm-dot" data-run="${r.id}" data-m="${r.model}" style="--d:${delay}ms" cx="${cx}" cy="${cyy}" r="4.5" fill="${fill}" stroke="${hex}" stroke-width="1.6" tabindex="0" role="button" aria-label="${shortName} ${row.condition} ${r.task} regen ${r.regen}: ${r.metrics[metricKey]} ${metricLabel}"/>`
        const task = r.task.length > 6 ? r.task.slice(0, 6) : r.task
        labelStr += `<text class="sdot-label" data-cx="${cx}" data-cy="${cyy}" fill="#666" style="display:none;pointer-events:none">${task}·r${r.regen} · ${r.metrics[metricKey]}</text>`
      })
    })
    svg += labelStr
    svg += `</svg>`

    const wrap = document.createElement('div')
    wrap.className = 'pb-chart'
    const ctl = document.createElement('div')
    ctl.className = 'pb-chips'
    ctl.setAttribute('role', 'group')
    ctl.setAttribute('aria-label', 'Zoom controls')
    const svgHost = document.createElement('div')
    svgHost.innerHTML = svg
    wrap.appendChild(ctl)
    wrap.appendChild(svgHost)
    host.appendChild(wrap)

    const svgEl = wrap.querySelector<SVGSVGElement>(`#${uid}-svg`)!
    const dots = [...svgEl.querySelectorAll<SVGCircleElement>('.swarm-dot')]
    const dotLabels = [...svgEl.querySelectorAll<SVGTextElement>('.sdot-label')]

    // ----- view state + zoom/pan -----
    let vb: ViewBox = { x: 0, y: 0, w: W, h: H }
    let pan: { px: number; py: number; x0: number; y0: number } | null = null

    function applyView() {
      svgEl.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`)
      const zoom = W / vb.w
      const k = vb.w / W
      const show = labelsVisible(zoom)
      for (const t of dotLabels) {
        t.style.display = show ? '' : 'none'
        if (show) {
          t.setAttribute('font-size', (10.5 * k).toFixed(2))
          t.setAttribute('x', (Number(t.dataset.cx) + 8 * k).toFixed(1))
          t.setAttribute('y', (Number(t.dataset.cy) + 3.5 * k).toFixed(1))
        }
      }
    }
    function clampInto(next: ViewBox): ViewBox {
      return {
        ...next,
        x: Math.min(W, Math.max(-W / 2, next.x)),
        y: Math.min(H, Math.max(-H / 2, next.y)),
      }
    }
    function svgPoint(e: { clientX: number; clientY: number }): { x: number; y: number } {
      const ctm = svgEl.getScreenCTM()
      if (!ctm) return { x: vb.x + vb.w / 2, y: vb.y + vb.h / 2 }
      const inv = ctm.inverse()
      return { x: e.clientX * inv.a + e.clientY * inv.c + inv.e, y: e.clientX * inv.b + e.clientY * inv.d + inv.f }
    }
    function reset() {
      vb = { x: 0, y: 0, w: W, h: H }
      applyView()
    }

    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const p = svgPoint(e)
      vb = clampInto(zoomViewBox(vb, p.x, p.y, Math.exp(-e.deltaY * 0.0016), W, H))
      applyView()
    }
    const onPointerDown = (e: PointerEvent) => {
      if ((e.target as Element).closest('.swarm-dot')) return
      pan = { px: e.clientX, py: e.clientY, x0: vb.x, y0: vb.y }
      svgEl.setPointerCapture?.(e.pointerId)
    }
    const endPan = () => {
      pan = null
    }
    const onDblClick = () => reset()

    let raf: number | null = null
    const onPointerMove = (e: PointerEvent) => {
      if (pan) {
        const rect = svgEl.getBoundingClientRect()
        const upp = vb.w / (rect.width || W)
        vb = clampInto({ ...vb, x: pan.x0 - (e.clientX - pan.px) * upp, y: pan.y0 - (e.clientY - pan.py) * upp })
        applyView()
        return
      }
      if (opts.reducedMotion || raf) return
      raf = requestAnimationFrame(() => {
        raf = null
        const p = svgPoint(e)
        const k = vb.w / W
        const thr = 26 * k,
          grow = 6.5 * Math.max(k, 0.45)
        for (const d of dots) {
          const dx = d.cx.baseVal.value - p.x,
            dy = d.cy.baseVal.value - p.y
          d.style.r = dx * dx + dy * dy < thr * thr ? grow.toFixed(2) + 'px' : ''
        }
      })
    }

    const onMouseOver = (e: MouseEvent) => {
      const d = (e.target as Element).closest<SVGElement>('.swarm-dot')
      if (!d) return
      dots.forEach((o) => o.classList.toggle('faded', o.dataset.m !== d.dataset.m))
    }
    const onMouseOut = (e: MouseEvent) => {
      if ((e.target as Element).closest('.swarm-dot')) dots.forEach((o) => o.classList.remove('faded'))
    }
    const onMouseLeave = () => dots.forEach((d) => (d.style.r = ''))
    const onClick = (e: MouseEvent) => {
      const d = (e.target as Element).closest<SVGElement>('.swarm-dot')
      if (d) opts.onSelectRun?.(d.getAttribute('data-run')!)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      const d = (e.target as Element).closest<SVGElement>('.swarm-dot')
      if (d && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault()
        opts.onSelectRun?.(d.getAttribute('data-run')!)
      }
    }

    svgEl.addEventListener('wheel', onWheel, { passive: false })
    svgEl.addEventListener('pointerdown', onPointerDown)
    svgEl.addEventListener('pointerup', endPan)
    svgEl.addEventListener('pointercancel', endPan)
    svgEl.addEventListener('dblclick', onDblClick)
    svgEl.addEventListener('pointermove', onPointerMove)
    svgEl.addEventListener('mouseover', onMouseOver)
    svgEl.addEventListener('mouseout', onMouseOut)
    svgEl.addEventListener('mouseleave', onMouseLeave)
    svgEl.addEventListener('click', onClick)
    svgEl.addEventListener('keydown', onKeyDown)

    // Zoom buttons.
    const buttons: { el: HTMLButtonElement; fn: () => void }[] = []
    for (const [lbl, factor] of [
      ['−', 1 / 1.45],
      ['+', 1.45],
      ['reset', 0],
    ] as const) {
      const b = document.createElement('button')
      b.className = 'pb-chip'
      b.textContent = lbl
      b.setAttribute('aria-label', `zoom ${lbl}`)
      if (lbl === '−') b.style.marginLeft = 'auto'
      const fn =
        factor === 0
          ? reset
          : () => {
              vb = clampInto(zoomViewBox(vb, vb.x + vb.w / 2, vb.y + vb.h / 2, factor, W, H))
              applyView()
            }
      b.addEventListener('click', fn)
      ctl.appendChild(b)
      buttons.push({ el: b, fn })
    }

    applyView()

    return () => {
      if (raf) cancelAnimationFrame(raf)
      svgEl.removeEventListener('wheel', onWheel)
      svgEl.removeEventListener('pointerdown', onPointerDown)
      svgEl.removeEventListener('pointerup', endPan)
      svgEl.removeEventListener('pointercancel', endPan)
      svgEl.removeEventListener('dblclick', onDblClick)
      svgEl.removeEventListener('pointermove', onPointerMove)
      svgEl.removeEventListener('mouseover', onMouseOver)
      svgEl.removeEventListener('mouseout', onMouseOut)
      svgEl.removeEventListener('mouseleave', onMouseLeave)
      svgEl.removeEventListener('click', onClick)
      svgEl.removeEventListener('keydown', onKeyDown)
      for (const b of buttons) b.el.removeEventListener('click', b.fn)
      host.innerHTML = ''
    }
  },
}

/** A round-ish gridline step (~5 lines across the range). */
function niceStep(max: number): number {
  const raw = max / 5
  const mag = Math.pow(10, Math.floor(Math.log10(raw)))
  const norm = raw / mag
  const step = norm >= 5 ? 5 : norm >= 2 ? 2 : 1
  return step * mag
}
