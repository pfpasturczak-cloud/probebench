import { useCallback, useMemo, useState } from 'react'
import { KNOWN_MODELS } from './models'
import type {
  ProbeDraft,
  DraftCondition,
  DraftTask,
  DraftModel,
} from './types'

// Client-side uid generator for React keys. crypto.randomUUID exists in modern
// browsers and jsdom; fall back to a counter if it's ever absent.
let counter = 0
function uid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  counter += 1
  return `uid-${counter}`
}

function emptyCondition(): DraftCondition {
  return {
    id: uid(),
    label: '',
    documents: [],
    documentTokens: null,
    systemPrompt: '',
    prefix: '',
    suffix: '',
  }
}

function emptyTask(): DraftTask {
  return {
    id: uid(),
    taskId: '',
    category: '',
    prompt: '',
    proximity: '',
    qualityCriteria: '',
    regensOverride: '',
  }
}

function defaultModels(): DraftModel[] {
  return KNOWN_MODELS.map((id) => ({ id, selected: false }))
}

export function initialDraft(initial?: Partial<ProbeDraft>): ProbeDraft {
  return {
    name: '',
    description: '',
    conditions: [],
    tasks: [],
    models: defaultModels(),
    regens: 3,
    maxTokens: 1024,
    temperature: 0.7,
    spendCeilingUsd: 5,
    ...initial,
  }
}

export interface ProbeDraftActions {
  setName: (name: string) => void
  setDescription: (description: string) => void
  addCondition: () => void
  removeCondition: (id: string) => void
  updateCondition: (id: string, patch: Partial<Omit<DraftCondition, 'id'>>) => void
  addTask: () => void
  removeTask: (id: string) => void
  updateTask: (id: string, patch: Partial<Omit<DraftTask, 'id'>>) => void
  toggleModel: (id: string) => void
  setRegens: (regens: number) => void
  setMaxTokens: (maxTokens: number) => void
  setTemperature: (temperature: number) => void
  setSpendCeiling: (spendCeilingUsd: number) => void
}

export function useProbeDraft(initial?: Partial<ProbeDraft>): {
  draft: ProbeDraft
  actions: ProbeDraftActions
} {
  const [draft, setDraft] = useState<ProbeDraft>(() => initialDraft(initial))

  const setName = useCallback((name: string) => {
    setDraft((d) => ({ ...d, name }))
  }, [])

  const setDescription = useCallback((description: string) => {
    setDraft((d) => ({ ...d, description }))
  }, [])

  const addCondition = useCallback(() => {
    setDraft((d) => ({ ...d, conditions: [...d.conditions, emptyCondition()] }))
  }, [])

  const removeCondition = useCallback((id: string) => {
    setDraft((d) => ({
      ...d,
      conditions: d.conditions.filter((c) => c.id !== id),
    }))
  }, [])

  const updateCondition = useCallback(
    (id: string, patch: Partial<Omit<DraftCondition, 'id'>>) => {
      setDraft((d) => ({
        ...d,
        conditions: d.conditions.map((c) => (c.id === id ? { ...c, ...patch } : c)),
      }))
    },
    [],
  )

  const addTask = useCallback(() => {
    setDraft((d) => ({ ...d, tasks: [...d.tasks, emptyTask()] }))
  }, [])

  const removeTask = useCallback((id: string) => {
    setDraft((d) => ({ ...d, tasks: d.tasks.filter((t) => t.id !== id) }))
  }, [])

  const updateTask = useCallback(
    (id: string, patch: Partial<Omit<DraftTask, 'id'>>) => {
      setDraft((d) => ({
        ...d,
        tasks: d.tasks.map((t) => (t.id === id ? { ...t, ...patch } : t)),
      }))
    },
    [],
  )

  const toggleModel = useCallback((id: string) => {
    setDraft((d) => ({
      ...d,
      models: d.models.map((m) =>
        m.id === id ? { ...m, selected: !m.selected } : m,
      ),
    }))
  }, [])

  const setRegens = useCallback((regens: number) => {
    setDraft((d) => ({ ...d, regens }))
  }, [])

  const setMaxTokens = useCallback((maxTokens: number) => {
    setDraft((d) => ({ ...d, maxTokens }))
  }, [])

  const setTemperature = useCallback((temperature: number) => {
    setDraft((d) => ({ ...d, temperature }))
  }, [])

  const setSpendCeiling = useCallback((spendCeilingUsd: number) => {
    setDraft((d) => ({ ...d, spendCeilingUsd }))
  }, [])

  const actions = useMemo<ProbeDraftActions>(
    () => ({
      setName,
      setDescription,
      addCondition,
      removeCondition,
      updateCondition,
      addTask,
      removeTask,
      updateTask,
      toggleModel,
      setRegens,
      setMaxTokens,
      setTemperature,
      setSpendCeiling,
    }),
    [
      setName,
      setDescription,
      addCondition,
      removeCondition,
      updateCondition,
      addTask,
      removeTask,
      updateTask,
      toggleModel,
      setRegens,
      setMaxTokens,
      setTemperature,
      setSpendCeiling,
    ],
  )

  return { draft, actions }
}
