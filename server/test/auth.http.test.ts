import 'reflect-metadata'
import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import { AuthService } from '../src/auth/auth.service'

const temporaryDirectory = mkdtempSync(join(tmpdir(), 'agri-battle-http-'))
process.env.AGRI_BATTLE_DB = join(temporaryDirectory, 'http.sqlite')
delete process.env.DATABASE_URL
process.env.FOUNDER_SETUP_SECRET = 'test-only-http-secret'
delete process.env.CHATBOT_API_KEY
delete process.env.CHATBOT_API_URL
delete process.env.CHATBOT_MODEL
delete process.env.SMTP_HOST
delete process.env.SMTP_USER
delete process.env.SMTP_PASS
delete process.env.EMAIL_FROM
delete process.env.GOOGLE_CLIENT_ID
delete process.env.GOOGLE_CLIENT_SECRET
delete process.env.GOOGLE_REDIRECT_URI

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
let sessionCookie = ''

after(async () => {
  await app.close()
  rmSync(temporaryDirectory, { recursive: true, force: true })
})

test('HTTP registration creates a real account and HttpOnly session', async () => {
  const response = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'http-player@example.test',
      displayName: 'HTTP Player',
      phoneNumber: '+20105550102',
      password: 'a-strong-http-password',
    }),
  })

  const responseText = await response.text()
  assert.equal(response.status, 201, responseText)
  const body = JSON.parse(responseText) as { user: { role: string; email: string } }
  assert.equal(body.user.role, 'PLAYER')
  assert.equal(body.user.email, 'http-player@example.test')
  assert.equal('password_hash' in body.user, false)

  const setCookie = response.headers.get('set-cookie')
  assert.ok(setCookie?.includes('HttpOnly'))
  assert.ok(setCookie?.includes('SameSite=Lax'))
  sessionCookie = setCookie!.split(';', 1)[0]
})

test('authenticated players can update only their own profile', async () => {
  const initialResponse = await fetch(`${baseUrl}/api/profile/me`, {
    headers: { Cookie: sessionCookie },
  })
  const initialBody = await initialResponse.json() as {
    profile: { displayName: string; avatarKey: string; bio: string; phoneNumber: string; avatarUrl: string | null }
  }
  assert.equal(initialBody.profile.displayName, 'HTTP Player')
  assert.equal(initialBody.profile.avatarKey, 'leaf')
  assert.equal(initialBody.profile.phoneNumber, '+20105550102')
  assert.equal(initialBody.profile.avatarUrl, null)

  const updateResponse = await fetch(`${baseUrl}/api/profile/me`, {
    method: 'PATCH',
    headers: {
      Cookie: sessionCookie,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      displayName: 'Updated Player',
      phoneNumber: '+20105550112',
      bio: 'A real profile description.',
      avatarKey: 'wheat',
    }),
  })
  assert.equal(updateResponse.status, 200)
  const updatedBody = await updateResponse.json() as {
    profile: { displayName: string; avatarKey: string; bio: string; phoneNumber: string }
  }
  assert.equal(updatedBody.profile.displayName, 'Updated Player')
  assert.equal(updatedBody.profile.avatarKey, 'wheat')
  assert.equal(updatedBody.profile.bio, 'A real profile description.')
  assert.equal(updatedBody.profile.phoneNumber, '+20105550112')

  const imageUpload = new FormData()
  imageUpload.append('file', new Blob([
    Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10),
  ], { type: 'image/png' }), 'avatar.png')
  const uploadResponse = await fetch(`${baseUrl}/api/profile/me/avatar`, {
    method: 'POST',
    headers: { Cookie: sessionCookie },
    body: imageUpload,
  })
  assert.equal(uploadResponse.status, 201)
  const uploadedBody = await uploadResponse.json() as { profile: { avatarUrl: string | null } }
  assert.match(uploadedBody.profile.avatarUrl ?? '', /^\/api\/profile\/avatar\?v=/)

  const avatarResponse = await fetch(`${baseUrl}/api/profile/avatar`, {
    headers: { Cookie: sessionCookie },
  })
  assert.equal(avatarResponse.status, 200)
  assert.match(avatarResponse.headers.get('content-type') ?? '', /image\/png/)
  assert.deepEqual(new Uint8Array(await avatarResponse.arrayBuffer()), Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10))

  const removeAvatarResponse = await fetch(`${baseUrl}/api/profile/me/avatar`, {
    method: 'DELETE',
    headers: { Cookie: sessionCookie },
  })
  assert.equal(removeAvatarResponse.status, 200)
  const removedAvatarBody = await removeAvatarResponse.json() as { profile: { avatarUrl: string | null } }
  assert.equal(removedAvatarBody.profile.avatarUrl, null)

  const forbiddenUpdate = await fetch(`${baseUrl}/api/profile/me`, {
    method: 'PATCH',
    headers: {
      Cookie: sessionCookie,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      displayName: 'Forged Admin',
      bio: '',
      avatarKey: 'leaf',
      role: 'FOUNDER',
    }),
  })
  assert.equal(forbiddenUpdate.status, 400)

  const anonymousUpdate = await fetch(`${baseUrl}/api/profile/me`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      displayName: 'Anonymous',
      bio: '',
      avatarKey: 'leaf',
    }),
  })
  assert.equal(anonymousUpdate.status, 401)
})

