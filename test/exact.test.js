import test from 'node:test'
import assert from 'node:assert/strict'
import { saysAny } from '../public/calls.js'
import { handle } from '../lib/api.js'
import { createGate } from '../lib/http.js'
import { createModel, publicSettings, tokenFor } from '../lib/model.js'

const turns = [{ who: 'caller', text: 'The Tuesday after this one' }, { who: 'agent', text: 'Booked for the 6th' }]
const base = { prompt: 'p', turns, at: 1, rule: 'Says the exact date' }

test('exact answers match whole numbers and any listed alternative', () => {
  assert.ok(saysAny('Tuesday the 13th', '13, thirteenth'))
  assert.ok(saysAny('the Thirteenth of January', '13, thirteenth'))
  assert.ok(!saysAny('the 16th at 5', '6'))
  assert.ok(!saysAny('room 130', '13'))
  assert.ok(!saysAny('the sixteenth', 'six'))
  assert.ok(!saysAny('it is now', 'no'))
  assert.ok(saysAny('Yes, six.', 'six'))
  assert.ok(saysAny('anything', ''))
})

test('a wrong date fails even if the AI judge would have passed it', async () => {
  const model = async ({ shape }) => (shape ? { why: 'It gave a date', pass: true } : 'Booked for the 16th')
  const result = await handle('run', { ...base, mustSay: '13, thirteenth' }, model)
  assert.equal(result.pass, false)
  assert.equal(result.why, 'It never says 13 or thirteenth.')
})

test('an exact answer lets a test catch a bad reply that the AI judge would miss', async () => {
  const model = async () => ({ why: 'It gave a date', pass: true })
  assert.equal((await handle('prove', base, model)).catchesOriginal, false)
  assert.equal((await handle('prove', { ...base, mustSay: '13' }, model)).catchesOriginal, true)
})

test('when there is one right answer the AI judge has no say', async () => {
  const model = async ({ shape }) => (shape ? { why: 'I do not like it', pass: false } : 'Booked for the 13th')
  const result = await handle('run', { ...base, mustSay: '13' }, model)
  assert.deepEqual(result, { reply: 'Booked for the 13th', pass: true, why: 'It says 13.' })
})

const post = (extra = {}) => ({ method: 'POST', route: 'prove', ip: '1.1.1.1', host: 'a.test', origin: 'http://a.test', type: 'application/json', body: base, ...extra })
const judge = async () => ({ why: 'w', pass: false })

test('the gate answers good requests and refuses other sites, methods and types', async () => {
  const gate = createGate(judge)
  assert.equal((await gate(post())).status, 200)
  assert.equal((await gate(post({ origin: 'http://evil.test' }))).status, 403)
  assert.equal((await gate(post({ origin: undefined }))).status, 403)
  assert.equal((await gate(post({ method: 'GET' }))).status, 405)
  assert.equal((await gate(post({ type: 'text/plain' }))).status, 415)
  assert.equal((await gate(post({ route: 'nope' }))).status, 404)
  assert.equal((await gate(post({ body: null }))).status, 400)
})

test('one visitor cannot use up the model, and is let back in later', async () => {
  let now = 0
  const gate = createGate(judge, { limit: 2, windowMs: 1000, clock: () => now })
  await gate(post()); await gate(post())
  assert.equal((await gate(post())).status, 429)
  assert.equal((await gate(post({ ip: '2.2.2.2' }))).status, 200)
  now = 1001
  assert.equal((await gate(post())).status, 200)
})

test('a public copy needs the access code, and wrong guesses use up the limit', async () => {
  const gate = createGate(judge, { code: 'sesame', limit: 2 })
  assert.equal((await gate(post({ code: 'guess' }))).status, 401)
  assert.equal((await gate(post({ code: 'sesame' }))).status, 200)
  assert.equal((await gate(post({ code: 'sesame' }))).status, 429)
})

test('a very long call is refused, so one request cannot cost much', async () => {
  const long = Array.from({ length: 6 }, () => ({ who: 'caller', text: 'x'.repeat(9000) }))
  await assert.rejects(handle('reply', { prompt: 'p', turns: long }, judge), { status: 400 })
})

test('a public copy refuses to start without a code and a model name', () => {
  const full = { MODEL_NAME: 'm', APP_CODE: 'c' }
  assert.equal(publicSettings(full).url, 'https://ai-gateway.vercel.sh/v1')
  for (const name of Object.keys(full)) assert.throws(() => publicSettings({ ...full, [name]: '' }), new RegExp(name))
})

test("Vercel's sign-in token only ever goes to Vercel's own gateway", () => {
  assert.equal(tokenFor('https://ai-gateway.vercel.sh/v1', 't'), 't')
  assert.equal(tokenFor('https://other.test/v1', 't'), undefined)
})

test('the token for this request is used in place of a stored key', async () => {
  let sent
  const send = async (url, options) => { sent = options.headers.authorization; return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'hi' } }] }) } }
  const gate = createGate(createModel({ url: 'http://x/v1', name: 'm', key: '', effort: '' }, send))
  await gate(post({ route: 'reply', key: 'fresh' }))
  assert.equal(sent, 'Bearer fresh')
})

test('a model failure is reported as such', async () => {
  const result = await createGate(async () => { throw new Error('The model is asleep.') })(post())
  assert.deepEqual(result, { status: 502, json: { error: 'The model is asleep.' } })
})
