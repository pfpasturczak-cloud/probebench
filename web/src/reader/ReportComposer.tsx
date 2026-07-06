import { useEffect, useMemo, useRef, useState } from 'react'
import type { ChartModule } from '../viz/charts/types'
import { CHARTS } from '../viz/charts'
import type { ReportData } from '../viz/data'

/**
 * The report composer: per experiment, choose which charts the findings report
 * includes and which skin it wears. Each chart declares its own requirements
 * (`meta.requires(data)`); a chart the data can't support is shown greyed with
 * the reason, and can't be selected. The selection persists to
 * `out/<name>/report.json` via the server (Task 2.1) so the composition travels
 * with the export.
 *
 * `charts` is injectable (defaults to the global registry) so tests and the
 * standalone export can drive it with a specific set.
 */

export type Skin = 'light' | 'dark'

/** The active composition, surfaced to the parent so it can render the charts. */
export interface Composition {
  charts: string[]
  skin: Skin
}

export function ReportComposer({
  data,
  exportName,
  charts = CHARTS,
  onChange,
}: {
  data: ReportData
  exportName: string
  charts?: ChartModule[]
  onChange?: (composition: Composition) => void
}) {
  // Which charts the data can actually support, evaluated once per data change.
  const availability = useMemo(
    () => charts.map((c) => ({ chart: c, req: c.meta.requires(data) })),
    [charts, data],
  )
  const availableIds = useMemo(
    () => new Set(availability.filter((a) => a.req.ok).map((a) => a.chart.meta.id)),
    [availability],
  )

  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [skin, setSkin] = useState<Skin>('light')
  const [loaded, setLoaded] = useState(false)

  // Keep the latest onChange without making it a persistence dependency.
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange

  // Load the saved composition once per export. A 404 means "nothing saved yet"
  // → default to every available chart. A saved doc is used verbatim (already
  // validated server-side), intersected with what's currently available.
  useEffect(() => {
    let alive = true
    setLoaded(false)
    ;(async () => {
      let nextCharts: string[]
      let nextSkin: Skin = 'light'
      try {
        const res = await fetch(`/api/exports/${encodeURIComponent(exportName)}/report`)
        if (res.ok) {
          const doc = (await res.json()) as { charts: string[]; skin: Skin }
          nextCharts = doc.charts.filter((id) => availableIds.has(id))
          nextSkin = doc.skin
        } else {
          nextCharts = [...availableIds]
        }
      } catch {
        nextCharts = [...availableIds]
      }
      if (!alive) return
      setSelected(new Set(nextCharts))
      setSkin(nextSkin)
      setLoaded(true)
      onChangeRef.current?.({ charts: nextCharts, skin: nextSkin })
    })()
    return () => {
      alive = false
    }
    // availableIds is derived from data; re-run when the export or its data changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exportName, availableIds])

  /** Persist a composition and notify the parent (optimistic — state is already set). */
  function persist(nextSelected: Set<string>, nextSkin: Skin) {
    // Only ever persist available, selected ids in registry order.
    const orderedCharts = charts.map((c) => c.meta.id).filter((id) => nextSelected.has(id) && availableIds.has(id))
    const composition: Composition = { charts: orderedCharts, skin: nextSkin }
    onChangeRef.current?.(composition)
    void fetch(`/api/exports/${encodeURIComponent(exportName)}/report`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ version: 1, ...composition }),
    })
  }

  function toggle(id: string) {
    if (!availableIds.has(id)) return
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      persist(next, skin)
      return next
    })
  }

  function changeSkin(next: Skin) {
    setSkin(next)
    persist(selected, next)
  }

  return (
    <fieldset className="reader-composer" aria-label="Report composition" aria-busy={!loaded}>
      <legend className="reader-composer-legend">Report — choose charts</legend>
      <ul className="reader-composer-list">
        {availability.map(({ chart, req }) => {
          const id = chart.meta.id
          const inputId = `compose-${id}`
          return (
            <li key={id} className={req.ok ? 'reader-composer-row' : 'reader-composer-row off'}>
              <input
                type="checkbox"
                id={inputId}
                checked={selected.has(id)}
                disabled={!req.ok}
                onChange={() => toggle(id)}
              />
              <label htmlFor={inputId}>{chart.meta.title}</label>
              {!req.ok && <span className="reader-composer-reason">{req.reason}</span>}
            </li>
          )
        })}
      </ul>
      <div className="reader-composer-skin" role="radiogroup" aria-label="Report skin">
        {(['light', 'dark'] as const).map((s) => (
          <label key={s}>
            <input type="radio" name="skin" checked={skin === s} onChange={() => changeSkin(s)} /> {s}
          </label>
        ))}
      </div>
    </fieldset>
  )
}
