import type { ChatAgentId } from '../domain/agent'

export type AgentTextEnv = {
  LLM_BASE_URL?: string
  LLM_API_KEY?: string
  LLM_TEXT_MODEL: string
  OPENAI_API_KEY?: string
  OPENAI_BASE_URL: string
  OPENAI_MODEL: string
  GEMINI_API_KEY?: string
  GEMINI_MODEL: string
  GEMINI_JUDGE_MODEL?: string
  GEMINI_API_HOST: string
  GEMINI_API_PORT: number
  GEMINI_PROXY_TOKEN?: string
}

const GOOGLE_GEMINI_HOST = 'generativelanguage.googleapis.com'

function isGoogleGeminiHost(host: string) {
  return host === GOOGLE_GEMINI_HOST || host.endsWith('.googleapis.com')
}

export function agentReady(env: AgentTextEnv) {
  return {
    nora: Boolean(env.LLM_BASE_URL && env.LLM_API_KEY),
    chatgpt: Boolean(env.OPENAI_API_KEY),
    gemini: Boolean(env.GEMINI_API_KEY),
  }
}

export type GeminiTextOptions = {
  thinkingBudget?: number
  maxOutputTokens?: number
  timeoutMs?: number
}

/** Judge calls keep a thinking budget. A short rewrite can turn it off. */
export function geminiGeneration(model: string, options?: GeminiTextOptions) {
  const thinkingBudget = options?.thinkingBudget ?? (/flash/i.test(model) ? 0 : 4096)
  return {
    temperature: 0.1,
    maxOutputTokens: options?.maxOutputTokens ?? 8192,
    responseMimeType: 'application/json' as const,
    thinkingConfig: { thinkingBudget },
  }
}

export async function completeAgentText(
  env: AgentTextEnv,
  agent: ChatAgentId,
  system: string,
  user: string,
  signal?: AbortSignal,
  model?: string,
  gemini?: GeminiTextOptions,
) {
  if (agent === 'chatgpt') return completeOpenAi(env, system, user, signal)
  if (agent === 'gemini') return completeGemini(env, system, user, signal, model, gemini)
  return completeNora(env, system, user, signal)
}

async function completeNora(env: AgentTextEnv, system: string, user: string, signal?: AbortSignal) {
  const baseUrl = env.LLM_BASE_URL?.replace(/\/$/, '').replace(/\/v1$/, '')
  if (!baseUrl || !env.LLM_API_KEY) throw new Error('Локальная модель не настроена')
  const response = await fetch(`${baseUrl}/api/chat`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.LLM_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: env.LLM_TEXT_MODEL,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      stream: false,
      think: false,
      options: { num_ctx: noraContextSize(system, user), num_predict: 1200, temperature: 0.1 },
    }),
    signal: linkedSignal(signal, 180_000),
  })
  if (!response.ok) throw new Error('Локальная модель не ответила')
  const payload = await response.json() as { message?: { content?: unknown; thinking?: unknown } }
  const content = typeof payload.message?.content === 'string' ? payload.message.content.trim() : ''
  const thinking = typeof payload.message?.thinking === 'string' ? payload.message.thinking.trim() : ''
  const text = content || thinking
  if (!text) throw new Error('Локальная модель ничего не ответила')
  return text
}

async function completeOpenAi(env: AgentTextEnv, system: string, user: string, signal?: AbortSignal) {
  if (!env.OPENAI_API_KEY) throw new Error('Ключ ChatGPT не задан')
  const base = env.OPENAI_BASE_URL.replace(/\/$/, '')
  const response = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.OPENAI_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: env.OPENAI_MODEL,
      temperature: 0.1,
      max_tokens: 1200,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    }),
    signal: linkedSignal(signal, 60_000),
  })
  if (!response.ok) throw new Error('ChatGPT не ответил')
  const payload = await response.json() as { choices?: Array<{ message?: { content?: unknown } }> }
  const text = payload.choices?.[0]?.message?.content
  if (typeof text !== 'string' || !text.trim()) throw new Error('ChatGPT ничего не ответил')
  return text
}

async function completeGemini(env: AgentTextEnv, system: string, user: string, signal?: AbortSignal, requested?: string, options?: GeminiTextOptions) {
  if (!env.GEMINI_API_KEY) throw new Error('Ключ Gemini не задан')
  const model = requested?.trim() || env.GEMINI_JUDGE_MODEL?.trim() || 'gemini-4-carbon'
  const path = `/v1beta/models/${encodeURIComponent(model)}:generateContent`
  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: 'user', parts: [{ text: user }] }],
    generationConfig: geminiGeneration(model, options),
  })
  const targets = [{ host: env.GEMINI_API_HOST, port: env.GEMINI_API_PORT }]
  if (!isGoogleGeminiHost(env.GEMINI_API_HOST)) targets.push({ host: GOOGLE_GEMINI_HOST, port: 443 })
  let failed = false
  let unavailable = ''
  for (const target of targets) {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'x-goog-api-key': env.GEMINI_API_KEY,
    }
    if (env.GEMINI_PROXY_TOKEN && !isGoogleGeminiHost(target.host)) {
      headers.Authorization = `Bearer ${env.GEMINI_PROXY_TOKEN}`
      headers['X-Gemini-Proxy-Token'] = env.GEMINI_PROXY_TOKEN
    }
    try {
      const response = await fetch(`https://${target.host}:${target.port}${path}`, {
        method: 'POST',
        headers,
        body,
        signal: linkedSignal(signal, options?.timeoutMs ?? 180_000),
      })
      if (!response.ok) {
        const detail = await response.text()
        if (detail.includes('no longer available')) unavailable = `Модель ${model} этому ключу недоступна.`
        failed = true
        continue
      }
      const payload = await response.json() as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: unknown; thought?: unknown }> } }>
      }
      const text = (payload.candidates?.[0]?.content?.parts ?? [])
        .flatMap((part) => (part.thought === true || typeof part.text !== 'string' ? [] : [part.text]))
        .join('')
        .trim()
      if (text) return text
      failed = true
    } catch (error) {
      if (signal?.aborted || (error instanceof Error && error.name === 'AbortError')) throw error
      failed = true
    }
  }
  throw new Error(unavailable || (failed ? 'Gemini не ответил' : 'Ключ Gemini не задан'))
}

/** A company review of twenty notices does not fit the short context, so the model answers in prose. */
export function noraContextSize(system: string, user: string) {
  const chars = system.length + user.length
  if (chars > 12_000) return 32_768
  if (chars > 6_000) return 16_384
  return 8192
}

function linkedSignal(signal: AbortSignal | undefined, timeoutMs: number) {
  const timeout = AbortSignal.timeout(timeoutMs)
  return signal ? AbortSignal.any([signal, timeout]) : timeout
}
