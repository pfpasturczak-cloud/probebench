import { describe, it, expect } from 'vitest'
import { MockAdapter } from './mock.js'
import type { GenerateRequest } from './types.js'
import { estimateTokens } from '../core/tokens.js'

function baseRequest(overrides?: Partial<GenerateRequest>): GenerateRequest {
  return {
    model: 'test/model-a',
    systemPrompt: 'You are a helpful assistant.',
    documents: ['Document one contents.', 'Document two contents.'],
    userContent: 'What is the answer?',
    params: { temperature: 0, maxTokens: 256 },
    ...overrides,
  }
}

describe('MockAdapter', () => {
  it('exposes id and supports flags with sensible defaults', () => {
    const adapter = new MockAdapter()
    expect(adapter.id).toBe('mock')
    expect(adapter.supports).toEqual({ seed: true, cacheControl: false })
  })

  it('honors constructor overrides for id, supports, and latency', async () => {
    const adapter = new MockAdapter({
      id: 'mock-2',
      supports: { seed: false, cacheControl: true },
      latencyMs: 42,
    })
    expect(adapter.id).toBe('mock-2')
    expect(adapter.supports).toEqual({ seed: false, cacheControl: true })
    const res = await adapter.generate(baseRequest())
    expect(res.meta.latencyMs).toBe(42)
  })

  it('produces deterministic text and providerRequestId across identical calls', async () => {
    const adapter = new MockAdapter()
    const a = await adapter.generate(baseRequest())
    const b = await adapter.generate(baseRequest())
    expect(a.text).toBe(b.text)
    expect(a.meta.providerRequestId).toBe(b.meta.providerRequestId)
    // text is a stable, non-empty ECHO fingerprint.
    expect(a.text).toMatch(/^ECHO:[0-9a-f]{12}$/)
    expect(a.meta.providerRequestId).toMatch(/^mock-[0-9a-f]{12}$/)
  })

  it('changes text when userContent differs', async () => {
    const adapter = new MockAdapter()
    const a = await adapter.generate(baseRequest())
    const b = await adapter.generate(baseRequest({ userContent: 'A different question.' }))
    expect(a.text).not.toBe(b.text)
    expect(a.meta.providerRequestId).not.toBe(b.meta.providerRequestId)
  })

  it('changes text when any hashed field differs (model, systemPrompt, documents)', async () => {
    const adapter = new MockAdapter()
    const base = await adapter.generate(baseRequest())
    const model = await adapter.generate(baseRequest({ model: 'test/model-b' }))
    const sys = await adapter.generate(baseRequest({ systemPrompt: 'Different system.' }))
    const docs = await adapter.generate(baseRequest({ documents: ['Only one doc.'] }))
    expect(model.text).not.toBe(base.text)
    expect(sys.text).not.toBe(base.text)
    expect(docs.text).not.toBe(base.text)
  })

  it('treats a null systemPrompt distinctly and does not throw', async () => {
    const adapter = new MockAdapter()
    const res = await adapter.generate(baseRequest({ systemPrompt: null }))
    expect(res.text).toMatch(/^ECHO:[0-9a-f]{12}$/)
  })

  it('computes promptTokens from system + documents + userContent', async () => {
    const adapter = new MockAdapter()
    const req = baseRequest()
    const res = await adapter.generate(req)
    const expected =
      estimateTokens(req.systemPrompt ?? '') +
      req.documents.reduce((sum, doc) => sum + estimateTokens(doc), 0) +
      estimateTokens(req.userContent)
    expect(res.usage.promptTokens).toBe(expected)
  })

  it('treats a null systemPrompt as contributing zero prompt tokens', async () => {
    const adapter = new MockAdapter()
    const req = baseRequest({ systemPrompt: null, documents: [], userContent: 'abcd' })
    const res = await adapter.generate(req)
    // 'abcd' => 1 token, everything else 0.
    expect(res.usage.promptTokens).toBe(1)
  })

  it('reports completionTokens matching the generated text and zero cachedTokens', async () => {
    const adapter = new MockAdapter()
    const res = await adapter.generate(baseRequest())
    expect(res.usage.completionTokens).toBe(estimateTokens(res.text))
    expect(res.usage.completionTokens).toBeGreaterThan(0)
    expect(res.usage.cachedTokens).toBe(0)
  })

  it('does not simulate reasoning: empty reasoning and zero reasoningTokens', async () => {
    const adapter = new MockAdapter()
    const res = await adapter.generate(baseRequest())
    expect(res.reasoning).toBe('')
    expect(res.usage.reasoningTokens).toBe(0)
  })

  it('sets seedApplied true only when supports.seed AND a seed is provided', async () => {
    const seeded = new MockAdapter({ supports: { seed: true, cacheControl: false } })
    const res = await seeded.generate(baseRequest({ seed: 7 }))
    expect(res.meta.seedApplied).toBe(true)
  })

  it('sets seedApplied false when seed is omitted', async () => {
    const seeded = new MockAdapter({ supports: { seed: true, cacheControl: false } })
    const res = await seeded.generate(baseRequest())
    expect(res.meta.seedApplied).toBe(false)
  })

  it('sets seedApplied false when supports.seed is false even if a seed is provided', async () => {
    const noSeed = new MockAdapter({ supports: { seed: false, cacheControl: false } })
    const res = await noSeed.generate(baseRequest({ seed: 7 }))
    expect(res.meta.seedApplied).toBe(false)
  })

  it('echoes the request model and reports a stop finishReason', async () => {
    const adapter = new MockAdapter()
    const res = await adapter.generate(baseRequest({ model: 'test/model-c' }))
    expect(res.meta.model).toBe('test/model-c')
    expect(res.meta.finishReason).toBe('stop')
  })

  it('reports the injected latency (defaulting to 0)', async () => {
    const zero = new MockAdapter()
    const res = await zero.generate(baseRequest())
    expect(res.meta.latencyMs).toBe(0)
  })

  it('is a pure function of the request: seed does not affect text', async () => {
    const adapter = new MockAdapter()
    const withSeed = await adapter.generate(baseRequest({ seed: 99 }))
    const withoutSeed = await adapter.generate(baseRequest())
    // Seed is metadata only in the mock; hashed text ignores it.
    expect(withSeed.text).toBe(withoutSeed.text)
  })
})