test('HTTP session lookup and logout use the persisted cookie', async () => {
  const otherSessionResponse = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'http-player@example.test',
      password: 'a-strong-http-password',
    }),
  })
  assert.equal(otherSessionResponse.status, 201)
  const otherSessionCookie = otherSessionResponse.headers.get('set-cookie')!.split(';', 1)[0]

  const wrongPasswordResponse = await fetch(`${baseUrl}/api/profile/me/password`, {
    method: 'PATCH',
    headers: { Cookie: sessionCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      currentPassword: 'wrong-current-password',
      newPassword: 'a-new-strong-password',
    }),
  })
  assert.equal(wrongPasswordResponse.status, 401)

  const changePasswordResponse = await fetch(`${baseUrl}/api/profile/me/password`, {
    method: 'PATCH',
    headers: { Cookie: sessionCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      currentPassword: 'a-strong-http-password',
      newPassword: 'a-new-strong-password',
    }),
  })
  assert.equal(changePasswordResponse.status, 200)

  const sessionResponse = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { Cookie: sessionCookie },
  })
  const sessionBody = await sessionResponse.json() as { user: { displayName: string } | null }
  assert.equal(sessionBody.user?.displayName, 'Updated Player')

  const revokedOtherSession = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { Cookie: otherSessionCookie },
  })
  assert.equal((await revokedOtherSession.json() as { user: null }).user, null)

  const oldPasswordLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'http-player@example.test',
      password: 'a-strong-http-password',
    }),
  })
  assert.equal(oldPasswordLogin.status, 401)
  const newPasswordLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'http-player@example.test',
      password: 'a-new-strong-password',
    }),
  })
  assert.equal(newPasswordLogin.status, 201)

  const logoutResponse = await fetch(`${baseUrl}/api/auth/logout`, {
    method: 'POST',
    headers: { Cookie: sessionCookie },
  })
  assert.equal(logoutResponse.status, 201)

  const expiredResponse = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { Cookie: sessionCookie },
  })
  const expiredBody = await expiredResponse.json() as { user: null }
  assert.equal(expiredBody.user, null)
})

test('HTTP validation rejects client-assigned roles and weak passwords', async () => {
  const response = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'forged-founder@example.test',
      displayName: 'Forged Founder',
      phoneNumber: '+20105550103',
      password: 'a-strong-password',
      role: 'FOUNDER',
    }),
  })
  assert.equal(response.status, 400)

  const missingPhoneResponse = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'missing-phone@example.test',
      displayName: 'Missing Phone',
      password: 'a-strong-password',
    }),
  })
  assert.equal(missingPhoneResponse.status, 400)
})

