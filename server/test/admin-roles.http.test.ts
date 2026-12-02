import 'reflect-metadata'
import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'

const temporaryDirectory = mkdtempSync(join(tmpdir(), 'agri-battle-admin-roles-'))
process.env.AGRI_BATTLE_DB = join(temporaryDirectory, 'admin-roles.sqlite')
delete process.env.DATABASE_URL
process.env.FOUNDER_SETUP_SECRET = 'test-only-admin-roles-secret'

const [{ NestFactory }, { ValidationPipe }, { AppModule }] = await Promise.all([
  import('@nestjs/core'),
  import('@nestjs/common'),
  import('../src/app.module'),
])
const app = await NestFactory.create(AppModule, { logger: ['error'] })
app.useGlobalPipes(new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
}))
await app.listen(0, '127.0.0.1')
const address = app.getHttpServer().address() as AddressInfo | null
if (!address || typeof address === 'string') {
  throw new Error('Test server did not bind to a TCP port.')
}

const baseUrl = `http://127.0.0.1:${address.port}`

after(async () => {
  await app.close()
  rmSync(temporaryDirectory, { recursive: true, force: true })
})

test('admins can manage other roles while the primary founder remains protected', async () => {
  const primaryResponse = await fetch(`${baseUrl}/api/auth/founder/bootstrap`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-founder-setup-secret': 'test-only-admin-roles-secret',
    },
    body: JSON.stringify({
      email: 'primary@example.test',
      password: 'a-strong-primary-password',
    }),
  })
  assert.equal(primaryResponse.status, 201)
  const primaryBody = await primaryResponse.json() as { user: { id: string; role: string } }
  const primaryId = primaryBody.user.id
  const primaryCookie = primaryResponse.headers.get('set-cookie')!.split(';', 1)[0]
  assert.equal(primaryBody.user.role, 'FOUNDER')

  const register = async (email: string, displayName: string, phoneNumber: string, password: string) => {
    const response = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, displayName, phoneNumber, password }),
    })
    assert.equal(response.status, 201)
    const body = await response.json() as { user: { id: string; role: string } }
    return {
      id: body.user.id,
      role: body.user.role,
      cookie: response.headers.get('set-cookie')!.split(';', 1)[0],
      email,
      password,
    }
  }

  const first = await register('first-admin@example.test', 'First Admin', '+20105550121', 'a-strong-first-admin-password')
  const second = await register('second-admin@example.test', 'Second Admin', '+20105550122', 'a-strong-second-admin-password')

  const denied = await fetch(`${baseUrl}/api/admin/users`, { headers: { Cookie: first.cookie } })
  assert.equal(denied.status, 403)
  const deniedRoleChange = await fetch(`${baseUrl}/api/admin/users/${second.id}/role`, {
    method: 'PATCH',
    headers: { Cookie: first.cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'ADMIN' }),
  })
  assert.equal(deniedRoleChange.status, 403)

  const makeAdmin = async (actorCookie: string, targetId: string, role: 'PLAYER' | 'ADMIN' | 'FOUNDER') => {
    const response = await fetch(`${baseUrl}/api/admin/users/${targetId}/role`, {
      method: 'PATCH',
      headers: { Cookie: actorCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ role }),
    })
    return response
  }

  const firstPromotion = await makeAdmin(primaryCookie, first.id, 'ADMIN')
  assert.equal(firstPromotion.status, 200)
  assert.equal((await (await fetch(`${baseUrl}/api/auth/me`, { headers: { Cookie: first.cookie } })).json() as { user: unknown }).user, null)

  const firstLoginResponse = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: first.email, password: first.password }),
  })
  assert.equal(firstLoginResponse.status, 201)
  const firstLogin = await firstLoginResponse.json() as { user: { role: string } }
  const firstAdminCookie = firstLoginResponse.headers.get('set-cookie')!.split(';', 1)[0]
  assert.equal(firstLogin.user.role, 'ADMIN')
  assert.equal((await fetch(`${baseUrl}/api/admin/users`, { headers: { Cookie: firstAdminCookie } })).status, 200)
  assert.equal((await fetch(`${baseUrl}/api/admin/questions`, { headers: { Cookie: firstAdminCookie } })).status, 200)
  const firstProfileResponse = await fetch(`${baseUrl}/api/profile/me`, { headers: { Cookie: firstAdminCookie } })
  const firstProfile = await firstProfileResponse.json() as { profile: { role: string } }
  assert.equal(firstProfile.profile.role, 'ADMIN')

  const secondPromotion = await makeAdmin(firstAdminCookie, second.id, 'ADMIN')
  assert.equal(secondPromotion.status, 200)
  const secondLoginResponse = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: second.email, password: second.password }),
  })
  assert.equal(secondLoginResponse.status, 201)
  const secondLogin = await secondLoginResponse.json() as { user: { role: string } }
  const secondAdminCookie = secondLoginResponse.headers.get('set-cookie')!.split(';', 1)[0]
  assert.equal(secondLogin.user.role, 'ADMIN')

  const demotion = await makeAdmin(secondAdminCookie, first.id, 'PLAYER')
  assert.equal(demotion.status, 200)
  assert.equal((await (await fetch(`${baseUrl}/api/auth/me`, { headers: { Cookie: firstAdminCookie } })).json() as { user: unknown }).user, null)

  const rePromotion = await makeAdmin(secondAdminCookie, first.id, 'ADMIN')
  assert.equal(rePromotion.status, 200)
  const founderPromotion = await makeAdmin(secondAdminCookie, first.id, 'FOUNDER')
  assert.equal(founderPromotion.status, 200)
  const founderLoginResponse = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: first.email, password: first.password }),
  })
  assert.equal(founderLoginResponse.status, 201)
  const founderLogin = await founderLoginResponse.json() as { user: { id: string; role: string } }
  const promotedFounderCookie = founderLoginResponse.headers.get('set-cookie')!.split(';', 1)[0]
  assert.equal(founderLogin.user.role, 'FOUNDER')
  assert.notEqual(founderLogin.user.id, primaryId)

  const protectPrimary = await makeAdmin(secondAdminCookie, primaryId, 'PLAYER')
  assert.equal(protectPrimary.status, 403)
  const protectSelf = await makeAdmin(secondAdminCookie, second.id, 'PLAYER')
  assert.equal(protectSelf.status, 403)
  assert.equal((await fetch(`${baseUrl}/api/admin/users`, { headers: { Cookie: promotedFounderCookie } })).status, 200)

  const summaryResponse = await fetch(`${baseUrl}/api/public/summary`)
  const summary = await summaryResponse.json() as { registeredPlayers: number }
  assert.equal(summary.registeredPlayers, 0)
})
