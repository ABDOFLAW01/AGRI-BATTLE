import type { IncomingMessage, ServerResponse } from 'node:http'
import { Readable } from 'node:stream'

export const config = { api: { bodyParser: false } }

const skipRequest = new Set(['connection','content-length','expect','host','keep-alive','proxy-authenticate','proxy-authorization','te','trailer','transfer-encoding','upgrade'])
const skipResponse = new Set(['connection','content-encoding','content-length','keep-alive','proxy-authenticate','proxy-authorization','set-cookie','te','trailer','transfer-encoding','upgrade'])

function respond(response: ServerResponse, status: number, message: string) {
  response.statusCode = status
  response.setHeader('cache-control', 'no-store')
  response.setHeader('content-type', 'application/json; charset=utf-8')
  response.end(JSON.stringify({ message }))
}

export default async function proxyApi(request: IncomingMessage, response: ServerResponse) {
  const value = process.env.API_ORIGIN?.trim()
  if (!value) {
    respond(response, 503, 'API_ORIGIN is not configured.')
    return
  }

  let origin: URL
  try {
    origin = new URL(value)
    const isLocalDevelopment = process.env.NODE_ENV !== 'production'
      && origin.protocol === 'http:'
      && (origin.hostname === '127.0.0.1' || origin.hostname === 'localhost')
    if (
      (origin.protocol !== 'https:' && !isLocalDevelopment)
      || origin.username
      || origin.password
      || origin.pathname !== '/'
      || origin.search
      || origin.hash
    ) {
      respond(response, 503, 'API_ORIGIN is invalid.')
      return
    }
  } catch {
    respond(response, 503, 'API_ORIGIN is invalid.')
    return
  }

  let target: URL
  try {
    const url = new URL(request.url ?? '/', 'http://localhost')
    const capturedPath = url.searchParams.get('path')
    url.searchParams.delete('path')
    const apiPath = capturedPath
      ? `/api/${capturedPath}${url.search}`
      : `${url.pathname}${url.search}`
    target = new URL(apiPath, origin)
  } catch {
    respond(response, 400, 'Invalid API request URL.')
    return
  }

  if (target.origin !== origin.origin) {
    respond(response, 400, 'Invalid API request origin.')
    return
  }

  const method = request.method ?? 'GET'
  const headers = new Headers()
  for (const [name, value] of Object.entries(request.headers)) {
    if (!value || skipRequest.has(name.toLowerCase())) continue
    headers.set(name, Array.isArray(value) ? value.join(', ') : value)
  }

  const init: RequestInit & { duplex?: 'half' } = { method, headers, redirect: 'manual' }
  if (method !== 'GET' && method !== 'HEAD') {
    init.body = Readable.toWeb(request) as ReadableStream<Uint8Array>
    init.duplex = 'half'
  }

  try {
    const upstream = await fetch(target, init)
    response.statusCode = upstream.status
    upstream.headers.forEach((headerValue, name) => {
      if (!skipResponse.has(name.toLowerCase())) response.setHeader(name, headerValue)
    })
    const cookies = upstream.headers.getSetCookie()
    if (cookies.length) response.setHeader('set-cookie', cookies)
    if (!upstream.body) {
      response.end()
      return
    }

    const reader = upstream.body.getReader()
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      response.write(Buffer.from(value))
    }
    response.end()
  } catch (error) {
    console.error('API proxy request failed:', error)
    respond(response, 502, 'The API service is unavailable.')
  }
}
