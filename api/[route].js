import { createGate } from '../lib/http.js'
import { createModel, publicSettings, tokenFor } from '../lib/model.js'

const settings = publicSettings(process.env)
const gate = createGate(createModel(settings), { code: process.env.APP_CODE })

export default async function handler(request, response) {
  const { headers, method, query, body } = request
  const { status, json } = await gate({
    method, route: query.route, ip: headers['x-real-ip'] ?? 'unknown', host: headers.host, origin: headers.origin,
    type: headers['content-type'], code: headers['x-code'], key: tokenFor(settings.url, headers['x-vercel-oidc-token']), body,
  })
  response.status(status).json(json)
}
