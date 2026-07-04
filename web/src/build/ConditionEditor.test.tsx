import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ConditionEditor } from './ConditionEditor'
import type { DraftCondition } from './types'

function condition(overrides?: Partial<DraftCondition>): DraftCondition {
  return {
    id: 'c1',
    label: '',
    documents: [],
    systemPrompt: '',
    prefix: '',
    suffix: '',
    ...overrides,
  }
}

describe('ConditionEditor', () => {
  it('typing in the label calls onChange with { label }', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(
      <ConditionEditor
        condition={condition()}
        onChange={onChange}
        onRemove={() => {}}
      />,
    )

    await user.type(screen.getByLabelText(/condition label/i), 'A')
    expect(onChange).toHaveBeenCalledWith({ label: 'A' })
  })

  it('typing in system prompt calls onChange with { systemPrompt }', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(
      <ConditionEditor
        condition={condition()}
        onChange={onChange}
        onRemove={() => {}}
      />,
    )

    await user.type(screen.getByLabelText(/system prompt/i), 'x')
    expect(onChange).toHaveBeenCalledWith({ systemPrompt: 'x' })
  })

  it('remove button calls onRemove', async () => {
    const user = userEvent.setup()
    const onRemove = vi.fn()
    render(
      <ConditionEditor
        condition={condition()}
        onChange={() => {}}
        onRemove={onRemove}
      />,
    )

    await user.click(screen.getByRole('button', { name: /remove/i }))
    expect(onRemove).toHaveBeenCalledTimes(1)
  })
})
