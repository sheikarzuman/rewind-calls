// Runs the app on this computer. On Vercel, public/ and api/ are served directly and this file is not used.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { createGate } from './lib/http.js'
import { createModel, settingsFrom } from './lib/model.js'

const PORT = Number(process.env.PORT) || 4180
const BIGGEST_BODY = 300_000
const TYPES = { html: 'text/html; charset=utf-8', css: 'text/css', js: 'text/javascript', json: 'application/json' }
const FILES = ['index.html', 'style.css', 'app.js', 'voice.js', 'calls.js', 'sample.json']

const gate = createGate(createModel(settingsFrom(process.env)), { code: process.env.APP_CODE })

async function readBody(request) {
  let text = ''
  for await (const chunk of request) {
    text += chunk
    if (text.length > BIGGEST_BODY) return null
  }
  try { return JSON.parse(text) } catch { return null }
}

createServer(async (request, response) => {
  const path = new URL(request.url, 'http://local').pathname.slice(1) || 'index.html'
  if (path.startsWith('api/')) {
    const { status, json } = await gate({
      method: request.method, route: path.slice(4), ip: request.socket.remoteAddress, host: request.headers.host,
      origin: request.headers.origin, type: request.headers['content-type'], code: request.headers['x-code'], body: await readBody(request),
    })
    return response.writeHead(status, { 'content-type': TYPES.json }).end(JSON.stringify(json))
  }
  if (!FILES.includes(path)) return response.writeHead(404).end('Not found')
  const file = await readFile(new URL(`public/${path}`, import.meta.url))
  response.writeHead(200, { 'content-type': TYPES[path.split('.').at(-1)] }).end(file)
}).listen(PORT, '127.0.0.1', () => console.log(`Rewind is at http://localhost:${PORT}`))