test('public counts come from the database, not seeded profiles', async () => {
  const response = await fetch(`${baseUrl}/api/public/summary`)
  const summary = await response.json() as {
    registeredPlayers: number
    founder: { displayName: string } | null
    chatbotAvailable: boolean
    chatbotMode: string
    emailRecoveryAvailable: boolean
    googleLoginAvailable: boolean
  }
  assert.equal(summary.registeredPlayers, 1)
  assert.equal(summary.founder, null)
  assert.equal(summary.chatbotAvailable, true)
  assert.equal(summary.chatbotMode, 'local')
  assert.equal(summary.emailRecoveryAvailable, false)
  assert.equal(summary.googleLoginAvailable, false)
})

test('public summary reports AI mode when the default provider key is configured', async () => {
  process.env.CHATBOT_API_KEY = 'test-only-provider-key'
  delete process.env.CHATBOT_API_URL
  delete process.env.CHATBOT_MODEL

  try {
    const response = await fetch(`${baseUrl}/api/public/summary`)
    const summary = await response.json() as { chatbotAvailable: boolean; chatbotMode: string }
    assert.equal(summary.chatbotAvailable, true)
    assert.equal(summary.chatbotMode, 'ai')
  } finally {
    delete process.env.CHATBOT_API_KEY
  }
})

test('public summary marks incomplete provider overrides unavailable', async () => {
  delete process.env.CHATBOT_API_KEY
  process.env.CHATBOT_API_URL = 'https://provider.example/v1/chat/completions'
  delete process.env.CHATBOT_MODEL

  try {
    const response = await fetch(`${baseUrl}/api/public/summary`)
    const summary = await response.json() as { chatbotAvailable: boolean; chatbotMode: string }
    assert.equal(summary.chatbotAvailable, false)
    assert.equal(summary.chatbotMode, 'local')
  } finally {
    delete process.env.CHATBOT_API_URL
  }
})

test('players can permanently delete their account and associated data', async () => {
  const founderResponse = await fetch(`${baseUrl}/api/auth/founder/bootstrap`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-founder-setup-secret': 'test-only-http-secret',
    },
    body: JSON.stringify({
      email: 'primary-founder@example.test',
      password: 'a-strong-founder-password',
    }),
  })
  assert.equal(founderResponse.status, 201)
  const founderCookie = founderResponse.headers.get('set-cookie')!.split(';', 1)[0]

  const loginResponse = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'http-player@example.test',
      password: 'a-new-strong-password',
    }),
  })
  assert.equal(loginResponse.status, 201)
  const playerCookie = loginResponse.headers.get('set-cookie')!.split(';', 1)[0]

  const chatResponse = await fetch(`${baseUrl}/api/chat/messages`, {
    method: 'POST',
    headers: { Cookie: playerCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: 'This message should be deleted with the account.' }),
  })
  assert.equal(chatResponse.status, 201)

  const wrongPasswordDeletion = await fetch(`${baseUrl}/api/profile/me`, {
    method: 'DELETE',
    headers: { Cookie: playerCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ currentPassword: 'wrong-current-password' }),
  })
  assert.equal(wrongPasswordDeletion.status, 401)

  const deletionResponse = await fetch(`${baseUrl}/api/profile/me`, {
    method: 'DELETE',
    headers: { Cookie: playerCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ currentPassword: 'a-new-strong-password' }),
  })
  assert.equal(deletionResponse.status, 200)
  assert.match(deletionResponse.headers.get('set-cookie') ?? '', /Max-Age=0/)
  assert.deepEqual(await deletionResponse.json(), { success: true })

  const deletedSessionResponse = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { Cookie: playerCookie },
  })
  assert.equal((await deletedSessionResponse.json() as { user: null }).user, null)

  const loginDeletedAccount = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'http-player@example.test',
      password: 'a-new-strong-password',
    }),
  })
  assert.equal(loginDeletedAccount.status, 401)

  const historyResponse = await fetch(`${baseUrl}/api/chat/messages`, {
    headers: { Cookie: founderCookie },
  })
  const history = await historyResponse.json() as {
    messages: Array<{ senderName: string; content: string }>
  }
  const deletedPlayerMessage = history.messages.find(
    (message) => message.content === 'This message should be deleted with the account.',
  )
  assert.equal(deletedPlayerMessage, undefined)

  const adminAccountsResponse = await fetch(`${baseUrl}/api/admin/users`, {
    headers: { Cookie: founderCookie },
  })
  const adminAccounts = await adminAccountsResponse.json() as { users: Array<{ email: string }> }
  assert.equal(adminAccounts.users.some((account) => account.email === 'http-player@example.test'), false)

  const primaryFounderDeletion = await fetch(`${baseUrl}/api/profile/me`, {
    method: 'DELETE',
    headers: { Cookie: founderCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ currentPassword: 'a-strong-founder-password' }),
  })
  assert.equal(primaryFounderDeletion.status, 409)
})

