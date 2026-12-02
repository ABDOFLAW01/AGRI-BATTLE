import 'reflect-metadata'
import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const temporaryDirectory = mkdtempSync(join(tmpdir(), 'agri-battle-auth-'))
process.env.AGRI_BATTLE_DB = join(temporaryDirectory, 'auth.sqlite')
delete process.env.DATABASE_URL
process.env.FOUNDER_SETUP_SECRET = 'test-only-founder-secret'

const { DatabaseService } = await import('../src/database/database.service')
const { AuthService } = await import('../src/auth/auth.service')
let database = new DatabaseService()
let auth = new AuthService(database)

after(async () => {
  await database.onModuleDestroy()
  rmSync(temporaryDirectory, { recursive: true, force: true })
})

test('registers a persisted player and authenticates a session', async () => {
  const registered = await auth.register({
    email: 'player@example.test',
    displayName: 'Player One',
    phoneNumber: '+20105550101',
    password: 'a-strong-test-password',
  })

  assert.equal(registered.user.role, 'PLAYER')
  assert.equal((await auth.getUserForSession(registered.token))?.id, registered.user.id)

  const loggedIn = await auth.login('PLAYER@example.test', 'a-strong-test-password')
  assert.equal(loggedIn.user.id, registered.user.id)
  assert.equal((await auth.getUserForSession(loggedIn.token))?.email, 'player@example.test')

  await auth.logout(loggedIn.token)
  assert.equal(await auth.getUserForSession(loggedIn.token), null)
})

test('rejects duplicate accounts and invalid passwords', async () => {
  await assert.rejects(
    auth.register({
      email: 'player@example.test',
      displayName: 'A different name',
      phoneNumber: '+20105550102',
      password: 'another-strong-password',
    }),
    /البريد الإلكتروني أو اسم العرض أو رقم الهاتف مستخدم بالفعل/,
  )

  await assert.rejects(
    auth.register({
      email: 'another-player@example.test',
      displayName: 'Another Player',
      phoneNumber: '+20105550101',
      password: 'another-strong-password',
    }),
    /البريد الإلكتروني أو اسم العرض أو رقم الهاتف مستخدم بالفعل/,
  )

  await assert.rejects(
    auth.login('player@example.test', 'incorrect-password'),
    /البريد الإلكتروني أو كلمة المرور غير صحيحة/,
  )
})

test('only the configured bootstrap secret can create one founder', async () => {
  await assert.rejects(
    auth.bootstrapFounder(
      { email: 'founder@example.test', password: 'founder-test-password' },
      'wrong-secret',
    ),
    /رمز تهيئة المؤسس غير صحيح/,
  )

  const founder = await auth.bootstrapFounder(
    { email: 'founder@example.test', password: 'founder-test-password' },
    'test-only-founder-secret',
  )
  assert.equal(founder.user.role, 'FOUNDER')
  assert.equal(founder.user.displayName, 'الحداد')

  await assert.rejects(
    auth.bootstrapFounder(
      { email: 'another@example.test', password: 'another-founder-password' },
      'test-only-founder-secret',
    ),
    /تم إنشاء حساب المؤسس بالفعل/,
  )
})

test('accounts survive closing and reopening the database', async () => {
  await database.onModuleDestroy()
  database = new DatabaseService()
  auth = new AuthService(database)

  const loggedIn = await auth.login('player@example.test', 'a-strong-test-password')
  assert.equal(loggedIn.user.displayName, 'Player One')
})
