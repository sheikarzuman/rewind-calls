import test from 'node:test'
import assert from 'node:assert/strict'
import { parseTranscript, rewindTo, judgeRuns, cutAtInterruption } from '../public/calls.js'

test('reads a pasted transcript with timestamps, mixed labels and wrapped lines', () => {
  const turns = parseTranscript('[00:01] Agent: Hello.\n[00:03] Customer: Tuesday\nno wait, Wednesday\nBot: Done.')
  assert.deepEqual(turns, [
    { who: 'agent', text: 'Hello.' },
    { who: 'caller', text: 'Tuesday no wait, Wednesday' },
    { who: 'agent', text: 'Done.' },
  ])
})

test('refuses text without both speakers', () => {
  assert.throws(() => parseTranscript('just some notes'), /both speakers/)
  assert.throws(() => parseTranscript('Agent: hello'), /both speakers/)
})

test('rewinding keeps only what was said before the bad reply', () => {
  const turns = parseTranscript('Agent: Hi\nCaller: Tuesday\nAgent: Booked\nCaller: No!')
  assert.deepEqual(rewindTo(turns, 2).map((t) => t.text), ['Hi', 'Tuesday'])
})

test('only an agent reply that follows a caller can be rewound', () => {
  const turns = parseTranscript('Agent: Hi\nCaller: Tuesday\nAgent: Booked')
  assert.throws(() => rewindTo(turns, 1), /agent reply/)
  assert.throws(() => rewindTo(turns, 0), /agent reply/)
  assert.throws(() => rewindTo(turns, 9), /agent reply/)
})

const runs = (passed) => Array.from({ length: 5 }, (_, i) => ({ pass: i < passed }))
test('a result is only called fixed when every new run passes and the old prompt mostly fails', () => {
  assert.equal(judgeRuns(runs(0), runs(5)).verdict, 'fixed')
  assert.equal(judgeRuns(runs(1), runs(4)).verdict, 'better')
  assert.equal(judgeRuns(runs(1), runs(2)).verdict, 'no_help')
  assert.equal(judgeRuns(runs(4), runs(5)).verdict, 'not_reproduced')
})

test('an interrupted reply keeps only the words the caller heard', () => {
  assert.equal(cutAtInterruption('Your slot is on Tuesday at five', 15), 'Your slot is on —')
  assert.equal(cutAtInterruption('Your slot', 0), '—')
})
