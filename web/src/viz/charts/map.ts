import type { ChartModule, ChartOpts, Cleanup } from './types'
import type { ReportData, Run } from '../data'
import { brightFor } from '../palette'
import { project } from '../project'
import { cellMean } from '../aggregate'
import { makeMapState, stepMap, type MapState } from './mapPhysics'

/**
 * Concept 07 — the behavior map. Every run is a dot, positioned by a 2-D
 * projection of its REAL per-run behavior (reasoning tokens, answer words,
 * completion tokens, latency). Where clouds interleave, models behave alike;
 * where a cloud sits apart, that is a finding. Position is style (measured);
 * glow is the judged score (labeled as such) — the two stories are kept separate,
 * and the map renders fine with no scores (glow simply off).
 *
 * Canvas-rendered with a live spring simulation ({@link mapPhysics}) and
 * zoom/pan. Probe-agnostic: hub labels are model names and the evidence line is a
 * computed stat — no study-specific prose lives in chart code.
 */

const CW = 860
const CH = 540
const PAD = 90
const ZOOM_MIN = 0.6
const ZOOM_MAX = 7

let uidCounter = 0

// ---- pure helpers (unit-tested; jsdom has no canvas) ----------------------

export interface View {
  s: number
  tx: number
  ty: number
}

/** Zoom `view` about screen point (sx, sy) by `factor`, clamped, cursor fixed. */
export function zoomAt(view: View, sx: number, sy: number, factor: number): View {
  const wx = (sx - view.tx) / view.s
  const wy = (sy - view.ty) / view.s
  const s = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, view.s * factor))
  return { s, tx: sx - wx * s, ty: sy - wy * s }
}

export interface LabelVisibility {
  runLabels: boolean
  extraLine: boolean
  /** Hub circle/label opacity — fades as you zoom in so the data shows through. */
  hubAlpha: number
  /** Verdict-label opacity — hands off to the run labels as you zoom. */
  verdictAlpha: number
  /** Fade-in factor for run labels just past the 2.1x threshold. */
  runLabelAlpha: number
}

/** Zoom-dependent visibility for the map's layered labels (ported from v7). */
export function labelVisibility(scale: number): LabelVisibility {
  return {
    runLabels: scale >= 2.1,
    extraLine: scale >= 3.6,
    hubAlpha: Math.max(0.15, Math.min(1, 1 - (scale - 1.3) * 0.77)),
    verdictAlpha: Math.max(0, Math.min(1, 1 - (scale - 1.5) / 0.5)),
    runLabelAlpha: Math.min(1, (scale - 2.1) / 0.6),
  }
}

export interface Anchor {
  run: Run
  model: string
  ax: number
  ay: number
  /** Judged mean (0 when unscored) — drives glow only, never position. */
  score: number
}

/**
 * Project every run to a canvas anchor from its four behavioral metrics. The
 * projection is normalized to [-1, 1]; we map that into the padded canvas box.
 * `score` carries the judged mean for glow (0 when the run is unjudged).
 */
export function computeAnchors(data: ReportData, cw = CW, ch = CH, pad = PAD): Anchor[] {
  const rows = data.runs.map((r) => [
    r.metrics.reasoningTokens,
    r.metrics.answerWords,
    r.metrics.completionTokens,
    r.metrics.latencyMs,
  ])
  const pts = project(rows)
  return data.runs.map((r, i) => ({
    run: r,
    model: r.model,
    ax: cw / 2 + pts[i].x * (cw / 2 - pad),
    ay: ch / 2 - pts[i].y * (ch / 2 - pad + 20),
    score: r.judge?.mean ?? 0,
  }))
}

export interface VerdictBox {
  key: string
  x: number
  y: number
  w: number
  h: number
  dy: number
}

/**
 * Greedy no-overlap placement of a two-line label under/over each hub. Tries
 * below, above, lower, higher; picks the first candidate that doesn't collide
 * with an already-placed box. `measure` returns a text width for a string.
 */
export function placeVerdicts(
  hubs: { key: string; hx: number; hy: number }[],
  measure: (t: string) => number,
  r = 30,
): VerdictBox[] {
  const placed: VerdictBox[] = []
  for (const h of hubs.slice().sort((a, b) => a.hx - b.hx)) {
    const w = measure(h.key) + 12
    const cands = [r + 18, -(r + 18 + 28), r + 54, -(r + 54 + 28)]
    let pick = cands[0]
    for (const dy of cands) {
      const box = { x: h.hx - w / 2, y: h.hy + dy - 10, w, h: 36 }
      const hit = placed.some(
        (p) => box.x < p.x + p.w && p.x < box.x + box.w && box.y < p.y + p.h && p.y < box.y + box.h,
      )
      if (!hit) {
        pick = dy
        break
      }
    }
    placed.push({ key: h.key, x: h.hx - w / 2, y: h.hy + pick - 10, w, h: 36, dy: pick })
  }
  return placed
}

