import test from 'node:test'
import assert from 'node:assert/strict'
import { handle } from '../lib/api.js'
import { createModel } from '../lib/model.js'

const turns = [
  { who: 'agent', text: 'Hi' }, { who: 'caller', text: 'Not this Tuesday, the next one' }, { who: 'agent', text: 'Booked this Tuesday' },
]
const scripted = (...answers) => { const seen = []; const model = async (request) => { seen.push(request); return answers.shift() }; return { model, seen } }

test('a complaint becomes a rule, and the rule must fail the original bad reply', async () => {
  const { model } = scripted({ rule: 'Repeats the date', fix: 'Always repeat the date.' }, { why: 'Wrong date', pass: false })
  const result = await handle('complaint', { prompt: 'p', turns, at: 2, complaint: 'wrong Tuesday' }, model)
  assert.deepEqual(result, { rule: 'Repeats the date', fix: 'Always repeat the date.', catchesOriginal: true, why: 'Wrong date' })
})

test('a rule that passes the known bad reply is reported as blind', async () => {
  const { model } = scripted({ why: 'Looks fine', pass: true })
  assert.equal((await handle('prove', { turns, at: 2, rule: 'Is polite' }, model)).catchesOriginal, false)
})

test('a run answers from before the bad reply, so the model never sees it', async () => {
  const { model, seen } = scripted('Which Tuesday?', { why: 'Asked', pass: true })
  const result = await handle('run', { prompt: 'p', turns, at: 2, rule: 'Asks which Tuesday' }, model)
  assert.deepEqual(result, { reply: 'Which Tuesday?', pass: true, why: 'Asked' })
  assert.doesNotMatch(JSON.stringify(seen[0]), /Booked this Tuesday/)
})

test('a live call returns the next reply', async () => {
  const { model } = scripted('Hello there')
  assert.deepEqual(await handle('reply', { prompt: 'p', turns: turns.slice(0, 2) }, model), { reply: 'Hello there' })
})

test('finding a problem refuses a turn that is not an agent reply', async () => {
  const good = scripted({ at: 2, complaint: 'Wrong week' })
  assert.deepEqual(await handle('find', { prompt: 'p', turns }, good.model), { at: 2, complaint: 'Wrong week' })
  assert.deepEqual(await handle('find', { prompt: 'p', turns }, scripted({ at: 1, complaint: 'x' }).model), { at: -1, complaint: '' })
})

test('bad input is refused before the model is called', async () => {
  const never = async () => assert.fail('model was called')
  for (const [route, body] of [
    ['run', { prompt: '', turns, at: 2, rule: 'r' }], ['run', { prompt: 'p', turns: 'x', at: 2, rule: 'r' }],
    ['run', { prompt: 'p', turns: [{ who: 'robot', text: 'x' }], at: 0, rule: 'r' }],
    ['complaint', { prompt: 'p', turns, at: 1, complaint: 'c' }], ['reply', { prompt: 'p'.repeat(20001), turns }], ['nope', {}],
  ]) await assert.rejects(handle(route, body, never), { status: route === 'nope' ? 404 : 400 })
})

const respond = (status, body) => async () => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) })
const said = (content) => ({ choices: [{ message: { content } }] })
const settings = { url: 'http://x/v1', name: 'm', key: '', effort: '' }

test('the model client returns text, or checked JSON when a shape is asked for', async () => {
  const shape = { pass: 'boolean', why: 'string' }
  assert.equal(await createModel(settings, respond(200, said(' hi ')))({ messages: [] }), 'hi')
  assert.deepEqual(await createModel(settings, respond(200, said('{"pass":true,"why":"ok"}')))({ messages: [], shape }), { pass: true, why: 'ok' })
  await assert.rejects(createModel(settings, respond(200, said('{"pass":"yes"}')))({ messages: [], shape }), /unusable/)
  await assert.rejects(createModel(settings, respond(200, said('')))({ messages: [] }), /unusable/)
})

test('model failures explain themselves without leaking the provider response', async () => {
  await assert.rejects(createModel(settings, respond(401, { secret: 'abc' }))({ messages: [] }), (e) => /key/.test(e.message) && !/abc/.test(e.message))
  await assert.rejects(createModel(settings, respond(500, {}))({ messages: [] }), /500/)
  await assert.rejects(createModel(settings, async () => { throw new TypeError('fetch failed') })({ messages: [] }), /reach the model/)
})