test('password reset tokens are one-time and Google registrations still require a phone', async () => {
  const registered = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'recovery@example.test',
      displayName: 'Recovery User',
      phoneNumber: '+20105550119',
      password: 'a-strong-recovery-password',
    }),
  })
  assert.equal(registered.status, 201)
  const oldCookie = registered.headers.get('set-cookie')!.split(';', 1)[0]
  const authService = app.get(AuthService)
  const reset = await authService.createPasswordResetToken('recovery@example.test', 'recovery-service-test')
  assert.ok(reset)

  const resetResponse = await fetch(`${baseUrl}/api/auth/password-reset/confirm`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: reset.token, newPassword: 'a-new-recovery-password' }),
  })
  assert.equal(resetResponse.status, 201)
  assert.deepEqual(await resetResponse.json(), { success: true })
  const reusedToken = await fetch(`${baseUrl}/api/auth/password-reset/confirm`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: reset.token, newPassword: 'another-new-password' }),
  })
  assert.equal(reusedToken.status, 400)
  const revokedSession = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { Cookie: oldCookie },
  })
  assert.equal((await revokedSession.json() as { user: null }).user, null)

  const unavailableEmail = await fetch(`${baseUrl}/api/auth/password-reset/request`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'recovery@example.test' }),
  })
  assert.equal(unavailableEmail.status, 503)
  const unavailableGoogle = await fetch(`${baseUrl}/api/auth/google`, { redirect: 'manual' })
  assert.equal(unavailableGoogle.status, 503)

  const googlePending = await authService.loginWithGoogle('google-user@example.test', 'Google User', 'google-service-test')
  assert.ok('registrationToken' in googlePending)
  const googleRegistration = await authService.completeGoogleRegistration(googlePending.registrationToken, '+20105550120')
  assert.equal(googleRegistration.user.email, 'google-user@example.test')
  const googleLogin = await authService.loginWithGoogle('google-user@example.test', 'Google User', 'google-service-test')
  assert.equal(googleLogin.user.id, googleRegistration.user.id)
})

test('local help chatbot responds without an external AI provider', async () => {
  const response = await fetch(`${baseUrl}/api/chatbot/message`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messages: [{ role: 'user', content: 'How do I change the language?' }],
    }),
  })
  assert.equal(response.status, 201)
  const body = await response.json() as { role: string; content: string; mode: string }
  assert.equal(body.role, 'assistant')
  assert.equal(body.mode, 'local')
  assert.match(body.content, /Arabic and English/)
})

test('local help chatbot greets Arabic users naturally', async () => {
  const response = await fetch(`${baseUrl}/api/chatbot/message`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messages: [{ role: 'user', content: 'السلام عليكم' }],
    }),
  })
  assert.equal(response.status, 201)
  const body = await response.json() as { content: string; mode: string }
  assert.equal(body.mode, 'local')
  assert.match(body.content, /وعليكم السلام/)
})

test('local tutor teaches a specific agricultural concept', async () => {
  const response = await fetch(`${baseUrl}/api/chatbot/message`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messages: [{ role: 'user', content: 'اشرح البناء الضوئي' }],
    }),
  })
  assert.equal(response.status, 201)
  const body = await response.json() as { role: string; content: string; mode: string }
  assert.equal(body.role, 'assistant')
  assert.equal(body.mode, 'local')
  assert.match(body.content, /الكلوروفيل/)
  assert.match(body.content, /للمراجعة/)
})
