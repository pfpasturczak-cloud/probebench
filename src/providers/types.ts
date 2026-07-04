/**
 * Provider adapter boundary.
 *
 * This module defines the contract between the engine (matrix, scheduler,
 * executor, exports) and any concrete LLM provider. The engine only ever
 * speaks these shapes; individual providers (a deterministic MockAdapter for
 * tests, an OpenRouter adapter for real calls) implement {@link ProviderAdapter}.
 *
 * Downstream tasks depend on the exact field names in {@link GenerateUsage} and
 * {@link GenerateResult.meta} — treat this shape as a stable interface.
 */

/** A single generation request, fully assembled by the caller. */
export interface GenerateRequest {
  /** Provider/model identifier (e.g. `openai/gpt-4o`). */
  model: string
  /** System prompt, or `null` when the condition has none. */
  systemPrompt: string | null
  /**
   * Ordered context documents (large, cacheable) that precede the task turn.
   * Order is significant and preserved.
   */
  documents: string[]
  /** The task turn, already wrapped with any prefix/suffix by the caller. */
  userContent: string
  /** Sampling parameters applied to this request. */
  params: {
    temperature: number
    maxTokens: number
    topP?: number
    /** Optional reasoning ("thinking") request; providers that support it emit a trace. */
    reasoning?: { effort?: string; maxTokens?: number; exclude?: boolean }
  }
  /** Optional determinism seed; providers that support it echo it via meta.seedApplied. */
  seed?: number
}

/** Token accounting for a completed generation. */
export interface GenerateUsage {
  /** Tokens in the assembled prompt (system + documents + user content). */
  promptTokens: number
  /** Tokens in the generated completion. */
  completionTokens: number
  /** Prompt tokens served from provider-side cache (0 when not cached). */
  cachedTokens: number
  /** Reasoning ("thinking") tokens, when the model emitted a reasoning trace (0 otherwise). */
  reasoningTokens: number
}

/** The result of a single generation. */
export interface GenerateResult {
  /** The generated text. */
  text: string
  /** The model's reasoning/thinking trace, when emitted (empty string otherwise). */
  reasoning: string
  /** Token usage accounting. */
  usage: GenerateUsage
  /** Provider- and request-level metadata for logging and export. */
  meta: {
    /** Provider-assigned request identifier. */
    providerRequestId: string
    /** The model that produced this result (echoes the request). */
    model: string
    /** Why generation stopped (e.g. `stop`, `length`). */
    finishReason: string
    /** True iff a seed was both supported by the provider and supplied. */
    seedApplied: boolean
    /** Observed latency in milliseconds. */
    latencyMs: number
  }
}

/**
 * A concrete LLM provider. Implementations must map {@link GenerateRequest}
 * onto their transport and return a {@link GenerateResult}.
 */
export interface ProviderAdapter {
  /** Stable identifier for this adapter instance. */
  readonly id: string
  /** Capability flags the engine consults before sending seed/cache hints. */
  readonly supports: { seed: boolean; cacheControl: boolean }
  generate(req: GenerateRequest): Promise<GenerateResult>
}
