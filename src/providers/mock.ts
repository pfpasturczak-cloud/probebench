import { createHash } from 'node:crypto'
import { estimateTokens } from '../core/tokens.js'
import type {
  GenerateRequest,
  GenerateResult,
  ProviderAdapter,
} from './types.js'

/** Options for constructing a {@link MockAdapter}. */
export interface MockAdapterOptions {
  /** Adapter id (default `mock`). */
  id?: string
  /** Capability flags (default `{ seed: true, cacheControl: false }`). */
  supports?: { seed: boolean; cacheControl: boolean }
  /** Fixed latency reported on every result (default `0`). */
  latencyMs?: number
}

/**
 * A deterministic, offline provider used to exercise the full engine pipeline
 * (matrix, scheduler, executor, exports) without any network or real model.
 *
 * Every field of the result is a PURE function of the request: the same request
 * always yields the same text, providerRequestId, and usage. There is no
 * wall-clock time and no randomness — latency is injected via the constructor,
 * and text is derived from a sha256 fingerprint of the request. This is what
 * makes runner/export snapshots reproducible.
 *
 * The mock intentionally does NOT simulate caching (cachedTokens is always 0)
 * and treats `seed` as metadata only — the seed does not alter the generated
 * text, so a seeded and unseeded request produce identical output.
 */
export class MockAdapter implements ProviderAdapter {
  readonly id: string
  readonly supports: { seed: boolean; cacheControl: boolean }
  private readonly latencyMs: number

  constructor(opts?: MockAdapterOptions) {
    this.id = opts?.id ?? 'mock'
    this.supports = opts?.supports ?? { seed: true, cacheControl: false }
    this.latencyMs = opts?.latencyMs ?? 0
  }

  async generate(req: GenerateRequest): Promise<GenerateResult> {
    // Fingerprint the request content that determines the response. The `|`
    // delimiter is arbitrary but must be stable across runs. This is a
    // convenience fingerprint, not a collision-proof encoding, which is fine
    // for a test double: any content change still changes the hash.
    const fingerprintInput = [
      req.model,
      req.systemPrompt ?? '',
      req.documents.join('|'),
      req.userContent,
    ].join('|')
    const hash = createHash('sha256').update(fingerprintInput).digest('hex').slice(0, 12)

    const text = `ECHO:${hash}`

    const promptTokens =
      estimateTokens(req.systemPrompt ?? '') +
      req.documents.reduce((sum, doc) => sum + estimateTokens(doc), 0) +
      estimateTokens(req.userContent)

    return {
      text,
      // The mock does not simulate reasoning: no trace, no reasoning tokens.
      reasoning: '',
      usage: {
        promptTokens,
        completionTokens: estimateTokens(text),
        cachedTokens: 0,
        reasoningTokens: 0,
      },
      meta: {
        providerRequestId: `mock-${hash}`,
        model: req.model,
        finishReason: 'stop',
        seedApplied: this.supports.seed && req.seed !== undefined,
        latencyMs: this.latencyMs,
      },
    }
  }
}
