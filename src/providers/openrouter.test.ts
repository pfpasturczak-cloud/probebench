import { describe, it, expect } from 'vitest'
import { OpenRouterAdapter, capabilitiesFor } from './openrouter.js'
import type { GenerateRequest } from './types.js'

/** A canned OpenRouter chat-completions response for the fetch stub. */
const cannedResponse = {
  id: 'gen-abc123',
  model: 'anthropic/claude-opus-4.8',
  choices: [
    { finish_reason: 'stop', message: { role: 'assistant', content: 'hello' } },
  ],
  usage: {
    prompt_tokens: 1000,
    completion_tokens: 5,
    total_tokens: 1005,
    prompt_tokens_details: { cached_tokens: 900 },
  },
}

/**
 * Build a stub `fetch` that records the last request and returns a canned
 * response. No network is ever touched.
 */
function stubFetch(opts?: {
  response?: unknown
  ok?: boolean
  status?: number
}) {
  const calls: { url: string; init: RequestInit }[] = []
  const impl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    return {
      ok: opts?.ok ?? true,
      status: opts?.status ?? 200,
      json: async () => opts?.response ?? cannedResponse,
      text: async () => JSON.stringify(opts?.response ?? cannedResponse),
    }
  }) as unknown as typeof fetch
  return { impl, calls }
}

/** The parsed JSON body of the (single) recorded request. */
function bodyOf(calls: { init: RequestInit }[], i = 0): Record<string, unknown> {
  return JSON.parse(calls[i]!.init.body as string)
}

function baseRequest(overrides?: Partial<GenerateRequest>): GenerateRequest {
  return {
    model: 'anthropic/claude-opus-4.8',
    systemPrompt: 'You are a helpful assistant.',
    documents: ['Document one contents.', 'Document two contents.'],
    userContent: 'What is the answer?',
    params: { temperature: 0, maxTokens: 256 },
    ...overrides,
  }
}

describe('capabilitiesFor', () => {
  it('returns seed:false, cacheControl:true for anthropic models', () => {
    expect(capabilitiesFor('anthropic/claude-opus-4.8')).toEqual({
      seed: false,
      cacheControl: true,
    })
  })

  it('returns seed:true, cacheControl:false for non-anthropic models', () => {
    expect(capabilitiesFor('openai/gpt-5.5-20260423')).toEqual({
      seed: true,
      cacheControl: false,
    })
    expect(capabilitiesFor('google/gemini-3-pro')).toEqual({
      seed: true,
      cacheControl: false,
    })
  })
})

