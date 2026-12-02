import 'reflect-metadata'
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { createInterface } from 'node:readline/promises'
import { stdin, stdout } from 'node:process'
import { AuthService } from '../auth/auth.service.js'
import { DatabaseService } from '../database/database.service.js'

async function readHidden(prompt: string) {
  if (!stdin.isTTY || !stdin.setRawMode) {
    throw new Error('شغّل هذا الأمر من نافذة طرفية تفاعلية.')
  }

  stdout.write(prompt)
  stdin.setRawMode(true)
  stdin.resume()

  return new Promise<string>((resolve, reject) => {
    let value = ''
    const cleanup = () => {
      stdin.setRawMode(false)
      stdin.pause()
      stdin.off('data', onData)
      stdout.write('\n')
    }

    const onData = (chunk: Buffer) => {
      const character = chunk.toString('utf8')
      if (character === '\u0003') {
        cleanup()
        reject(new Error('تم إلغاء إعداد المؤسس.'))
        return
      }
      if (character === '\r' || character === '\n') {
        cleanup()
        resolve(value)
        return
      }
      if (character === '\u007f' || character === '\b') {
        value = value.slice(0, -1)
        return
      }
      value += character
    }

    stdin.on('data', onData)
  })
}

async function main() {
  if (existsSync('.env')) process.loadEnvFile()
  const prompt = createInterface({ input: stdin, output: stdout })
  const email = (await prompt.question('البريد الإلكتروني للمؤسس: ')).trim()
  prompt.close()

  const password = await readHidden('كلمة مرور قوية (10 أحرف على الأقل، لن تظهر أثناء الكتابة): ')
  if (password.length < 10 || password.length > 128) {
    throw new Error('يجب أن تكون كلمة المرور بين 10 و128 حرفًا.')
  }

  process.env.FOUNDER_SETUP_SECRET = randomBytes(32).toString('base64url')
  const database = new DatabaseService()
  try {
    await database.onModuleInit()
    const auth = new AuthService(database)
    const result = await auth.bootstrapFounder(
      { email, password },
      process.env.FOUNDER_SETUP_SECRET,
    )
    auth.logout(result.token)
    console.log(`تم إنشاء حساب المؤسس ${result.user.displayName} بنجاح.`)
  } finally {
    await database.onModuleDestroy()
  }
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'فشل إعداد حساب المؤسس.')
  process.exitCode = 1
})
