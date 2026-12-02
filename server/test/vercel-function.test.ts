import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo, Server } from 'node:net'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import handleRequest, { closeNestApplication } from '../../api/index'

const temporaryDirectory = mkdtempSync(join(tmpdir(), 'agri-battle-vercel-'))
const previousVercel = process.env.VERCEL
const previousDatabaseUrl = process.env.DATABASE_URL
const previousDatabasePath = process.env.AGRI_BATTLE_DB

after(async () => {
  await closeNestApplication()
  rmSync(temporaryDirectory, { recursive: true, force: true })
  if (previousVercel === undefined) delete process.env.VERCEL
  else process.env.VERCEL = previousVercel
  if (previousDatabaseUrl === undefined) delete process.env.DATABASE_URL
  else process.env.DATABASE_URL = previousDatabaseUrl
  if (previousDatabasePath === undefined) delete process.env.AGRI_BATTLE_DB
  else process.env.AGRI_BATTLE_DB = previousDatabasePath
})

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

test('Vercel API clearly requires DATABASE_URL', async () => {
  process.env.VERCEL = '1'
  delete process.env.DATABASE_URL
  const server = createServer(handleRequest)
  const baseUrl = await listen(server)

  try {
    const response = await fetch(`${baseUrl}/api/index?path=health`)
    assert.equal(response.status, 503)
    assert.deepEqual(await response.json(), {
      message: 'DATABASE_URL is not configured.',
    })
  } finally {
    await close(server)
  }
})

test('Vercel function dispatches rewritten requests to the Nest API', async () => {
  delete process.env.VERCEL
  delete process.env.DATABASE_URL
  process.env.AGRI_BATTLE_DB = join(temporaryDirectory, 'api.sqlite')
  const server = createServer(handleRequest)
  const baseUrl = await listen(server)

  try {
    const response = await fetch(`${baseUrl}/api/index?path=health`)
    assert.equal(response.status, 200)
    const body = await response.json() as {
      status: string
      service: string
      persistence: string
      timestamp: string
    }
    assert.equal(body.status, 'ok')
    assert.equal(body.service, 'agri-battle-api')
    assert.equal(body.persistence, 'sqlite')
    assert.ok(Number.isFinite(Date.parse(body.timestamp)))
  } finally {
    await close(server)
    await closeNestApplication()
  }
})
