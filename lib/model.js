// Talks to any service with an OpenAI-style chat endpoint: Ollama on this computer, OpenAI, Groq and others.

// Two calls in a row must fit inside Vercel's 60 second limit (see vercel.json).
const TIMEOUT_MS = 27_000
const LONGEST_ANSWER_TOKENS = 500

export const settingsFrom = (env) => ({
  url: env.MODEL_URL || 'http://127.0.0.1:11434/v1',
  name: env.MODEL_NAME || 'qwen3.5:4b',
  key: env.MODEL_KEY || '',
  effort: env.MODEL_EFFORT ?? 'none', // 'none' turns off hidden thinking, so replies are quick enough to speak
})

const GATEWAY = 'https://ai-gateway.vercel.sh/v1'

// A public copy must not start half set up: without a code, anyone could spend the owner's model credit.
export function publicSettings(env) {
  const missing = ['MODEL_NAME', 'APP_CODE'].filter((name) => !env[name])
  if (missing.length) throw new Error(`Set ${missing.join(', ')} first.`)
  return settingsFrom({ ...env, MODEL_URL: env.MODEL_URL || GATEWAY, MODEL_EFFORT: env.MODEL_EFFORT ?? '' })
}

// Vercel signs each request for its own gateway, so no key is stored. No other service may see that token.
export const tokenFor = (url, token) => (url === GATEWAY ? token : undefined)

const toSchema = (shape) => ({
  type: 'object',
  properties: Object.fromEntries(Object.entries(shape).map(([key, type]) => [key, { type }])),
  required: Object.keys(shape),
  additionalProperties: false,
})

function readJson(content, shape) {
  try {
    const value = JSON.parse(content)
    const fits = Object.entries(shape).every(([key, type]) => (type === 'integer' ? Number.isInteger(value[key]) : typeof value[key] === type))
    if (fits) return value
  } catch { /* handled below, together with JSON of the wrong shape */ }
  throw new Error('The model gave an unusable answer. Try again.')
}

export function createModel({ url, name, key, effort }, send = fetch) {
  return async function ask({ messages, shape, temperature = 0.7, key: requestKey = key }) {
    const body = {
      model: name, messages, temperature, max_tokens: LONGEST_ANSWER_TOKENS,
      ...(effort && { reasoning_effort: effort }),
      ...(shape && { response_format: { type: 'json_schema', json_schema: { name: 'answer', strict: true, schema: toSchema(shape) } } }),
    }
    let response
    try {
      response = await send(`${url}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(requestKey && { authorization: `Bearer ${requestKey}` }) },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
    } catch (error) {
      throw new Error('I could not reach the model, or it took too long. Try again.', { cause: error })
    }
    if (response.status === 401) throw new Error('The model service refused the key. Check MODEL_KEY.')
    if (response.status === 402) throw new Error('This page has used up its AI credit for now.')
    if (response.status === 429) throw new Error('The model is busy. Wait a minute, then try again.')
    if (!response.ok) throw new Error(`The model service failed with status ${response.status}.`)
    const content = (await response.json()).choices?.[0]?.message?.content?.trim()
    if (!content) throw new Error('The model gave an unusable answer. Try again.')
    return shape ? readJson(content, shape) : content
  }
}
