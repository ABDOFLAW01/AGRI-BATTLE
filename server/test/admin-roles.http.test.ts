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
  const member = await register('member@example.test', 'Test Member', '+20105550123', 'a-strong-member-password')
  const senior = await register('senior@example.test', 'Senior Moderator', '+20105550124', 'a-strong-senior-password')

  const denied = await fetch(`${baseUrl}/api/admin/users`, { headers: { Cookie: first.cookie } })
  assert.equal(denied.status, 403)
  const deniedRoleChange = await fetch(`${baseUrl}/api/admin/users/${second.id}/role`, {
    method: 'PATCH',
    headers: { Cookie: first.cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'ADMIN_ASSISTANT' }),
  })
  assert.equal(deniedRoleChange.status, 403)

  const setRole = async (actorCookie: string, targetId: string, role: string) => {
    const response = await fetch(`${baseUrl}/api/admin/users/${targetId}/role`, {
      method: 'PATCH',
      headers: { Cookie: actorCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ role }),
    })
    return response
  }

  const firstPromotion = await setRole(primaryCookie, first.id, 'ADMIN_ASSISTANT')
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
  assert.equal(firstLogin.user.role, 'ADMIN_ASSISTANT')
  assert.equal((await fetch(`${baseUrl}/api/admin/users`, { headers: { Cookie: firstAdminCookie } })).status, 200)
  assert.equal((await fetch(`${baseUrl}/api/admin/questions`, { headers: { Cookie: firstAdminCookie } })).status, 200)
  const firstProfileResponse = await fetch(`${baseUrl}/api/profile/me`, { headers: { Cookie: firstAdminCookie } })
  const firstProfile = await firstProfileResponse.json() as { profile: { role: string } }
  assert.equal(firstProfile.profile.role, 'ADMIN_ASSISTANT')

  const secondPromotion = await setRole(firstAdminCookie, second.id, 'MODERATOR')
  assert.equal(secondPromotion.status, 200)
  const secondLoginResponse = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: second.email, password: second.password }),
  })
  assert.equal(secondLoginResponse.status, 201)
  const secondLogin = await secondLoginResponse.json() as { user: { role: string } }
  const secondAdminCookie = secondLoginResponse.headers.get('set-cookie')!.split(';', 1)[0]
  assert.equal(secondLogin.user.role, 'MODERATOR')
  assert.equal((await fetch(`${baseUrl}/api/admin/users`, { headers: { Cookie: secondAdminCookie } })).status, 403)
  assert.equal((await fetch(`${baseUrl}/api/admin/chat/messages`, { headers: { Cookie: secondAdminCookie } })).status, 200)
  assert.equal((await fetch(`${baseUrl}/api/admin/reports`, { headers: { Cookie: secondAdminCookie } })).status, 403)

  const chatMessageResponse = await fetch(`${baseUrl}/api/chat/messages`, {
    method: 'POST',
    headers: { Cookie: secondAdminCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: 'A message that needs moderation review.' }),
  })
  assert.equal(chatMessageResponse.status, 201)
  const chatMessage = await chatMessageResponse.json() as { message: { id: string } }
  const selfReport = await fetch(`${baseUrl}/api/chat/messages/${chatMessage.message.id}/report`, {
    method: 'POST',
    headers: { Cookie: secondAdminCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason: 'Self reports are not allowed.' }),
  })
  assert.equal(selfReport.status, 400)
  const reportResponse = await fetch(`${baseUrl}/api/chat/messages/${chatMessage.message.id}/report`, {
    method: 'POST',
    headers: { Cookie: member.cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason: 'This message violates our community rules.' }),
  })
  assert.equal(reportResponse.status, 201)
  const duplicateReport = await fetch(`${baseUrl}/api/chat/messages/${chatMessage.message.id}/report`, {
    method: 'POST',
    headers: { Cookie: member.cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason: 'Repeated report with a sufficiently long reason.' }),
  })
  assert.equal(duplicateReport.status, 409)

  assert.equal((await setRole(firstAdminCookie, senior.id, 'SENIOR_MODERATOR')).status, 200)
  const seniorLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: senior.email, password: senior.password }),
  })
  assert.equal(seniorLogin.status, 201)
  const seniorCookie = seniorLogin.headers.get('set-cookie')!.split(';', 1)[0]
  assert.equal((await fetch(`${baseUrl}/api/admin/reports`, { headers: { Cookie: seniorCookie } })).status, 200)
  const seniorCannotCloseReports = await fetch(`${baseUrl}/api/admin/reports/unknown`, {
    method: 'PATCH',
    headers: { Cookie: seniorCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'DISMISSED' }),
  })
  assert.equal(seniorCannotCloseReports.status, 403)
  const seniorWarning = await fetch(`${baseUrl}/api/admin/users/${second.id}/warnings`, {
    method: 'POST',
    headers: { Cookie: seniorCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason: 'Moderator performance needs improvement.' }),
  })
  assert.equal(seniorWarning.status, 201)
  const seniorCannotWarnMember = await fetch(`${baseUrl}/api/admin/users/${member.id}/warnings`, {
    method: 'POST',
    headers: { Cookie: seniorCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason: 'Attempt to warn a regular member.' }),
  })
  assert.equal(seniorCannotWarnMember.status, 403)

  const moderatorRoleChange = await setRole(secondAdminCookie, first.id, 'PLAYER')
  assert.equal(moderatorRoleChange.status, 403)
  assert.equal((await setRole(firstAdminCookie, second.id, 'SUPERVISOR')).status, 200)
  const supervisorLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: second.email, password: second.password }),
  })
  assert.equal(supervisorLogin.status, 201)
  const supervisorCookie = supervisorLogin.headers.get('set-cookie')!.split(';', 1)[0]
  const reportsResponse = await fetch(`${baseUrl}/api/admin/reports`, { headers: { Cookie: supervisorCookie } })
  assert.equal(reportsResponse.status, 200)
  const reportsBody = await reportsResponse.json() as { reports: Array<{ id: string; status: string }> }
  assert.equal(reportsBody.reports.length, 1)
  assert.equal(reportsBody.reports[0].status, 'OPEN')
  const resolveReport = await fetch(`${baseUrl}/api/admin/reports/${reportsBody.reports[0].id}`, {
    method: 'PATCH',
    headers: { Cookie: supervisorCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'RESOLVED' }),
  })
  assert.equal(resolveReport.status, 200)
  const warningResponse = await fetch(`${baseUrl}/api/admin/users/${member.id}/warnings`, {
    method: 'POST',
    headers: { Cookie: supervisorCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason: 'Repeated disruption after a moderator warning.' }),
  })
  assert.equal(warningResponse.status, 201)
  const suspensionResponse = await fetch(`${baseUrl}/api/admin/users/${member.id}/suspension`, {
    method: 'POST',
    headers: { Cookie: supervisorCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason: 'Temporary suspension for repeated abuse.', durationHours: 1 }),
  })
  assert.equal(suspensionResponse.status, 201)
  const suspendedSession = await fetch(`${baseUrl}/api/auth/me`, { headers: { Cookie: member.cookie } })
  assert.equal((await suspendedSession.json() as { user: null }).user, null)
  const suspendedLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: member.email, password: member.password }),
  })
  assert.equal(suspendedLogin.status, 401)
  const cannotSuspendAdmin = await fetch(`${baseUrl}/api/admin/users/${first.id}/suspension`, {
    method: 'POST',
    headers: { Cookie: supervisorCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason: 'Attempt to suspend a higher rank.', durationHours: 1 }),
  })
  assert.equal(cannotSuspendAdmin.status, 403)
  const liftSuspension = await fetch(`${baseUrl}/api/admin/users/${member.id}/suspension`, {
    method: 'DELETE',
    headers: { Cookie: firstAdminCookie },
  })
  assert.equal(liftSuspension.status, 200)
  const memberLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: member.email, password: member.password }),
  })
  assert.equal(memberLogin.status, 201)
  const accountListResponse = await fetch(`${baseUrl}/api/admin/users`, { headers: { Cookie: firstAdminCookie } })
  const accountList = await accountListResponse.json() as {
    users: Array<{ id: string; warningCount: number; suspendedUntil: string | null }>
  }
  const moderatedMember = accountList.users.find((account) => account.id === member.id)
  assert.equal(moderatedMember?.warningCount, 1)
  assert.equal(moderatedMember?.suspendedUntil, null)

  const founderRoleRejected = await setRole(primaryCookie, first.id, 'FOUNDER')
  assert.equal(founderRoleRejected.status, 400)
  const protectPrimary = await setRole(firstAdminCookie, primaryId, 'PLAYER')
  assert.equal(protectPrimary.status, 403)
  const protectSelf = await setRole(firstAdminCookie, first.id, 'PLAYER')
  assert.equal(protectSelf.status, 403)
  assert.equal((await fetch(`${baseUrl}/api/admin/users`, { headers: { Cookie: primaryCookie } })).status, 200)

  const summaryResponse = await fetch(`${baseUrl}/api/public/summary`)
  const summary = await summaryResponse.json() as { registeredPlayers: number }
  assert.equal(summary.registeredPlayers, 1)
  const eraseModeratedMember = await fetch(`${baseUrl}/api/admin/users/${member.id}/permanent`, {
    method: 'DELETE',
    headers: { Cookie: primaryCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason: 'Permanent removal after moderation test.' }),
  })
  assert.equal(eraseModeratedMember.status, 200)
})
