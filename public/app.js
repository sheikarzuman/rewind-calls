import { parseTranscript, canRewind, judgeRuns, cutAtInterruption } from './calls.js'
import { listen, speak } from './voice.js'

const RUNS = 5
const RUNS_FOR_KEPT_TESTS = 3
const GREETING = 'Hello, how can I help you?'
const STORE = 'rewind-tests'
const $ = (id) => document.getElementById(id)

const readKept = () => { try { return JSON.parse(localStorage.getItem(STORE)) ?? [] } catch { return [] } }

let state = { turns: [], at: -1, before: [], after: [], tested: null, kept: readKept(), scores: {} }
let speaking = null
let replying = false

// Goes up whenever earlier work stops being relevant. Slow answers check it, so they cannot land on the wrong moment.
let version = 0
const startOver = () => { version += 1; return version }
const isStale = (mine) => mine !== version

function update(change) {
  state = { ...state, ...change }
  render()
}

function make(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props)
  node.append(...children)
  return node
}

let messageTimer
function tell(text) {
  $('message').textContent = text
  $('message').hidden = false
  clearTimeout(messageTimer)
  messageTimer = setTimeout(() => { $('message').hidden = true }, 7000)
}

async function ask(route, body) {
  const response = await fetch(`/api/${route}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-code': location.hash.slice(1) }, body: JSON.stringify(body) })
  const answer = await response.json().catch(() => ({ error: 'The server gave no answer. Try again.' }))
  if (!response.ok) throw new Error(answer.error)
  return answer
}

// Shows that work is happening, and always gives the button back.
async function busy(button, label, work) {
  const before = button.textContent
  button.disabled = true
  button.textContent = label
  try { await work() } catch (error) { tell(error.message) } finally {
    button.disabled = false
    button.textContent = before
  }
}

// ---- Drawing

function drawTurn({ who, text }, i) {
  const name = make('span', { className: 'who', textContent: who === 'agent' ? 'Agent' : 'Caller' })
  const canPick = canRewind(state.turns, i)
  const words = make(canPick ? 'button' : 'div', { className: 'words' }, name, text)
  if (canPick) {
    words.type = 'button'
    words.setAttribute('aria-pressed', String(i === state.at))
    words.onclick = () => pick(i)
  }
  const place = i === state.at ? 'bad' : state.at >= 0 && i > state.at ? 'after' : ''
  return make('li', { className: `${who} ${place}` }, words)
}

function drawRun(run, i, side) {
  const mark = make('button', { type: 'button', className: `mark ${run.pass ? 'pass' : 'fail'}`, textContent: run.pass ? 'Passed' : 'Failed' })
  mark.onclick = () => update({ [side]: state[side].map((r, j) => (j === i ? { ...r, pass: !r.pass, why: 'You changed this mark.' } : r)) })
  const hear = make('button', { type: 'button', textContent: 'Hear it', onclick: () => speak(run.reply, 'en-IN') })
  return make('li', {}, make('p', { textContent: run.reply }), make('p', { textContent: run.why }), make('div', { className: 'row' }, mark, hear))
}

const VERDICTS = {
  fixed: 'Fixed in every replay.',
  better: 'Better, but it still fails sometimes. Not fixed yet.',
  no_help: 'The new prompt does not fix it.',
  not_reproduced: 'The old prompt mostly gets this right on replay, so this cannot prove the fix.',
}

function drawResults() {
  const { before, after } = state
  const finished = before.length === RUNS && after.length === RUNS
  $('results').hidden = before.length + after.length === 0
  $('old-runs').replaceChildren(...before.map((run, i) => drawRun(run, i, 'before')))
  $('new-runs').replaceChildren(...after.map((run, i) => drawRun(run, i, 'after')))
  const result = judgeRuns(before, after)
  $('old-count').textContent = before.length ? `${result.oldPassed} of ${before.length}` : ''
  $('new-count').textContent = after.length ? `${result.newPassed} of ${after.length}` : ''
  $('verdict').className = `verdict ${finished ? result.verdict : ''}`
  $('verdict').textContent = finished ? VERDICTS[result.verdict] : `Replaying: ${before.length + after.length} of ${RUNS * 2}`
  $('keep').hidden = !finished || !state.tested
  $('keep').textContent = result.verdict === 'fixed' ? 'Keep this test and use the new prompt' : 'Keep this test, but not the new prompt'
}

function drawKept() {
  const rows = state.kept.map((test) => {
    const remove = make('button', { type: 'button', textContent: 'Remove', onclick: () => saveKept(state.kept.filter((t) => t.id !== test.id)) })
    remove.setAttribute('aria-label', `Remove test: ${test.complaint}`)
    return make('li', {}, make('span', { className: 'words', textContent: test.complaint }), make('span', { textContent: state.scores[test.id] ?? 'Not run yet' }), remove)
  })
  $('tests').replaceChildren(...(rows.length ? rows : [make('li', { textContent: 'None yet. Every problem you fix can be kept here, so it cannot quietly come back.' })]))
  $('run-all').disabled = $('export').disabled = rows.length === 0
}

function render() {
  $('tape').replaceChildren(...state.turns.map(drawTurn))
  $('find').hidden = !state.turns.some((_, i) => canRewind(state.turns, i))
  $('empty').hidden = state.at >= 0
  $('complaint-form').hidden = state.at < 0
  $('bad-reply').textContent = state.turns[state.at]?.text ?? ''
  drawResults()
  drawKept()
}

// ---- The call

function loadCall(turns, note) {
  startOver()
  interrupt()
  $('call-note').textContent = note
  $('paste-form').hidden = $('say-form').hidden = $('test-form').hidden = true
  $('complaint').value = $('must-say').value = ''
  update({ turns, at: -1, before: [], after: [], tested: null })
}

function pick(at) {
  startOver()
  $('test-form').hidden = true
  if (at !== state.at) $('complaint').value = $('must-say').value = ''
  update({ at, before: [], after: [], tested: null })
  $('complaint').focus()
}

async function loadSample() {
  const sample = await (await fetch('/sample.json')).json()
  $('prompt').value = sample.prompt
  loadCall(parseTranscript(sample.transcript), sample.note)
}

$('sample').onclick = () => loadSample().catch(() => tell('The sample did not load. Refresh the page.'))
$('paste').onclick = () => { $('paste-form').hidden = !$('paste-form').hidden }
$('paste-form').onsubmit = (event) => {
  event.preventDefault()
  try { loadCall(parseTranscript($('transcript').value), 'Your call. Check that the agent prompt below is the one it used.') } catch (error) { tell(error.message) }
  $('prompt-box').open = true
}

function sayAsAgent(text) {
  const turns = [...state.turns, { who: 'agent', text }]
  update({ turns })
  const voice = speak(text, $('language').value)
  speaking = { voice, at: turns.length - 1 }
  $('interrupt').hidden = false
  voice.done.then(() => { if (speaking?.voice === voice) { speaking = null; $('interrupt').hidden = true } })
}

function interrupt() {
  if (!speaking) return
  const { voice, at } = speaking
  const reached = voice.stop()
  speaking = null
  $('interrupt').hidden = true
  update({ turns: state.turns.map((turn, i) => (i === at ? { ...turn, text: cutAtInterruption(turn.text, reached) } : turn)) })
}

async function sayAsCaller(text) {
  if (replying) return tell('Wait for the agent to answer first.')
  interrupt()
  const mine = version
  replying = true
  try {
    update({ turns: [...state.turns, { who: 'caller', text }] })
    const { reply } = await ask('reply', { prompt: $('prompt').value, turns: state.turns })
    if (!isStale(mine)) sayAsAgent(reply)
  } finally { replying = false }
}

$('live').onclick = () => {
  loadCall([], 'You are on a call with the agent. Try to trip it up.')
  $('say-form').hidden = false
  sayAsAgent(GREETING)
  $('say').focus()
}
$('say-form').onsubmit = (event) => {
  event.preventDefault()
  const text = $('say').value.trim()
  if (!text) return
  $('say').value = ''
  busy(event.submitter ?? $('speak'), 'Waiting', () => sayAsCaller(text))
}
$('interrupt').onclick = interrupt
$('hang-up').onclick = () => { startOver(); interrupt(); $('say-form').hidden = true; $('call-note').textContent = 'Call ended. Tap the reply that went wrong.' }

const hearInto = (button, use) => {
  button.classList.add('listening')
  return busy(button, 'Listening', async () => use(await listen($('language').value))).finally(() => button.classList.remove('listening'))
}
$('speak').onclick = () => { interrupt(); hearInto($('speak'), sayAsCaller) }
$('dictate').onclick = () => hearInto($('dictate'), (text) => { $('complaint').value = `${$('complaint').value} ${text}`.trim() })

$('find').onclick = () => busy($('find'), 'Reading the call', async () => {
  const mine = version
  const { at, complaint } = await ask('find', { prompt: $('prompt').value, turns: state.turns })
  if (isStale(mine)) return
  if (at < 0) return tell('I did not find a bad reply. If you heard one, tap it.')
  pick(at)
  $('complaint').value = complaint
})

// ---- The fix

const moment = () => ({ turns: state.turns, at: state.at, mustSay: $('must-say').value.trim() })

function showProof({ catchesOriginal, why }) {
  $('proof').className = `proof ${catchesOriginal ? 'yes' : 'no'}`
  $('proof').textContent = catchesOriginal
    ? `This test catches the original bad reply. ${why}`
    : 'This test passes the reply you said was wrong, so it cannot see the problem. Reword it, or add the right answer above.'
}

$('complaint-form').onsubmit = (event) => {
  event.preventDefault()
  busy(event.submitter, 'Writing the test', async () => {
    const mine = startOver()
    const prompt = $('prompt').value
    const made = await ask('complaint', { ...moment(), prompt, complaint: $('complaint').value })
    if (isStale(mine)) return
    $('rule').value = made.rule
    $('new-prompt').value = `${prompt}\n\n${made.fix}`
    $('test-form').hidden = false
    showProof(made)
    update({ before: [], after: [], tested: null })
  })
}

$('test-form').onsubmit = (event) => {
  event.preventDefault()
  busy(event.submitter, 'Replaying', async () => {
    const mine = startOver()
    const shared = { ...moment(), rule: $('rule').value }
    const prompts = { before: $('prompt').value, after: $('new-prompt').value }
    update({ before: [], after: [], tested: { ...shared, complaint: $('complaint').value.trim(), prompt: prompts.after } })
    const proof = await ask('prove', shared)
    if (isStale(mine)) return
    showProof(proof)
    if (!proof.catchesOriginal) return
    await Promise.all(Object.entries(prompts).map(async ([side, prompt]) => {
      for (let i = 0; i < RUNS; i++) {
        const run = await ask('run', { ...shared, prompt })
        if (isStale(mine)) return
        update({ [side]: [...state[side], run] })
      }
    })).catch((error) => { if (!isStale(mine)) clearResults(); throw error })
  })
}

// Results only count for the exact words that were tested, so any edit clears them.
function clearResults() {
  startOver()
  update({ before: [], after: [], tested: null })
}
for (const id of ['prompt', 'complaint', 'must-say', 'rule', 'new-prompt']) {
  $(id).addEventListener('input', () => { if (state.tested) clearResults() })
}

// ---- Kept tests

function saveKept(kept) {
  try { localStorage.setItem(STORE, JSON.stringify(kept)) } catch { tell('This browser will not save tests. Download them instead.') }
  update({ kept })
}

$('keep').onclick = () => {
  const { prompt, ...test } = state.tested
  const isFixed = judgeRuns(state.before, state.after).verdict === 'fixed'
  if (isFixed) $('prompt').value = prompt
  update({ tested: null })
  saveKept([...state.kept, { ...test, id: crypto.randomUUID(), turns: test.turns.slice(0, test.at + 1) }])
  tell(isFixed ? 'Kept. The agent prompt is now the new one.' : 'Kept. The agent prompt has not changed.')
}

$('run-all').onclick = () => busy($('run-all'), 'Running', async () => {
  const prompt = $('prompt').value
  for (const test of state.kept) {
    update({ scores: { ...state.scores, [test.id]: 'Running' } })
    let passed = 0
    try {
      for (let i = 0; i < RUNS_FOR_KEPT_TESTS; i++) passed += (await ask('run', { ...test, prompt })).pass ? 1 : 0
    } catch (error) {
      update({ scores: { ...state.scores, [test.id]: 'Did not finish' } })
      throw error
    }
    update({ scores: { ...state.scores, [test.id]: `${passed === RUNS_FOR_KEPT_TESTS ? 'Still fixed' : 'It came back'}: ${passed} of ${RUNS_FOR_KEPT_TESTS}` } })
  }
}).then(drawKept)

$('export').onclick = () => {
  const url = URL.createObjectURL(new Blob([JSON.stringify(state.kept, null, 2)], { type: 'application/json' }))
  make('a', { href: url, download: 'rewind-tests.json' }).click()
  URL.revokeObjectURL(url)
}

render()
$('sample').click()
