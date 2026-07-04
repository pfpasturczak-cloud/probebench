import { describe, it, expect } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useProbeDraft } from './useProbeDraft'
import { KNOWN_MODELS } from './models'

describe('useProbeDraft', () => {
  it('seeds models from the known list, all unselected', () => {
    const { result } = renderHook(() => useProbeDraft())
    expect(result.current.draft.models.map((m) => m.id)).toEqual([...KNOWN_MODELS])
    expect(result.current.draft.models.every((m) => !m.selected)).toBe(true)
  })

  it('addCondition grows the conditions array with a fresh uid', () => {
    const { result } = renderHook(() => useProbeDraft())
    expect(result.current.draft.conditions).toHaveLength(0)

    act(() => result.current.actions.addCondition())
    act(() => result.current.actions.addCondition())

    expect(result.current.draft.conditions).toHaveLength(2)
    const [a, b] = result.current.draft.conditions
    expect(a.id).not.toBe(b.id)
  })

  it('removeCondition(id) shrinks the array', () => {
    const { result } = renderHook(() => useProbeDraft())
    act(() => result.current.actions.addCondition())
    act(() => result.current.actions.addCondition())

    const targetId = result.current.draft.conditions[0].id
    act(() => result.current.actions.removeCondition(targetId))

    expect(result.current.draft.conditions).toHaveLength(1)
    expect(result.current.draft.conditions.find((c) => c.id === targetId)).toBeUndefined()
  })

  it('toggleModel flips the selected flag', () => {
    const { result } = renderHook(() => useProbeDraft())
    const id = KNOWN_MODELS[0]

    expect(result.current.draft.models.find((m) => m.id === id)?.selected).toBe(false)
    act(() => result.current.actions.toggleModel(id))
    expect(result.current.draft.models.find((m) => m.id === id)?.selected).toBe(true)
    act(() => result.current.actions.toggleModel(id))
    expect(result.current.draft.models.find((m) => m.id === id)?.selected).toBe(false)
  })

  it('updateTask patches a single field on the matching task', () => {
    const { result } = renderHook(() => useProbeDraft())
    act(() => result.current.actions.addTask())
    const id = result.current.draft.tasks[0].id

    act(() => result.current.actions.updateTask(id, { prompt: 'hello', category: 'writing' }))

    expect(result.current.draft.tasks[0].prompt).toBe('hello')
    expect(result.current.draft.tasks[0].category).toBe('writing')
    // uid preserved
    expect(result.current.draft.tasks[0].id).toBe(id)
  })

  it('updateCondition patches only the targeted condition', () => {
    const { result } = renderHook(() => useProbeDraft())
    act(() => result.current.actions.addCondition())
    act(() => result.current.actions.addCondition())
    const firstId = result.current.draft.conditions[0].id

    act(() => result.current.actions.updateCondition(firstId, { label: 'Control' }))

    expect(result.current.draft.conditions[0].label).toBe('Control')
    expect(result.current.draft.conditions[1].label).toBe('')
  })

  it('honors initial overrides', () => {
    const { result } = renderHook(() => useProbeDraft({ name: 'seeded', regens: 10 }))
    expect(result.current.draft.name).toBe('seeded')
    expect(result.current.draft.regens).toBe(10)
  })
})
