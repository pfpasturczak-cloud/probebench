import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from './App'

describe('App shell', () => {
  it('renders the masthead wordmark', () => {
    render(<App />)
    // Wordmark is split across text nodes ("ProbeBench" + " / console").
    expect(screen.getByText(/ProbeBench/)).toBeInTheDocument()
    expect(screen.getByText(/\/ console/)).toBeInTheDocument()
  })

  it('renders all five numbered nav steps', () => {
    render(<App />)
    for (const label of ['Build', 'Freeze', 'Run', 'Results', 'Export']) {
      expect(screen.getByRole('button', { name: new RegExp(label) })).toBeInTheDocument()
    }
  })

  it('starts on the Build screen', () => {
    render(<App />)
    expect(
      screen.getByRole('heading', { level: 1, name: /Register a probe/ }),
    ).toBeInTheDocument()
  })

  it('switches to the Freeze screen when the Freeze nav step is clicked', async () => {
    const user = userEvent.setup()
    render(<App />)

    await user.click(screen.getByRole('button', { name: /Freeze/ }))

    expect(
      screen.getByRole('heading', { level: 1, name: /Freeze the experiment/ }),
    ).toBeInTheDocument()
    // The Build screen's title is no longer shown.
    expect(screen.queryByRole('heading', { level: 1, name: /Register a probe/ })).toBeNull()
  })

  it('shows the Freeze empty state until Build produces a config', async () => {
    const user = userEvent.setup()
    render(<App />)

    // Jumping straight to Freeze via nav — no config authored yet.
    await user.click(screen.getByRole('button', { name: /Freeze/ }))

    expect(screen.getByText(/author a probe first/i)).toBeInTheDocument()
  })
})
