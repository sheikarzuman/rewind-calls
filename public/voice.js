// Speech in and out, using what the browser already has.

const Recognition = globalThis.SpeechRecognition ?? globalThis.webkitSpeechRecognition

const PROBLEMS = {
  'not-allowed': 'The microphone is blocked. Allow it in your browser, or type instead.',
  'no-speech': 'I did not hear anything. Try again, or type instead.',
  network: 'The speech service is not reachable. Type instead.',
}

export function listen(language) {
  return new Promise((resolve, reject) => {
    if (!Recognition) return reject(new Error('This browser cannot listen. Try Chrome, or type instead.'))
    const ear = new Recognition()
    ear.lang = language
    let heard = ''
    ear.onresult = (event) => { heard = [...event.results].map((result) => result[0].transcript).join(' ').trim() }
    ear.onerror = (event) => reject(new Error(PROBLEMS[event.error] ?? 'I could not hear that. Type instead.'))
    ear.onend = () => (heard ? resolve(heard) : reject(new Error(PROBLEMS['no-speech'])))
    ear.start()
  })
}

// Returns how far the voice had got, so an interrupted reply can be cut where the caller stopped it.
export function speak(text, language) {
  const voice = globalThis.speechSynthesis
  if (!voice) return { done: Promise.resolve(), stop: () => text.length }
  voice.cancel()
  const line = new SpeechSynthesisUtterance(text)
  line.lang = language
  let reached = text.length // some voices never report progress, so assume it was all heard
  line.onboundary = (event) => { reached = event.charIndex }
  const done = new Promise((resolve) => { line.onend = resolve; line.onerror = resolve })
  voice.speak(line)
  return { done, stop: () => { voice.cancel(); return reached } }
}
