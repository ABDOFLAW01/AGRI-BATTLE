import { ValidationPipe } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import type { INestApplication } from '@nestjs/common'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { AppModule } from '../server/src/app.module.js'

export const config = { api: { bodyParser: false } }

type ExpressHandler = (request: IncomingMessage, response: ServerResponse) => void

let handlerPromise: Promise<ExpressHandler> | undefined
let nestApplication: INestApplication | undefined

function getHandler() {
  if (!handlerPromise) {
    handlerPromise = (async () => {
      const app = await NestFactory.create(AppModule)
      nestApplication = app
      app.useGlobalPipes(new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }))
      await app.init()
      return app.getHttpAdapter().getInstance() as ExpressHandler
    })()
  }
  return handlerPromise
}

export async function closeNestApplication() {
  if (!nestApplication) return
  await nestApplication.close()
  nestApplication = undefined
  handlerPromise = undefined
}

export default async function handleRequest(
  request: IncomingMessage,
  response: ServerResponse,
) {
  if (process.env.VERCEL && !process.env.DATABASE_URL?.trim()) {
    response.statusCode = 503
    response.setHeader('cache-control', 'no-store')
    response.setHeader('content-type', 'application/json; charset=utf-8')
    response.end(JSON.stringify({ message: 'DATABASE_URL is not configured.' }))
    return
  }

  try {
    const url = new URL(request.url ?? '/', 'http://localhost')
    const path = url.searchParams.get('path')
    if (path !== null) {
      url.searchParams.delete('path')
      request.url = `/api/${path}${url.search}`
    }

    const handler = await getHandler()
    handler(request, response)
  } catch (error) {
    console.error('Vercel API initialization failed:', error)
    if (response.headersSent) {
      response.destroy(error instanceof Error ? error : undefined)
      return
    }
    response.statusCode = 500
    response.setHeader('cache-control', 'no-store')
    response.setHeader('content-type', 'application/json; charset=utf-8')
    response.end(JSON.stringify({ message: 'The API failed to initialize.' }))
  }
}