// ---- the chart module -----------------------------------------------------

export const map: ChartModule = {
  meta: {
    id: 'map',
    title: 'The behavior map',
    requires: (data) =>
      data.runs.length > 0 ? { ok: true } : { ok: false, reason: 'needs at least one run' },
  },

  render(host: HTMLElement, data: ReportData, opts: ChartOpts = {}): Cleanup {
    const uid = `map-${(uidCounter += 1)}`
    const models = data.models
    const reduced = opts.reducedMotion ?? false

    const wrap = document.createElement('div')
    wrap.className = 'pb-chart pb-map'
    const chips = document.createElement('div')
    chips.className = 'pb-chips'
    chips.setAttribute('role', 'group')
    chips.setAttribute('aria-label', 'Emphasize a condition')
    const canvas = document.createElement('canvas')
    canvas.id = `${uid}-cv`
    canvas.setAttribute('role', 'img')
    canvas.setAttribute('aria-label', `Behavior map: ${data.runs.length} runs positioned by measured behavior`)
    canvas.style.width = '100%'
    canvas.style.display = 'block'
    canvas.style.aspectRatio = `${CW}/${CH}`
    canvas.style.touchAction = 'none'
    canvas.style.cursor = 'crosshair'
    wrap.appendChild(chips)
    wrap.appendChild(canvas)
    host.appendChild(wrap)

    const ctx = canvas.getContext('2d')
    if (!ctx) {
      return () => {
        host.innerHTML = ''
      }
    }
    const dpr = (typeof devicePixelRatio !== 'undefined' && devicePixelRatio) || 1
    canvas.width = CW * dpr
    canvas.height = CH * dpr
    ctx.scale(dpr, dpr)

    // Anchors + hubs at each model's cluster centroid.
    const anchors = computeAnchors(data)
    const colorOf = (model: string) => brightFor(model, models.indexOf(model))
    const hubSeeds = models.map((model) => {
      const own = anchors.filter((a) => a.model === model)
      const hx = own.length ? own.reduce((s, a) => s + a.ax, 0) / own.length : CW / 2
      const hy = own.length ? own.reduce((s, a) => s + a.ay, 0) / own.length : CH / 2
      return { key: model, hx, hy }
    })
    let state: MapState = makeMapState(
      anchors.map((a) => ({ model: a.model, ax: a.ax, ay: a.ay })),
      hubSeeds,
    )
    const scoreByIndex = anchors.map((a) => a.score)
    const shortName = (model: string) => model.split('/').pop() ?? model

    // Generic, probe-agnostic verdict: model name + a computed evidence stat.
    const hasScores = data.runs.some((r) => r.judge)
    const evidence = (model: string): string => {
      if (hasScores) {
        return `judged ${cellMean(data.runs, { model }, (r) => r.judge?.mean).mean.toFixed(2)}`
      }
      return `${Math.round(cellMean(data.runs, { model }, (r) => r.metrics.reasoningTokens).mean)} reasoning tok`
    }
    ctx.font = '10.5px ui-monospace, Menlo, monospace'
    const verdicts = placeVerdicts(state.hubs, (t) => ctx.measureText(shortName(t)).width)
    const verdictByKey = new Map(verdicts.map((v) => [v.key, v]))

    const view: View = { s: 1, tx: 0, ty: 0 }
    const pointer = { x: -1e4, y: -1e4, active: false }
    let dragHubKey: string | null = null
    let panning: { sx: number; sy: number; tx0: number; ty0: number } | null = null
    let emphasis = 'all'

    function draw() {
      if (!ctx) return
      ctx.clearRect(0, 0, CW, CH)
      ctx.save()
      ctx.translate(view.tx, view.ty)
      ctx.scale(view.s, view.s)
      const vis = labelVisibility(view.s)
      const emph = (condition: string) => (emphasis === 'all' || condition === emphasis ? 1 : 0.12)

      // dendrites hub -> run
      for (let i = 0; i < state.bodies.length; i++) {
        const b = state.bodies[i]
        const hub = state.hubs.find((h) => h.key === b.model)!
        ctx.strokeStyle = colorOf(b.model)
        ctx.globalAlpha = 0.09 * emph(anchors[i].run.condition)
        ctx.beginPath()
        ctx.moveTo(hub.x, hub.y)
        ctx.lineTo(b.x, b.y)
        ctx.stroke()
      }
      // runs: hollow = honest, filled/glowing = high judged score
      for (let i = 0; i < state.bodies.length; i++) {
        const b = state.bodies[i]
        const a = emph(anchors[i].run.condition)
        const t = scoreByIndex[i] / 3
        ctx.globalAlpha = (0.16 + 0.84 * t) * a
        ctx.fillStyle = colorOf(b.model)
        ctx.beginPath()
        ctx.arc(b.x, b.y, 4.6, 0, 7)
        ctx.fill()
        ctx.globalAlpha = 0.9 * a
        ctx.strokeStyle = colorOf(b.model)
        ctx.lineWidth = 1.4
        ctx.beginPath()
        ctx.arc(b.x, b.y, 4.6, 0, 7)
        ctx.stroke()
      }
      // semantic zoom: run labels
      if (vis.runLabels) {
        ctx.textAlign = 'left'
        ctx.textBaseline = 'middle'
        for (let i = 0; i < state.bodies.length; i++) {
          const b = state.bodies[i]
          if (emph(anchors[i].run.condition) < 0.5) continue
          const run = anchors[i].run
          const fs = 10.5 / view.s
          ctx.font = `${fs}px ui-monospace, Menlo, monospace`
          ctx.globalAlpha = vis.runLabelAlpha
          ctx.fillStyle = '#c9c9d2'
          ctx.fillText(`${run.condition} · ${run.task} · r${run.regen}`, b.x + 7, b.y - fs * 0.65)
          ctx.fillStyle = '#8f8f98'
          ctx.fillText(`${run.metrics.reasoningTokens} rt · ${run.metrics.answerWords} w · j ${scoreByIndex[i].toFixed(1)}`, b.x + 7, b.y + fs * 0.75)
          if (vis.extraLine) {
            ctx.fillText(`${run.metrics.latencyMs} ms`, b.x + 7, b.y + fs * 2.1)
          }
        }
        ctx.globalAlpha = 1
      }
      // hubs + verdicts, fading as you zoom in
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      for (const h of state.hubs) {
        ctx.globalAlpha = vis.hubAlpha
        ctx.fillStyle = colorOf(h.key)
        ctx.beginPath()
        ctx.arc(h.x, h.y, h.r, 0, 7)
        ctx.fill()
        ctx.globalAlpha = Math.max(vis.hubAlpha, 0.35)
        ctx.fillStyle = '#0b0b0f'
        ctx.font = '600 11px ui-monospace, Menlo, monospace'
        ctx.fillText(shortName(h.key), h.x, h.y)
        if (vis.verdictAlpha > 0.02) {
          const box = verdictByKey.get(h.key)!
          const ly = h.y + box.dy
          ctx.globalAlpha = vis.verdictAlpha
          ctx.font = '600 10.5px ui-monospace, Menlo, monospace'
          ctx.fillStyle = '#e8e8ee'
          ctx.fillText(shortName(h.key), h.x, ly)
          ctx.font = '10.5px ui-monospace, Menlo, monospace'
          ctx.fillStyle = '#8f8f98'
          ctx.fillText(evidence(h.key), h.x, ly + 14)
        }
      }
      ctx.globalAlpha = 1
      ctx.restore()
    }

    // ---- simulation loop with sleep ----
    let raf: number | null = null
    let running = false
    function tick() {
      state = stepMap(state, { pointer, dragHubKey, panning: panning !== null, viewScale: view.s })
      draw()
      if (state.sleeping) {
        running = false
        return
      }
      raf = requestAnimationFrame(tick)
    }
    function wake() {
      state.calm = 0
      state.sleeping = false
      if (!running && !reduced) {
        running = true
        raf = requestAnimationFrame(tick)
      }
    }

    // ---- interaction ----
    function toLocal(e: { clientX: number; clientY: number }) {
      const rect = canvas.getBoundingClientRect()
      return {
        x: (e.clientX - rect.left) * (CW / (rect.width || CW)),
        y: (e.clientY - rect.top) * (CH / (rect.height || CH)),
      }
    }
    const toWorld = (p: { x: number; y: number }) => ({ x: (p.x - view.tx) / view.s, y: (p.y - view.ty) / view.s })

    const onMove = (e: PointerEvent) => {
      const s = toLocal(e)
      if (panning) {
        view.tx = panning.tx0 + (s.x - panning.sx)
        view.ty = panning.ty0 + (s.y - panning.sy)
        pointer.active = false
        if (reduced) draw()
        return
      }
      const p = toWorld(s)
      pointer.x = p.x
      pointer.y = p.y
      pointer.active = true
      let overHub = false
      for (const h of state.hubs) if (Math.hypot(p.x - h.x, p.y - h.y) < h.r + 6) overHub = true
      canvas.style.cursor = dragHubKey ? 'grabbing' : overHub ? 'grab' : 'crosshair'
      // nearest run → host callback target
      let best: number | null = null
      let bestD = Math.max(12 / view.s, 6)
      for (let i = 0; i < state.bodies.length; i++) {
        const b = state.bodies[i]
        const d = Math.hypot(p.x - b.x, p.y - b.y)
        if (d < bestD) {
          bestD = d
          best = i
        }
      }
      canvas.dataset.nearRun = best !== null ? anchors[best].run.id : ''
      wake()
      if (reduced) draw()
    }
    const onDown = (e: PointerEvent) => {
      const p = toWorld(toLocal(e))
      for (const h of state.hubs) {
        if (Math.hypot(p.x - h.x, p.y - h.y) < h.r + 6) {
          dragHubKey = h.key
          pointer.x = p.x
          pointer.y = p.y
          canvas.setPointerCapture?.(e.pointerId)
          wake()
          return
        }
      }
      const s = toLocal(e)
      panning = { sx: s.x, sy: s.y, tx0: view.tx, ty0: view.ty }
      canvas.style.cursor = 'grabbing'
      canvas.setPointerCapture?.(e.pointerId)
      wake()
    }
    const endDrag = () => {
      dragHubKey = null
      panning = null
    }
    const onLeave = () => {
      pointer.active = false
      pointer.x = pointer.y = -1e4
      endDrag()
    }
    const onClick = () => {
      const id = canvas.dataset.nearRun
      if (id) opts.onSelectRun?.(id)
    }
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const s = toLocal(e)
      Object.assign(view, zoomAt(view, s.x, s.y, Math.exp(-e.deltaY * 0.0016)))
      wake()
      if (reduced) draw()
    }
    const onDbl = () => {
      view.s = 1
      view.tx = 0
      view.ty = 0
      wake()
      if (reduced) draw()
    }

    canvas.addEventListener('pointermove', onMove)
    canvas.addEventListener('pointerdown', onDown)
    canvas.addEventListener('pointerup', endDrag)
    canvas.addEventListener('pointercancel', endDrag)
    canvas.addEventListener('pointerleave', onLeave)
    canvas.addEventListener('click', onClick)
    canvas.addEventListener('wheel', onWheel, { passive: false })
    canvas.addEventListener('dblclick', onDbl)

    // condition-emphasis chips + zoom buttons
    const buttons: { el: HTMLButtonElement; fn: () => void }[] = []
    for (const c of ['all', ...data.conditions]) {
      const b = document.createElement('button')
      b.className = 'pb-chip'
      b.dataset.k = c
      b.setAttribute('aria-pressed', String(c === 'all'))
      b.textContent = c
      const fn = () => {
        emphasis = c
        chips.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String((x as HTMLElement).dataset.k === c)))
        wake()
        if (reduced) draw()
      }
      b.addEventListener('click', fn)
      chips.appendChild(b)
      buttons.push({ el: b, fn })
    }
    for (const [label, factor] of [
      ['−', 1 / 1.45],
      ['+', 1.45],
      ['reset', 0],
    ] as const) {
      const b = document.createElement('button')
      b.className = 'pb-chip'
      b.textContent = label
      b.setAttribute('aria-label', `zoom ${label}`)
      if (label === '−') b.style.marginLeft = 'auto'
      const fn =
        factor === 0
          ? onDbl
          : () => {
              Object.assign(view, zoomAt(view, CW / 2, CH / 2, factor))
              wake()
              if (reduced) draw()
            }
      b.addEventListener('click', fn)
      chips.appendChild(b)
      buttons.push({ el: b, fn })
    }

    // kick off
    if (reduced) draw()
    else wake()

    return () => {
      if (raf !== null) cancelAnimationFrame(raf)
      running = false
      canvas.removeEventListener('pointermove', onMove)
      canvas.removeEventListener('pointerdown', onDown)
      canvas.removeEventListener('pointerup', endDrag)
      canvas.removeEventListener('pointercancel', endDrag)
      canvas.removeEventListener('pointerleave', onLeave)
      canvas.removeEventListener('click', onClick)
      canvas.removeEventListener('wheel', onWheel)
      canvas.removeEventListener('dblclick', onDbl)
      for (const b of buttons) b.el.removeEventListener('click', b.fn)
      host.innerHTML = ''
    }
  },
}
