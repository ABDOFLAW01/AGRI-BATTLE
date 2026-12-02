import 'reflect-metadata'
import { NestFactory } from '@nestjs/core'
import { ValidationPipe } from '@nestjs/common'
import { existsSync } from 'node:fs'
import { AppModule } from './app.module.js'

async function bootstrap() {
  if (existsSync('.env')) process.loadEnvFile()
  const app = await NestFactory.create(AppModule)
  app.useGlobalPipes(new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  }))
  const port = Number(process.env.PORT ?? 3001)

  const host = process.env.HOST
    ?? (process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1')
  await app.listen(port, host)
  console.log(`AGRI BATTLE API listening on http://${host}:${port}`)
}

void bootstrap()
