import type {
  GenerateRequest,
  GenerateResult,
  ProviderAdapter,
} from './types.js'

/** OpenRouter's OpenAI-compatible chat-completions endpoint. */
const OPENROUTER_CHAT_URL = 'https://openrouter.ai/api/v1/chat/completions'

/** Capability flags the engine consults before sending seed/cache hints. */
export interface Capabilities {
  seed: boolean
  cacheControl: boolean
}

/**
 * Per-model capabilities.
 *
 * Anthropic models do not honor `seed` but do support explicit prompt caching
 * via OpenRouter's `cache_control`. OpenAI and Google models honor `seed` and
 * cache automatically, so we never send `cache_control` for them.
 */
export function capabilitiesFor(modelId: string): Capabilities {
  if (modelId.startsWith('anthropic/')) {
    return { seed: false, cacheControl: true }
  }
  return { seed: true, cacheControl: false }
}

/** Options for constructing an {@link OpenRouterAdapter}. */
export interface OpenRouterAdapterOptions {
  /** OpenRouter API key, sent as `Authorization: Bearer <apiKey>`. */
  apiKey: string
  /** The model this adapter serves; determines {@link ProviderAdapter.supports}. */
  model: string
  /** Injectable fetch (defaults to global `fetch`); stub it in tests. */
  fetchImpl?: typeof fetch
  /** Injectable clock for latency measurement (defaults to `Date.now`). */
  now?: () => number
}

/** The subset of an OpenRouter chat-completions response we consume. */
interface OpenRouterResponse {
  id: string
  model?: string
  choices: {
    finish_reason: string
    message: { content: string; reasoning?: string }
  }[]
  usage: {
    prompt_tokens: number
    completion_tokens: number
    total_tokens: number
    prompt_tokens_details?: { cached_tokens?: number }
    completion_tokens_details?: { reasoning_tokens?: number }
  }
}

/**
 * A single-model provider adapter over OpenRouter's OpenAI-compatible chat API.
 *
 * One adapter serves exactly one model: `supports` is derived from that model
 * via {@link capabilitiesFor}, so the scheduler constructs one adapter per
 * model. `generate` issues a single request/response — retries and backoff are
 * the executor's concern, not this adapter's.
 *
 * The large, cacheable material (documents) is placed at the FRONT of the user
 * turn so provider-side prefix caching can hit. `cache_control` is only sent
 * for Anthropic models that actually have documents; `seed` is only sent for
 * models that support it and when a seed was supplied.
 */
export class OpenRouterAdapter implements ProviderAdapter {
  readonly id: string
  readonly supports: Capabilities
  private readonly apiKey: string
  private readonly model: string
  private readonly fetchImpl: typeof fetch
  private readonly now: () => number

  constructor(opts: OpenRouterAdapterOptions) {
    this.apiKey = opts.apiKey
    this.model = opts.model
    this.id = `openrouter:${opts.model}`
    this.supports = capabilitiesFor(opts.model)
    this.fetchImpl = opts.fetchImpl ?? fetch
    this.now = opts.now ?? Date.now
  }

  async generate(req: GenerateRequest): Promise<GenerateResult> {
    const seedApplied = this.supports.seed && req.seed !== undefined

    const messages: { role: string; content: string }[] = []
    if (req.systemPrompt !== null) {
      messages.push({ role: 'system', content: req.systemPrompt })
    }
    // Documents (cacheable) first, then the task turn.
    const userContent = [...req.documents, req.userContent].join('\n\n')
    messages.push({ role: 'user', content: userContent })

    const body: Record<string, unknown> = {
      model: req.model,
      messages,
      temperature: req.params.temperature,
      max_tokens: req.params.maxTokens,
      usage: { include: true },
    }
    if (req.params.topP !== undefined) {
      body.top_p = req.params.topP
    }
    if (seedApplied) {
      body.seed = req.seed
    }
    // Only cache when there is something large worth caching.
    if (this.supports.cacheControl && req.documents.length > 0) {
      body.cache_control = { type: 'ephemeral' }
    }
    // Reasoning ("thinking") is opt-in. Map our config fields onto OpenRouter's
    // `reasoning` object, mapping `maxTokens` -> `max_tokens`, and include only
    // the sub-fields that were actually set.
    if (req.params.reasoning !== undefined) {
      const reasoning: Record<string, unknown> = {}
      if (req.params.reasoning.effort !== undefined) {
        reasoning.effort = req.params.reasoning.effort
      }
      if (req.params.reasoning.maxTokens !== undefined) {
        reasoning.max_tokens = req.params.reasoning.maxTokens
      }
      if (req.params.reasoning.exclude !== undefined) {
        reasoning.exclude = req.params.reasoning.exclude
      }
      body.reasoning = reasoning
    }

    const start = this.now()
    const response = await this.fetchImpl(OPENROUTER_CHAT_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    })
    const latencyMs = this.now() - start

    if (!response.ok) {
      throw new Error(
        `OpenRouter request failed with status ${response.status} for model ${req.model}`,
      )
    }

    const data = (await response.json()) as OpenRouterResponse
    const choice = data.choices[0]

    return {
      text: choice?.message.content ?? '',
      reasoning: choice?.message.reasoning ?? '',
      usage: {
        promptTokens: data.usage.prompt_tokens,
        completionTokens: data.usage.completion_tokens,
        cachedTokens: data.usage.prompt_tokens_details?.cached_tokens ?? 0,
        reasoningTokens: data.usage.completion_tokens_details?.reasoning_tokens ?? 0,
      },
      meta: {
        providerRequestId: data.id,
        model: data.model ?? req.model,
        finishReason: choice?.finish_reason ?? 'unknown',
        seedApplied,
        latencyMs,
      },
    }
  }
}
