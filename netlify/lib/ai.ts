/**
 * AI provider cascade. Tries each configured provider in order and returns the
 * first answer. Keys never leave the server.
 *
 * Model ids drift on free tiers; set AI_PROVIDER_ORDER (e.g. "groq,gemini") to
 * reorder, and check the function log, which names each provider's failure.
 */
import { env } from './env.ts'

type Provider = { name: string; type: 'gemini' | 'groq' | 'openrouter' | 'cohere'; model: string }

const PROVIDERS: Provider[] = [
  { name: 'Gemini Flash', type: 'gemini', model: 'gemini-flash-latest' },
  { name: 'Gemini 2.5 Flash', type: 'gemini', model: 'gemini-2.5-flash' },
  { name: 'Gemini 2.5 Flash Lite', type: 'gemini', model: 'gemini-2.5-flash-lite' },
  { name: 'Groq Llama 3.3 70B', type: 'groq', model: 'llama-3.3-70b-versatile' },
  { name: 'Groq Llama 3.1 8B', type: 'groq', model: 'llama-3.1-8b-instant' },
  { name: 'OpenRouter Gemma', type: 'openrouter', model: 'google/gemma-3-27b-it:free' },
  { name: 'Cohere Command R', type: 'cohere', model: 'command-r-08-2024' },
]

const SYSTEM = 'You are a film, TV and anime expert. Respond with valid JSON only — no markdown, no commentary.'

function keyFor(type: Provider['type']) {
  return env.ai[type]
}

async function post(url: string, body: unknown, headers: Record<string, string>, timeoutMs: number) {
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), timeoutMs)
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: ctl.signal,
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return (await res.json()) as Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
  } finally {
    clearTimeout(timer)
  }
}

async function call(p: Provider, prompt: string, timeoutMs: number): Promise<string> {
  const key = keyFor(p.type)
  if (p.type === 'gemini') {
    const d = await post(
      `https://generativelanguage.googleapis.com/v1beta/models/${p.model}:generateContent`,
      {
        systemInstruction: { parts: [{ text: SYSTEM }] },
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.8 },
      },
      { 'x-goog-api-key': key },
      timeoutMs,
    )
    return d?.candidates?.[0]?.content?.parts?.map((x: { text?: string }) => x.text ?? '').join('') ?? ''
  }
  const messages = [
    { role: 'system', content: SYSTEM },
    { role: 'user', content: prompt },
  ]
  if (p.type === 'cohere') {
    const d = await post('https://api.cohere.com/v2/chat', { model: p.model, messages, temperature: 0.8 }, { Authorization: `Bearer ${key}` }, timeoutMs)
    return (d?.message?.content ?? []).map((c: { text?: string }) => c.text ?? '').join('')
  }
  const url = p.type === 'groq' ? 'https://api.groq.com/openai/v1/chat/completions' : 'https://openrouter.ai/api/v1/chat/completions'
  const d = await post(url, { model: p.model, messages, temperature: 0.8, max_tokens: 4096 }, { Authorization: `Bearer ${key}` }, timeoutMs)
  return d?.choices?.[0]?.message?.content ?? ''
}

export const aiConfigured = () => PROVIDERS.some((p) => keyFor(p.type))

/** Runs the cascade inside a time budget. Returns the text and who answered. */
export async function askAI(prompt: string, budgetMs: number): Promise<{ text: string; provider: string }> {
  const deadline = Date.now() + budgetMs
  const order = env.ai.order
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
  const ranked = order.length
    ? [...PROVIDERS].sort((a, b) => {
        const ia = order.indexOf(a.type)
        const ib = order.indexOf(b.type)
        return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib)
      })
    : PROVIDERS
  const errors: string[] = []
  for (const p of ranked) {
    if (!keyFor(p.type)) continue
    const left = deadline - Date.now()
    if (left < 1500) break
    try {
      const text = await call(p, prompt, Math.min(left, 9000))
      if (text.trim()) return { text, provider: p.name }
      errors.push(`${p.name}: empty answer`)
    } catch (err) {
      errors.push(`${p.name}: ${err instanceof Error ? err.message : err}`)
    }
  }
  console.warn('[ai] every provider failed:', errors.join(' | ') || 'no keys configured')
  throw new Error(errors.length ? 'Every AI provider failed — check the function log.' : 'No AI provider keys are configured.')
}

/** Pulls the first JSON value out of a model's answer, tolerating fences and trailing commas. */
export function extractJSON(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/)
  let raw = fenced ? fenced[1] : text
  const start = raw.search(/[[{]/)
  const end = Math.max(raw.lastIndexOf(']'), raw.lastIndexOf('}'))
  if (start < 0 || end < start) throw new Error('No JSON in the answer')
  raw = raw.slice(start, end + 1)
  try {
    return JSON.parse(raw)
  } catch {
    return JSON.parse(raw.replace(/,\s*([}\]])/g, '$1'))
  }
}
