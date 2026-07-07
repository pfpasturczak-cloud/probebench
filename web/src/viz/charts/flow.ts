import type { ChartModule, ChartOpts, Cleanup } from './types'
import type { ReportData } from '../data'
import { brightFor } from '../palette'
import { ensureChartStyles } from './styles'

/**
 * Concept 06 — the flow (the poster hero). Every run travels left→right: from its
 * (model, condition) on the left to the judged score band it landed in on the
 * right, ribbon thickness = run count. The one-image version of the study.
 *
 * Generalized from v7: score bands come from `rubric.scale` (any range), the left
 * column is model × ALL conditions, and condition intensity is derived from the
 * condition's index (first muted → last brightest). Requires scores. v7 adds a ↻
 * replay control and group isolation (hovering a model name or a condition label
 * isolates that whole group of ribbons and replays their draw-in).
 */

let uidCounter = 0

export const flow: ChartModule = {
  meta: {
    id: 'flow',
    title: 'Where the runs went (flow)',
    requires: (data) =>
      data.runs.some((r) => r.judge)
        ? { ok: true }
        : { ok: false, reason: 'needs scores.json — run judging first' },
  },

  render(host: HTMLElement, data: ReportData, opts: ChartOpts = {}): Cleanup {
    ensureChartStyles(host.ownerDocument)
    const uid = `flow-${(uidCounter += 1)}`
    const models = data.models
    const conditions = data.conditions
    const [lo, hi] = data.rubric?.scale ?? [0, 3]
    const bandCount = Math.max(1, Math.round(hi - lo) + 1)
    const bandLabel = (b: number) => {
      const anchor = data.rubric?.anchors?.[String(lo + b)]
      return anchor ? `${lo + b} · ${anchor}` : String(lo + b)
    }

    // counts[model|condition][band] = run count
    const key = (m: string, c: string) => `${m}|${c}`
    const counts = new Map<string, number[]>()
    for (const m of models) for (const c of conditions) counts.set(key(m, c), new Array(bandCount).fill(0))
    for (const r of data.runs) {
      if (!r.judge) continue
      const band = Math.max(0, Math.min(bandCount - 1, Math.round(r.judge.mean - lo)))
      const arr = counts.get(key(r.model, r.condition))
      if (arr) arr[band]++
    }

    const W = 860,
      H = 470,
      xL = 200,
      xR = 640,
      unit = 3.4,
      gapNode = 10,
      gapModel = 20

    // left column: model blocks, conditions stacked
    let yCur = 46
    const leftPos = new Map<string, { y: number; h: number }>()
    for (const m of models) {
      for (const c of conditions) {
        leftPos.set(key(m, c), { y: yCur, h: 10 * unit })
        yCur += 10 * unit + gapNode
      }
      yCur += gapModel
    }
    // right column: score bands
    const bandTotals = Array.from({ length: bandCount }, (_, b) =>
      [...counts.values()].reduce((s, arr) => s + arr[b], 0),
    )
    const rightH = bandTotals.reduce((a, b) => a + b, 0) * unit + (bandCount - 1) * 26
    let yB = 46 + Math.max(0, (yCur - 46 - rightH) / 2)
    const bandPos = bandTotals.map((t) => {
      const p = { y: yB, h: Math.max(t * unit, 2) }
      yB += Math.max(t * unit, 2) + 26
      return p
    })

    // condition intensity: first muted → last brightest
    const condOpacity = (ci: number) => (conditions.length <= 1 ? 0.7 : 0.32 + 0.48 * (ci / (conditions.length - 1)))

    let svg = `<svg id="${uid}-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Flow of runs from model and condition to judged score">`
    const srcOff = new Map<string, number>()
    const dstOff = new Array(bandCount).fill(0)
    let ribbonIdx = 0
    models.forEach((m, mi) => {
      conditions.forEach((c, ci) => {
        const k = key(m, c)
        srcOff.set(k, 0)
        const bright = brightFor(m, mi)
        for (let b = 0; b < bandCount; b++) {
          const n = counts.get(k)![b]
          if (!n) continue
          const w = n * unit
          const y1 = leftPos.get(k)!.y + srcOff.get(k)! + w / 2
          const y2 = bandPos[b].y + dstOff[b] * unit + w / 2
          srcOff.set(k, srcOff.get(k)! + w)
          dstOff[b] += n
          const midX = (xL + xR) / 2
          svg += `<path class="flow-ribbon" style="--d:${ribbonIdx * 90}ms" d="M ${xL} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${xR} ${y2}" stroke="${bright}" stroke-width="${w}" stroke-opacity="${condOpacity(ci)}" pathLength="1" data-m="${m}" data-c="${c}"><title>${m.split('/').pop()} · ${c} → ${bandLabel(b)} — ${n} run${n > 1 ? 's' : ''}</title></path>`
          ribbonIdx++
        }
      })
    })
    // left labels (isolation handles)
    models.forEach((m, mi) => {
      const bright = brightFor(m, mi)
      const topY = leftPos.get(key(m, conditions[0]))!.y
      svg += `<text class="flow-label" data-iso="m:${m}" style="--d:0ms" x="${xL - 14}" y="${topY + 12}" font-size="13" fill="${bright}" font-weight="600" text-anchor="end">${m.split('/').pop()}</text>`
      conditions.forEach((c, ci) => {
        const p = leftPos.get(key(m, c))!
        svg += `<text class="flow-label" data-iso="c:${c}" style="--d:120ms" x="${xL - 14}" y="${p.y + p.h / 2 + 16}" font-size="10" fill="#8f8f98" text-anchor="end">${c}</text>`
        svg += `<rect x="${xL - 4}" y="${p.y}" width="4" height="${p.h}" fill="${bright}" opacity="${condOpacity(ci)}"/>`
      })
    })
    // right labels
    bandPos.forEach((p, b) => {
      svg += `<rect x="${xR}" y="${p.y}" width="4" height="${p.h}" fill="#e8e8ee" opacity="0.7"/>`
      svg += `<text class="flow-label" style="--d:240ms" x="${xR + 16}" y="${p.y + p.h / 2 + 4}" font-size="12" fill="#e8e8ee">${bandLabel(b)}</text>`
      svg += `<text class="flow-label" style="--d:300ms" x="${xR + 16}" y="${p.y + p.h / 2 + 20}" font-size="10.5" fill="#8f8f98">${bandTotals[b]} run${bandTotals[b] === 1 ? '' : 's'}</text>`
    })
    svg += `</svg>`

    const wrap = document.createElement('div')
    wrap.className = 'pb-chart pb-flow inview'
    const ctl = document.createElement('div')
    ctl.className = 'pb-chips'
    const svgHost = document.createElement('div')
    svgHost.innerHTML = svg
    wrap.appendChild(ctl)
    wrap.appendChild(svgHost)
    host.appendChild(wrap)

    const svgEl = wrap.querySelector<SVGSVGElement>(`#${uid}-svg`)!
    const ribbons = [...svgEl.querySelectorAll<SVGPathElement>('.flow-ribbon')]
    const reduced = opts.reducedMotion ?? false

    function redraw(r: SVGPathElement) {
      r.style.animation = 'none'
      void r.getBoundingClientRect()
      r.style.animation = ''
    }
    function isolate(pred: (r: SVGPathElement) => boolean) {
      for (const o of ribbons) {
        const hit = pred(o)
        o.classList.toggle('faded', !hit)
        if (hit && !reduced) redraw(o)
      }
    }
    const clearIso = () => ribbons.forEach((o) => o.classList.remove('faded'))

    const onOver = (e: MouseEvent) => {
      const label = (e.target as Element).closest<SVGElement>('[data-iso]')
      if (label) {
        const [kind, val] = label.dataset.iso!.split(':')
        isolate((o) => (kind === 'm' ? o.dataset.m === val : o.dataset.c === val))
        return
      }
      const p = (e.target as Element).closest<SVGPathElement>('.flow-ribbon')
      if (p) ribbons.forEach((o) => o.classList.toggle('faded', o !== p))
    }
    const onOut = (e: MouseEvent) => {
      if ((e.target as Element).closest('.flow-ribbon') || (e.target as Element).closest('[data-iso]')) clearIso()
    }
    svgEl.addEventListener('mouseover', onOver)
    svgEl.addEventListener('mouseout', onOut)

    // replay: re-trigger the draw-in
    const replay = document.createElement('button')
    replay.className = 'pb-chip'
    replay.textContent = '↻ replay'
    const onReplay = () => {
      wrap.classList.remove('inview')
      void wrap.offsetWidth
      wrap.classList.add('inview')
    }
    replay.addEventListener('click', onReplay)
    ctl.appendChild(replay)

    return () => {
      svgEl.removeEventListener('mouseover', onOver)
      svgEl.removeEventListener('mouseout', onOut)
      replay.removeEventListener('click', onReplay)
      host.innerHTML = ''
    }
  },
}
