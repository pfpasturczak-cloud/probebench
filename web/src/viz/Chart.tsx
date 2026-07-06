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
    return cleanup
    // Re-run only when the chart or its data changes; opts is read via the ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [module, data])

  return <div ref={hostRef} className="pb-chart-host" />
}
