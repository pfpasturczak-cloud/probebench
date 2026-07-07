import { describe, it, expect, vi } from 'vitest'
import { render } from '@testing-library/react'
import { Chart } from './Chart'
import type { ChartModule } from './charts/types'
import type { ReportData } from './data'

const DATA: ReportData = { experimentId: 'x', models: ['m'], conditions: ['c'], tasks: ['t'], runs: [] }
const DATA2: ReportData = { ...DATA, experimentId: 'y' }

/** A fake chart whose render/cleanup are spies, so we can assert the lifecycle. */
function fakeChart(): { module: ChartModule; render: ReturnType<typeof vi.fn>; cleanup: ReturnType<typeof vi.fn> } {
  const cleanup = vi.fn()
  const renderFn = vi.fn((host: HTMLElement) => {
    host.appendChild(document.createTextNode('CHART'))
    return cleanup
  })
  return {
    module: { meta: { id: 'fake', title: 'Fake', requires: () => ({ ok: true }) }, render: renderFn },
    render: renderFn,
    cleanup,
  }
}

describe('<Chart>', () => {
  it('calls the module render once on mount, into a host element', () => {
    const fake = fakeChart()
    const { container } = render(<Chart module={fake.module} data={DATA} />)
    expect(fake.render).toHaveBeenCalledTimes(1)
    expect(container.textContent).toContain('CHART')
  })

  it('runs cleanup on unmount', () => {
    const fake = fakeChart()
    const { unmount } = render(<Chart module={fake.module} data={DATA} />)
    expect(fake.cleanup).not.toHaveBeenCalled()
    unmount()
    expect(fake.cleanup).toHaveBeenCalledTimes(1)
  })

  it('re-renders (cleanup old, render new) when data changes', () => {
    const fake = fakeChart()
    const { rerender } = render(<Chart module={fake.module} data={DATA} />)
    expect(fake.render).toHaveBeenCalledTimes(1)
    rerender(<Chart module={fake.module} data={DATA2} />)
    expect(fake.cleanup).toHaveBeenCalledTimes(1)
    expect(fake.render).toHaveBeenCalledTimes(2)
  })

  it('passes opts through to the module render', () => {
    const fake = fakeChart()
    const onSelectRun = vi.fn()
    render(<Chart module={fake.module} data={DATA} opts={{ onSelectRun }} />)
    expect(fake.render).toHaveBeenCalledWith(expect.any(HTMLElement), DATA, { onSelectRun })
  })

  it('reveals the chart (adds .inview) so entrance animations run', () => {
    // A chart that draws a .pb-chart wrapper; the wrapper must end up .inview or
    // the animated marks stay at opacity 0. In jsdom (no IntersectionObserver)
    // the wrapper is revealed immediately.
    const cleanup = vi.fn()
    const module: ChartModule = {
      meta: { id: 'fake', title: 'Fake', requires: () => ({ ok: true }) },
      render: (h: HTMLElement) => {
        const inner = document.createElement('div')
        inner.className = 'pb-chart'
        h.appendChild(inner)
        return cleanup
      },
    }
    const { container } = render(<Chart module={module} data={DATA} />)
    expect(container.querySelector('.pb-chart')?.classList.contains('inview')).toBe(true)
  })
})
