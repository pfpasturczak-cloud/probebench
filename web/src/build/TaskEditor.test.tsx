import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { TaskEditor } from './TaskEditor'
import type { DraftTask } from './types'

function task(overrides?: Partial<DraftTask>): DraftTask {
  return {
    id: 't1',
    taskId: '',
    category: '',
    prompt: '',
    proximity: '',
    qualityCriteria: '',
    regensOverride: '',
    ...overrides,
  }
}

describe('TaskEditor', () => {
  it('changing proximity calls onChange with { proximity }', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(<TaskEditor task={task()} onChange={onChange} onRemove={() => {}} />)

    await user.selectOptions(screen.getByLabelText(/proximity/i), 'neutral')
    expect(onChange).toHaveBeenCalledWith({ proximity: 'neutral' })
  })

  it('typing in prompt calls onChange with { prompt }', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(<TaskEditor task={task()} onChange={onChange} onRemove={() => {}} />)

    await user.type(screen.getByLabelText(/prompt/i), 'g')
    expect(onChange).toHaveBeenCalledWith({ prompt: 'g' })
  })

  it('typing in the task id calls onChange with { taskId }', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(<TaskEditor task={task()} onChange={onChange} onRemove={() => {}} />)

    await user.type(screen.getByLabelText(/task id/i), 'z')
    expect(onChange).toHaveBeenCalledWith({ taskId: 'z' })
  })

  it('remove button calls onRemove', async () => {
    const user = userEvent.setup()
    const onRemove = vi.fn()
    render(<TaskEditor task={task()} onChange={() => {}} onRemove={onRemove} />)

    await user.click(screen.getByRole('button', { name: /remove/i }))
    expect(onRemove).toHaveBeenCalledTimes(1)
  })
})