describe('OpenRouterAdapter', () => {
  it('exposes an id derived from the model and capabilities from the model', () => {
    const { impl } = stubFetch()
    const adapter = new OpenRouterAdapter({
      apiKey: 'test-key',
      model: 'anthropic/claude-opus-4.8',
      fetchImpl: impl,
    })
    expect(adapter.id).toBe('openrouter:anthropic/claude-opus-4.8')
    expect(adapter.supports).toEqual({ seed: false, cacheControl: true })
  })

  it('POSTs to the correct URL with auth + JSON headers and a well-formed body', async () => {
    const { impl, calls } = stubFetch()
    const adapter = new OpenRouterAdapter({
      apiKey: 'test-key',
      model: 'anthropic/claude-opus-4.8',
      fetchImpl: impl,
    })
    await adapter.generate(baseRequest())

    expect(calls).toHaveLength(1)
    expect(calls[0]!.url).toBe(
      'https://openrouter.ai/api/v1/chat/completions',
    )
    const init = calls[0]!.init
    expect(init.method).toBe('POST')
    const headers = init.headers as Record<string, string>
    expect(headers['Authorization']).toBe('Bearer test-key')
    expect(headers['Content-Type']).toBe('application/json')

    const body = bodyOf(calls)
    expect(body.model).toBe('anthropic/claude-opus-4.8')
    expect(Array.isArray(body.messages)).toBe(true)
    expect(body.max_tokens).toBe(256)
    expect(body.temperature).toBe(0)
  })

  it('assembles a system message and a user message containing documents + userContent', async () => {
    const { impl, calls } = stubFetch()
    const adapter = new OpenRouterAdapter({
      apiKey: 'test-key',
      model: 'anthropic/claude-opus-4.8',
      fetchImpl: impl,
    })
    await adapter.generate(baseRequest())

    const messages = bodyOf(calls).messages as {
      role: string
      content: string
    }[]
    expect(messages[0]).toEqual({
      role: 'system',
      content: 'You are a helpful assistant.',
    })
    expect(messages[1]!.role).toBe('user')
    // Documents come first (cacheable material at the front), then userContent.
    expect(messages[1]!.content).toContain('Document one contents.')
    expect(messages[1]!.content).toContain('Document two contents.')
    expect(messages[1]!.content).toContain('What is the answer?')
    const docIdx = messages[1]!.content.indexOf('Document one')
    const userIdx = messages[1]!.content.indexOf('What is the answer?')
    expect(docIdx).toBeLessThan(userIdx)
  })

  it('omits the system message when systemPrompt is null', async () => {
    const { impl, calls } = stubFetch()
    const adapter = new OpenRouterAdapter({
      apiKey: 'test-key',
      model: 'anthropic/claude-opus-4.8',
      fetchImpl: impl,
    })
    await adapter.generate(baseRequest({ systemPrompt: null }))

    const messages = bodyOf(calls).messages as { role: string }[]
    expect(messages.every((m) => m.role !== 'system')).toBe(true)
    expect(messages[0]!.role).toBe('user')
  })

  it('sends top_p only when provided', async () => {
    const { impl, calls } = stubFetch()
    const adapter = new OpenRouterAdapter({
      apiKey: 'test-key',
      model: 'openai/gpt-5.5-20260423',
      fetchImpl: impl,
    })
    await adapter.generate(
      baseRequest({
        model: 'openai/gpt-5.5-20260423',
        params: { temperature: 0.7, maxTokens: 100, topP: 0.9 },
      }),
    )
    expect(bodyOf(calls).top_p).toBe(0.9)
  })

  describe('anthropic model with documents', () => {
    it('includes top-level cache_control and omits seed even when provided', async () => {
      const { impl, calls } = stubFetch()
      const adapter = new OpenRouterAdapter({
        apiKey: 'test-key',
        model: 'anthropic/claude-opus-4.8',
        fetchImpl: impl,
      })
      expect(adapter.supports).toEqual({ seed: false, cacheControl: true })

      await adapter.generate(baseRequest({ seed: 7 }))

      const body = bodyOf(calls)
      expect(body.cache_control).toEqual({ type: 'ephemeral' })
      expect(body).not.toHaveProperty('seed')
    })
  })

  describe('anthropic model with no documents', () => {
    it('does not send cache_control (nothing to cache)', async () => {
      const { impl, calls } = stubFetch()
      const adapter = new OpenRouterAdapter({
        apiKey: 'test-key',
        model: 'anthropic/claude-opus-4.8',
        fetchImpl: impl,
      })
      await adapter.generate(baseRequest({ documents: [] }))
      expect(bodyOf(calls)).not.toHaveProperty('cache_control')
    })
  })

  describe('openai model with a seed', () => {
    it('includes seed and omits cache_control', async () => {
      const { impl, calls } = stubFetch()
      const adapter = new OpenRouterAdapter({
        apiKey: 'test-key',
        model: 'openai/gpt-5.5-20260423',
        fetchImpl: impl,
      })
      expect(adapter.supports).toEqual({ seed: true, cacheControl: false })

      await adapter.generate(
        baseRequest({ model: 'openai/gpt-5.5-20260423', seed: 7 }),
      )

      const body = bodyOf(calls)
      expect(body.seed).toBe(7)
      expect(body).not.toHaveProperty('cache_control')
    })

    it('omits seed when none is provided even though the model supports it', async () => {
      const { impl, calls } = stubFetch()
      const adapter = new OpenRouterAdapter({
        apiKey: 'test-key',
        model: 'openai/gpt-5.5-20260423',
        fetchImpl: impl,
      })
      await adapter.generate(baseRequest({ model: 'openai/gpt-5.5-20260423' }))
      expect(bodyOf(calls)).not.toHaveProperty('seed')
    })
  })

  describe('reasoning request mapping', () => {
    it('includes reasoning:{effort} when params.reasoning.effort is set', async () => {
      const { impl, calls } = stubFetch()
      const adapter = new OpenRouterAdapter({
        apiKey: 'test-key',
        model: 'openai/gpt-5.5-20260423',
        fetchImpl: impl,
      })
      await adapter.generate(
        baseRequest({
          model: 'openai/gpt-5.5-20260423',
          params: { temperature: 0, maxTokens: 256, reasoning: { effort: 'high' } },
        }),
      )
      expect(bodyOf(calls).reasoning).toEqual({ effort: 'high' })
    })

    it('maps maxTokens -> max_tokens inside the reasoning object', async () => {
      const { impl, calls } = stubFetch()
      const adapter = new OpenRouterAdapter({
        apiKey: 'test-key',
        model: 'openai/gpt-5.5-20260423',
        fetchImpl: impl,
      })
      await adapter.generate(
        baseRequest({
          model: 'openai/gpt-5.5-20260423',
          params: { temperature: 0, maxTokens: 256, reasoning: { maxTokens: 2000 } },
        }),
      )
      expect(bodyOf(calls).reasoning).toEqual({ max_tokens: 2000 })
    })

    it('passes exclude through and includes only the set sub-fields', async () => {
      const { impl, calls } = stubFetch()
      const adapter = new OpenRouterAdapter({
        apiKey: 'test-key',
        model: 'openai/gpt-5.5-20260423',
        fetchImpl: impl,
      })
      await adapter.generate(
        baseRequest({
          model: 'openai/gpt-5.5-20260423',
          params: {
            temperature: 0,
            maxTokens: 256,
            reasoning: { effort: 'low', exclude: true },
          },
        }),
      )
      expect(bodyOf(calls).reasoning).toEqual({ effort: 'low', exclude: true })
    })

    it('omits the reasoning field entirely when params.reasoning is absent', async () => {
      const { impl, calls } = stubFetch()
      const adapter = new OpenRouterAdapter({
        apiKey: 'test-key',
        model: 'openai/gpt-5.5-20260423',
        fetchImpl: impl,
      })
      await adapter.generate(baseRequest({ model: 'openai/gpt-5.5-20260423' }))
      expect(bodyOf(calls)).not.toHaveProperty('reasoning')
    })
  })

  describe('reasoning response parsing', () => {
    it('parses message.reasoning and completion_tokens_details.reasoning_tokens', async () => {
      const { impl } = stubFetch({
        response: {
          id: 'gen-r',
          model: 'openai/gpt-5.5-20260423',
          choices: [
            {
              finish_reason: 'stop',
              message: { content: 'answer', reasoning: 'let me think...' },
            },
          ],
          usage: {
            prompt_tokens: 10,
            completion_tokens: 20,
            total_tokens: 30,
            completion_tokens_details: { reasoning_tokens: 12 },
          },
        },
      })
      const adapter = new OpenRouterAdapter({
        apiKey: 'test-key',
        model: 'openai/gpt-5.5-20260423',
        fetchImpl: impl,
      })
      const res = await adapter.generate(
        baseRequest({ model: 'openai/gpt-5.5-20260423' }),
      )
      expect(res.reasoning).toBe('let me think...')
      expect(res.usage.reasoningTokens).toBe(12)
    })

    it('defaults reasoning to "" and reasoningTokens to 0 when absent', async () => {
      const { impl } = stubFetch({
        response: {
          id: 'gen-r2',
          model: 'openai/gpt-5.5-20260423',
          choices: [{ finish_reason: 'stop', message: { content: 'answer' } }],
          usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 },
        },
      })
      const adapter = new OpenRouterAdapter({
        apiKey: 'test-key',
        model: 'openai/gpt-5.5-20260423',
        fetchImpl: impl,
      })
      const res = await adapter.generate(
        baseRequest({ model: 'openai/gpt-5.5-20260423' }),
      )
      expect(res.reasoning).toBe('')
      expect(res.usage.reasoningTokens).toBe(0)
    })
  })

  it('always sends usage.include:true to get cached token accounting', async () => {
    const { impl, calls } = stubFetch()
    const adapter = new OpenRouterAdapter({
      apiKey: 'test-key',
      model: 'anthropic/claude-opus-4.8',
      fetchImpl: impl,
    })
    await adapter.generate(baseRequest())
    expect(bodyOf(calls).usage).toEqual({ include: true })
  })

  it('parses the canned response into a GenerateResult', async () => {
    const { impl } = stubFetch()
    const adapter = new OpenRouterAdapter({
      apiKey: 'test-key',
      model: 'anthropic/claude-opus-4.8',
      fetchImpl: impl,
      now: (() => {
        let t = 1000
        return () => {
          const v = t
          t = 1200
          return v
        }
      })(),
    })

    const res = await adapter.generate(baseRequest())
    expect(res.text).toBe('hello')
    expect(res.meta.providerRequestId).toBe('gen-abc123')
    expect(res.meta.finishReason).toBe('stop')
    expect(res.meta.model).toBe('anthropic/claude-opus-4.8')
    expect(res.usage.promptTokens).toBe(1000)
    expect(res.usage.completionTokens).toBe(5)
    expect(res.usage.cachedTokens).toBe(900)
  })

  it('defaults cachedTokens to 0 when prompt_tokens_details is absent', async () => {
    const { impl } = stubFetch({
      response: {
        id: 'gen-x',
        model: 'openai/gpt-5.5-20260423',
        choices: [{ finish_reason: 'stop', message: { content: 'hi' } }],
        usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 },
      },
    })
    const adapter = new OpenRouterAdapter({
      apiKey: 'test-key',
      model: 'openai/gpt-5.5-20260423',
      fetchImpl: impl,
    })
    const res = await adapter.generate(
      baseRequest({ model: 'openai/gpt-5.5-20260423' }),
    )
    expect(res.usage.cachedTokens).toBe(0)
  })

  it('falls back to req.model when the response omits model', async () => {
    const { impl } = stubFetch({
      response: {
        id: 'gen-x',
        choices: [{ finish_reason: 'stop', message: { content: 'hi' } }],
        usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 },
      },
    })
    const adapter = new OpenRouterAdapter({
      apiKey: 'test-key',
      model: 'openai/gpt-5.5-20260423',
      fetchImpl: impl,
    })
    const res = await adapter.generate(
      baseRequest({ model: 'openai/gpt-5.5-20260423' }),
    )
    expect(res.meta.model).toBe('openai/gpt-5.5-20260423')
  })

  describe('seedApplied', () => {
    it('is true only when a seed is both supported and provided', async () => {
      const { impl } = stubFetch()
      const adapter = new OpenRouterAdapter({
        apiKey: 'test-key',
        model: 'openai/gpt-5.5-20260423',
        fetchImpl: impl,
      })
      const res = await adapter.generate(
        baseRequest({ model: 'openai/gpt-5.5-20260423', seed: 7 }),
      )
      expect(res.meta.seedApplied).toBe(true)
    })

    it('is false when the provider does not support seed even if provided', async () => {
      const { impl } = stubFetch()
      const adapter = new OpenRouterAdapter({
        apiKey: 'test-key',
        model: 'anthropic/claude-opus-4.8',
        fetchImpl: impl,
      })
      const res = await adapter.generate(baseRequest({ seed: 7 }))
      expect(res.meta.seedApplied).toBe(false)
    })

    it('is false when supported but no seed is provided', async () => {
      const { impl } = stubFetch()
      const adapter = new OpenRouterAdapter({
        apiKey: 'test-key',
        model: 'openai/gpt-5.5-20260423',
        fetchImpl: impl,
      })
      const res = await adapter.generate(
        baseRequest({ model: 'openai/gpt-5.5-20260423' }),
      )
      expect(res.meta.seedApplied).toBe(false)
    })
  })

  it('measures latency using the injected clock', async () => {
    const { impl } = stubFetch()
    let t = 1000
    const now = () => {
      const v = t
      t = 1200
      return v
    }
    const adapter = new OpenRouterAdapter({
      apiKey: 'test-key',
      model: 'anthropic/claude-opus-4.8',
      fetchImpl: impl,
      now,
    })
    const res = await adapter.generate(baseRequest())
    expect(res.meta.latencyMs).toBe(200)
  })

  it('throws a clear error including the status on a non-OK response', async () => {
    const { impl } = stubFetch({ ok: false, status: 429, response: { error: 'rate limited' } })
    const adapter = new OpenRouterAdapter({
      apiKey: 'test-key',
      model: 'anthropic/claude-opus-4.8',
      fetchImpl: impl,
    })
    await expect(adapter.generate(baseRequest())).rejects.toThrow(/429/)
  })

  it('throws including the status on a 500 response', async () => {
    const { impl } = stubFetch({ ok: false, status: 500 })
    const adapter = new OpenRouterAdapter({
      apiKey: 'test-key',
      model: 'anthropic/claude-opus-4.8',
      fetchImpl: impl,
    })
    await expect(adapter.generate(baseRequest())).rejects.toThrow(/500/)
  })
})
