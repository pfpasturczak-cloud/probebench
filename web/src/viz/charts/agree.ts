import type { ChartModule, ChartOpts, Cleanup } from './types'
import type { ReportData } from '../data'
import { colorFor } from '../palette'
import { ensureChartStyles } from './styles'

/**
 * Concept 05 — can we trust the scores? One axis, the rubric scale; one dot per
 * run at the mean of its judges' scores, colored by model. The dot's fill is the
 * message: SOLID = judges unanimous, HOLLOW = they differed. Solid dots crowd the
 * ends, hollow dots live in the middle — the ruler is crisp where it matters and
 * admits where it blurs. Human anchors (blind hand-scores) sit under the axis.
 *
 * Generalized from v7: the axis spans `rubric.scale`, tick labels come from the
 * rubric anchors, and no study-specific prose is baked in. Requires scores and at
 * least two judges (agreement is undefined with one). Every dot click opens the
 * run via `opts.onSelectRun`.
 */

let uidCounter = 0

export const agree: ChartModule = {
  meta: {
    id: 'agree',
    title: 'Judge agreement',
    requires: (data) => {
      if (!data.runs.some((r) => r.judge)) return { ok: false, reason: 'needs scores.json — run judging first' }
      if ((data.judges?.length ?? 0) < 2) return { ok: false, reason: 'needs at least two judges to show agreement' }
      return { ok: true }
    },
  },

  render(host: HTMLElement, data: ReportData, opts: ChartOpts = {}): Cleanup {
    ensureChartStyles(host.ownerDocument)
    const uid = `agree-${(uidCounter += 1)}`
    const [lo, hi] = data.rubric?.scale ?? [0, 3]
    const span = hi - lo || 1
    const judged = data.runs.filter((r) => r.judge)
    const short = (m: string) => m.split('/').pop() ?? m

    const W = 800,
      H = 310,
      mL = 60,
      mR = 40,
      base = 218,
      bandC = 118,
      bandJ = 52
    const x = (v: number) => mL + ((v - lo) / span) * (W - mL - mR)

    let svg = `<svg id="${uid}-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Judge agreement across the ${lo} to ${hi} rubric, one dot per run">`
    // shaded interior: the less-certain middle (generic, no study prose)
    if (span >= 2) {
      svg += `<rect x="${x(lo + 1)}" y="${bandC - bandJ - 14}" width="${x(hi - 1) - x(lo + 1)}" height="${base - bandC + bandJ + 6}" fill="#8a5a5a" fill-opacity="0.06"/>`
      svg += `<text x="${x((lo + hi) / 2)}" y="${bandC - bandJ - 24}" font-size="11" fill="#8a5a5a" text-anchor="middle">the less-certain middle — where judges most often split</text>`
    }
    svg += `<line class="axis-strong" x1="${mL}" x2="${W - mR}" y1="${base}" y2="${base}"/>`
    // ticks at each integer level, labeled from rubric anchors when present
    for (let v = lo; v <= hi; v++) {
      const anchor = data.rubric?.anchors?.[String(v)]
      const label = anchor ? `${v} · ${anchor}` : String(v)
      svg += `<line class="axis-strong" x1="${x(v)}" x2="${x(v)}" y1="${base}" y2="${base + 6}"/>`
      svg += `<text x="${x(v)}" y="${base + 22}" font-size="10.5" fill="#444" text-anchor="middle">${label}</text>`
    }
    // dots — one per judged run
    judged.forEach((r, i) => {
      const j = r.judge!
      const jy = bandC + ((((i * 53) % 21) - 10) / 10) * bandJ
      const jx = x(j.mean) + ((((i * 29) % 11) - 5) * 1.3)
      const hex = colorFor(r.model, data.models.indexOf(r.model))
      const solid = j.spread === 0
      const delay = (i % 20) * 30
      svg += `<circle class="ruler-dot" data-run="${r.id}" style="--o:.8;--d:${delay}ms;cursor:pointer" cx="${jx}" cy="${jy}" r="4.2" ${
        solid ? `fill="${hex}" fill-opacity="0.8"` : `fill="#fff" stroke="${hex}" stroke-width="1.8"`
      } tabindex="0" role="button"><title>${short(r.model)} · ${r.condition} · ${r.task} · regen ${r.regen} — judges ${j.votes.join('/')}${solid ? ' (unanimous)' : ' (split)'}</title></circle>`
    })
    // human anchors under the axis
    for (const [i, a] of (data.humanAnchors ?? []).entries()) {
      const ax = x(a.judgeMean)
      const ay = base + 34
      const col = a.agrees ? '#566f56' : '#8a5a5a'
      svg += `<path class="ruler-anchor" style="--d:${i * 90}ms" d="M ${ax} ${ay} l 5 9 l -10 0 Z" fill="${col}"><title>human scored ${a.humanScore}, judges mean ${a.judgeMean}${a.agrees ? '' : ' — disagreement'}</title></path>`
    }
    if ((data.humanAnchors?.length ?? 0) > 0) {
      const agreeing = data.humanAnchors!.filter((a) => a.agrees).length
      svg += `<text x="${W - mR}" y="${base + 58}" font-size="10.5" fill="#666" text-anchor="end">▲ human anchor (blind) · green = agrees (${agreeing}/${data.humanAnchors!.length}) · red = disagreement</text>`
    }
    svg += `</svg>`

    const wrap = document.createElement('div')
    wrap.className = 'pb-chart inview'
    const svgHost = document.createElement('div')
    svgHost.innerHTML = svg
    wrap.appendChild(svgHost)
    const note = document.createElement('div')
    note.className = 'pb-chart-note'
    const unan = judged.filter((r) => r.judge!.spread === 0).length
    note.textContent = `${judged.length} runs · solid = judges unanimous (${unan}) · hollow = judges split (${judged.length - unan}) · click a dot to open the run`
    wrap.appendChild(note)
    host.appendChild(wrap)

    const svgEl = wrap.querySelector<SVGSVGElement>(`#${uid}-svg`)!
    const onClick = (e: MouseEvent) => {
      const dot = (e.target as Element).closest<SVGElement>('.ruler-dot')
      if (dot) opts.onSelectRun?.(dot.getAttribute('data-run')!)
    }
    const onKey = (e: KeyboardEvent) => {
      const dot = (e.target as Element).closest<SVGElement>('.ruler-dot')
      if (dot && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault()
        opts.onSelectRun?.(dot.getAttribute('data-run')!)
      }
    }
    svgEl.addEventListener('click', onClick)
    svgEl.addEventListener('keydown', onKey)

    return () => {
      svgEl.removeEventListener('click', onClick)
      svgEl.removeEventListener('keydown', onKey)
      host.innerHTML = ''
    }
  },
}
