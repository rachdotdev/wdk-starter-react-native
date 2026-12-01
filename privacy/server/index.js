import { createServer } from 'node:http'
import { createPrivacyService, InputError } from './bermuda.js'
import { createHinkalService } from './hinkal.js'

const service = createPrivacyService()
const hinkal = createHinkalService()
const port = Number(process.env.PORT || 8788)

const send = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(JSON.stringify(body, (_, value) => (typeof value === 'bigint' ? value.toString() : value)))
}

const readJson = async (req) => {
  let raw = ''
  for await (const chunk of req) {
    raw += chunk
    if (raw.length > 10_000) throw new InputError('Body too large')
  }
  if (!raw) return {}
  try {
    return JSON.parse(raw)
  } catch {
    throw new InputError('Body must be JSON')
  }
}

const routes = {
  'GET /balances': () => service.getBalances(),
  'POST /shield': async (req) => service.shield(await readJson(req)),
  'POST /pay': async (req) => service.pay(await readJson(req)),
  'POST /withdraw': async (req) => service.withdraw(await readJson(req)),
  // Hinkal private sends: real funds on the chain HINKAL_RPC_URL points to.
  'GET /hinkal/status': () => hinkal.getStatus(),
  'POST /hinkal/send': () => hinkal.send(),
  'GET /hinkal/send-status': (req, url) => hinkal.sendStatus({ scheduleId: url.searchParams.get('scheduleId') }),
  'POST /hinkal/recover': () => hinkal.recover()
}

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost')
  const route = routes[`${req.method} ${url.pathname}`]
  if (!route) return send(res, 404, { error: 'Not found' })
  const started = Date.now()
  try {
    const body = await route(req, url)
    console.log(`${req.method} ${url.pathname} ok in ${((Date.now() - started) / 1000).toFixed(1)} s`)
    return send(res, 200, body)
  } catch (error) {
    // Validation and on-chain errors are safe to show (amounts, balances, reasons); the seed never appears in them.
    const status = error instanceof InputError ? 400 : 502
    console.error(`${req.method} ${url.pathname} failed:`, error?.constructor?.name, error?.reason ?? '', error?.message ?? '')
    return send(res, status, { error: error?.message ?? 'Privacy service failed', reason: error?.reason })
  }
}).listen(port, () => console.log(`Privacy server listening on http://localhost:${port}`))

const shutdown = () => {
  service.dispose()
  hinkal.dispose()
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
