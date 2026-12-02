import type { IncomingMessage, ServerResponse } from 'node:http'
import { Readable } from 'node:stream'

export const config = {
  api: {
    bodyParser: false,
  },
}

const requestHeadersToSkip = new Set([
  'connection',
  'content-length',
  'expect',
  'host',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
])

const responseHeadersToSkip = new Set([
  'connection',
  'content-encoding',
  'content-length',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'set-cookie',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
])

function respondWithError(
  response: ServerResponse,
  statusCode: number,
  message: string,
) {
  response.statusCode = statusCode
  response.setHeader('cache-control', 'no-store')
  response.setHeader('content-type', 'application/json; charset=utf-8')
  response.end(JSON.stringify({ message }))
}

function configuredApiOrigin() {
  const value = process.env.API_ORIGIN?.trim()
  if (!value) return null

  const origin = new URL(value)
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
    throw new Error('API_ORIGIN must be an HTTPS origin without a path.')
  }

  return origin
}

export default async function proxyApi(
  request: IncomingMessage,
  response: ServerResponse,
) {
  let origin: URL | null
  try {
    origin = configuredApiOrigin()
  } catch {
    respondWithError(response, 503, 'API_ORIGIN is invalid.')
    return
  }

  if (!origin) {
    respondWithError(response, 503, 'API_ORIGIN is not configured.')
    return
  }

  let target: URL
  try {
    const requestUrl = request.url ?? '/'
    const rewrittenUrl = new URL(requestUrl, 'http://localhost')
    const rewrittenPath = rewrittenUrl.searchParams.get('path')
    rewrittenUrl.searchParams.delete('path')
    const normalizedUrl = rewrittenPath
      ? `/api/${rewrittenPath}${rewrittenUrl.search}`
      : requestUrl
    target = new URL(normalizedUrl, origin)
  } catch {
    respondWithError(response, 400, 'Invalid API request URL.')
    return
  }

  if (target.origin !== origin.origin) {
    respondWithError(response, 400, 'Invalid API request origin.')
    return
  }

  const method = request.method ?? 'GET'
  const headers = new Headers()
  for (const [name, value] of Object.entries(request.headers)) {
    if (!value || requestHeadersToSkip.has(name.toLowerCase())) continue
    headers.set(name, Array.isArray(value) ? value.join(', ') : value)
  }

  const init: RequestInit & { duplex?: 'half' } = {
    method,
    headers,
    redirect: 'manual',
  }
  if (method !== 'GET' && method !== 'HEAD') {
    init.body = Readable.toWeb(request) as ReadableStream<Uint8Array>
    init.duplex = 'half'
  }

  try {
    const upstream = await fetch(target, init)
    response.statusCode = upstream.status
    upstream.headers.forEach((value, name) => {
      if (!responseHeadersToSkip.has(name.toLowerCase())) {
        response.setHeader(name, value)
      }
    })

    const setCookies = upstream.headers.getSetCookie()
    if (setCookies.length > 0) response.setHeader('set-cookie', setCookies)
    if (!upstream.body) {
      response.end()
      return
    }

    const reader = upstream.body.getReader()
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        if (response.write(Buffer.from(value))) continue

        await new Promise<void>((resolve, reject) => {
          const cleanup = () => {
            response.off('drain', onDrain)
            response.off('close', onClose)
            response.off('error', onError)
          }
          const onDrain = () => {
            cleanup()
            resolve()
          }
          const onClose = () => {
            cleanup()
            reject(new Error('Client closed the response before it drained.'))
          }
          const onError = (error: Error) => {
            cleanup()
            reject(error)
          }
          response.once('drain', onDrain)
          response.once('close', onClose)
          response.once('error', onError)
        })
      }
      response.end()
    } finally {
      reader.releaseLock()
    }
  } catch (error) {
    console.error('API proxy request failed:', error)
    if (response.headersSent) {
      response.destroy()
      return
    }
    respondWithError(response, 502, 'The API service is unavailable.')
  }
}
