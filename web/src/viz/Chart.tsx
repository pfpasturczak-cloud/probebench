import { useEffect, useRef } from 'react'
import type { ChartModule, ChartOpts } from './charts/types'
import type { ReportData } from './data'

/**
 * The single React bridge to the framework-free chart kit. It owns a host
 * <div>, calls the chart's `render` into it inside an effect, and disposes the
 * returned cleanup on unmount. Charts are re-rendered when the `module` or
 * `data` identity changes; `opts` (callbacks, metric, skin) is read from a ref
 * so updating a handler does NOT tear down and rebuild the chart — that would
 * drop in-progress interaction state like the strip's zoom or a selection.
 *
 * The Reader uses this wrapper; the standalone export bypasses it and calls
 * `render` directly, which is why the chart cores never import React.
 */
export function Chart({
  module,
  data,
  opts,
}: {
  module: ChartModule
  data: ReportData
  opts?: ChartOpts
}) {
  const hostRef = useRef<HTMLDivElement>(null)
  const optsRef = useRef<ChartOpts | undefined>(opts)
  optsRef.current = opts

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const cleanup = module.render(host, data, optsRef.current)

    // Reveal the chart so its entrance animations run. Motion fires on
    // attention: an IntersectionObserver adds `.inview` when the chart scrolls
    // into view, then stops watching. Where IO is unavailable (jsdom) we reveal
    // immediately. `.inview` is inert under prefers-reduced-motion (the CSS
    // disables the animations), so this is safe there too.
    const targets = host.querySelectorAll<HTMLElement>('.pb-chart')
    let io: IntersectionObserver | undefined
    if (typeof IntersectionObserver !== 'undefined') {
      io = new IntersectionObserver(
        (entries, obs) => {
          for (const e of entries) {
            if (e.isIntersecting) {
              e.target.classList.add('inview')
              obs.unobserve(e.target)
            }
          }
        },
        { threshold: 0.15 },
      )
      targets.forEach((t) => io!.observe(t))
    } else {
      targets.forEach((t) => t.classList.add('inview'))
    }

    return () => {
      io?.disconnect()
      cleanup()
    }
    // Re-run only when the chart or its data changes; opts is read via the ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [module, data])

  return <div ref={hostRef} className="pb-chart-host" />
}
