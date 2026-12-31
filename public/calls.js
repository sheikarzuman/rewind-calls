// Plain functions about calls. Used by the server, the command line check and the browser.

const AGENT_LABELS = /^(agent|ai|bot|assistant)$/i
const LINE = /^\s*(?:\[?\d{1,2}:\d{2}(?::\d{2})?\]?\s*)?(agent|ai|bot|assistant|caller|customer|user|client)\s*:\s*(.*)$/i

export function parseTranscript(text) {
  const turns = text.split('\n').filter((line) => line.trim()).reduce((done, line) => {
    const labelled = line.match(LINE)
    if (labelled) return [...done, { who: AGENT_LABELS.test(labelled[1]) ? 'agent' : 'caller', text: labelled[2].trim() }]
    const last = done.at(-1)
    return last ? [...done.slice(0, -1), { ...last, text: `${last.text} ${line.trim()}` }] : done
  }, [])
  const speakers = new Set(turns.map((turn) => turn.who))
  if (speakers.size < 2) throw new Error('I need both speakers. Start each line with "Agent:" or "Caller:".')
  return turns
}

export const canRewind = (turns, at) => turns[at]?.who === 'agent' && turns[at - 1]?.who === 'caller'

export function rewindTo(turns, at) {
  if (!canRewind(turns, at)) throw new Error('Pick an agent reply that comes after the caller spoke.')
  return turns.slice(0, at)
}

// Models answer differently each time, so one good reply proves nothing. This compares repeated runs.
export function judgeRuns(before, after) {
  const count = (runs) => runs.filter((run) => run.pass).length
  const [oldPassed, newPassed] = [count(before), count(after)]
  const verdict = oldPassed > before.length / 2 ? 'not_reproduced'
    : newPassed === after.length ? 'fixed'
    : newPassed - oldPassed >= 2 ? 'better' : 'no_help'
  return { oldPassed, newPassed, total: after.length, verdict }
}

// If the caller talks over the agent, the record must hold what was heard, not what was written.
export const cutAtInterruption = (text, spokenLength) => `${text.slice(0, spokenLength).trim()} —`.trim()

// Exact check for facts such as a date or price. "13" matches "13th" but not "130", and "six" does not match "sixteenth".
export function saysAny(reply, mustSay) {
  const options = (mustSay ?? '').split(',').map((option) => option.trim().toLowerCase()).filter(Boolean)
  const escaped = (option) => option.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const sameKind = (character) => (/\d/.test(character) ? '\\d' : '[\\p{L}\\p{M}]')
  const whole = (option) => new RegExp(`(?<!${sameKind(option[0])})${escaped(option)}(?!${sameKind(option.at(-1))})`, 'u')
  return options.length === 0 || options.some((option) => whole(option).test(reply.toLowerCase()))
}
