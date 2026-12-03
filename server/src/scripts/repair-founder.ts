import 'reflect-metadata'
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
        reject(new Error('تم إلغاء إصلاح حساب المؤسس.'))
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
  if (!process.env.DATABASE_URL?.trim()) {
    throw new Error('DATABASE_URL غير مضبوط. أوقفنا العملية حتى لا نعدّل قاعدة SQLite المحلية.')
  }

  const prompt = createInterface({ input: stdin, output: stdout })
  const email = (await prompt.question('البريد الصحيح الجديد للمؤسس: ')).trim()
  prompt.close()

  const password = await readHidden('كلمة مرور جديدة (10 أحرف على الأقل، لن تظهر أثناء الكتابة): ')
  const confirmation = await readHidden('أعد كتابة كلمة المرور الجديدة: ')
  if (password !== confirmation) throw new Error('كلمتا المرور غير متطابقتين.')

  const confirmationPrompt = createInterface({ input: stdin, output: stdout })
  const confirmationText = await confirmationPrompt.question(
    'سيتم استبدال بريد المؤسس وكلمة مروره وإبطال جلساته. اكتب REPAIR للتأكيد: ',
  )
  confirmationPrompt.close()
  if (confirmationText !== 'REPAIR') throw new Error('تم إلغاء إصلاح حساب المؤسس.')

  const database = new DatabaseService()
  try {
    await database.onModuleInit()
    const auth = new AuthService(database)
    await auth.repairPrimaryFounderCredentials(email, password)
    console.log('تم تحديث بيانات المؤسس الأساسي وإبطال جلساته السابقة.')
  } finally {
    await database.onModuleDestroy()
  }
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'فشل إصلاح حساب المؤسس.')
  process.exitCode = 1
})
