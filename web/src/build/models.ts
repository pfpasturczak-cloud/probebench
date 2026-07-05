// The configured OpenRouter models the probe registrar can target.
// Kept as a standalone constant so both the authoring hook and any UI that
// renders the model picker share a single source of truth.
export const KNOWN_MODELS = [
  'anthropic/claude-opus-4.8',
  'openai/gpt-5.5-20260423',
  'google/gemini-3.5-flash-20260519',
  'openai/gpt-chat-latest-20260505',
  'deepseek/deepseek-v4-pro-20260423',
  'deepseek/deepseek-v4-flash-20260423',
] as const

export type KnownModelId = (typeof KNOWN_MODELS)[number]
