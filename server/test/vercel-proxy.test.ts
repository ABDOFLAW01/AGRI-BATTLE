import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo, Server } from 'node:net'
import { test } from 'node:test'
import proxyApi from '../../api/[...path]'

async function listen(server: Server) {
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address() as AddressInfo
  return `http://127.0.0.1:${address.port}`
}

async function close(server: Server) {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve())
  })
}

test('API proxy returns a clear service-unavailable response when not configured', async () => {
  const previousOrigin = process.env.API_ORIGIN
  delete process.env.API_ORIGIN
  const proxy = createServer(proxyApi)
  const proxyUrl = await listen(proxy)

  try {
    const response = await fetch(`${proxyUrl}/api/health`)
    assert.equal(response.status, 503)
    assert.deepEqual(await response.json(), {
      message: 'API_ORIGIN is not configured.',
    })
  } finally {
    await close(proxy)
    if (previousOrigin === undefined) delete process.env.API_ORIGIN
    else process.env.API_ORIGIN = previousOrigin
  }
})

test('API proxy forwards request bodies, cookies, status, and response cookies', async () => {
  const previousOrigin = process.env.API_ORIGIN
  const previousNodeEnv = process.env.NODE_ENV
  process.env.NODE_ENV = 'test'

  const backend = createServer((request, response) => {
    const chunks: Buffer[] = []
    request.on('data', (chunk: Buffer) => chunks.push(chunk))
    request.on('end', () => {
      response.statusCode = 201
      response.setHeader('content-type', 'application/json')
      response.setHeader('set-cookie', [
        'agri_session=session-token; HttpOnly; SameSite=Lax; Path=/',
        'theme=dark; SameSite=Lax; Path=/',
      ])
      response.end(JSON.stringify({
        url: request.url,
        cookie: request.headers.cookie,
        body: Buffer.concat(chunks).toString('utf8'),
      }))
    })
  })
  const backendUrl = await listen(backend)
  process.env.API_ORIGIN = backendUrl

  const proxy = createServer(proxyApi)
  const proxyUrl = await listen(proxy)
  try {
    const response = await fetch(`${proxyUrl}/api/auth/login?source=test`, {
      method: 'POST',
      headers: {
        cookie: 'agri_session=old-session',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ email: 'player@example.test' }),
    })

    assert.equal(response.status, 201)
    assert.deepEqual(await response.json(), {
      url: '/api/auth/login?source=test',
      cookie: 'agri_session=old-session',
      body: JSON.stringify({ email: 'player@example.test' }),
    })
    assert.deepEqual(response.headers.getSetCookie(), [
      'agri_session=session-token; HttpOnly; SameSite=Lax; Path=/',
      'theme=dark; SameSite=Lax; Path=/',
    ])
  } finally {
    await Promise.all([close(proxy), close(backend)])
    if (previousOrigin === undefined) delete process.env.API_ORIGIN
    else process.env.API_ORIGIN = previousOrigin
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = previousNodeEnv
  }
})
