import {
  ConflictException,
  BadRequestException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
  NotFoundException,
} from '@nestjs/common'
import {
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
  scrypt,
  timingSafeEqual,
} from 'node:crypto'
import { isEmail } from 'class-validator'
import { DatabaseService } from '../database/database.service.js'
import type {
  AuthUser,
  FounderBootstrapDto,
  RegisterDto,
} from './auth.dto.js'
import { isUserRole } from './roles.js'

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000
const PASSWORD_RESET_TTL_MS = 60 * 60 * 1000
const GOOGLE_REGISTRATION_TTL_MS = 10 * 60 * 1000
const PASSWORD_KEY_LENGTH = 64
const SCRYPT_OPTIONS = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }

interface UserRow {
  id: string
  email: string
  display_name: string
  password_hash: string
  role: 'PLAYER' | 'FOUNDER'
  is_admin: boolean | number
  staff_role?: string
  suspended_until?: string | null
  created_at: string
}

function derivePassword(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, PASSWORD_KEY_LENGTH, SCRYPT_OPTIONS, (error, key) => {
      if (error) reject(error)
      else resolve(key)
    })
  })
}

function normalizeEmail(email: string) {
  return email.trim().toLowerCase()
}

function toAuthUser(row: UserRow): AuthUser {
  const role = isUserRole(row.staff_role)
    ? row.staff_role
    : row.role === 'FOUNDER'
      ? 'FOUNDER'
      : row.is_admin
        ? 'ADMIN_ASSISTANT'
        : 'PLAYER'
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    role,
    createdAt: row.created_at,
  }
}

@Injectable()
export class AuthService {
  private readonly authWindows = new Map<string, { count: number; resetAt: number }>()

  constructor(
    @Inject(DatabaseService)
    private readonly database: DatabaseService,
  ) {}

  async register(input: RegisterDto, clientIp = 'local') {
    this.enforceRateLimit(`register:${clientIp}`, 60, 60 * 60 * 1000)
    const email = normalizeEmail(input.email)
    const displayName = input.displayName.trim().normalize('NFKC')
    const phoneNumber = input.phoneNumber.replace(/[\s()-]/g, '')
    if (!/^\+?[1-9]\d{6,14}$/.test(phoneNumber)) {
      throw new BadRequestException('رقم الهاتف غير صالح. استخدم صيغة دولية صحيحة.')
    }

    if (displayName.toLocaleLowerCase('ar') === 'الحداد') {
      throw new ConflictException('اسم المؤسس محجوز ولا يمكن تسجيله كاسم عرض.')
    }

    const passwordHash = await this.hashPassword(input.password)
    const id = randomUUID()
    const createdAt = new Date().toISOString()
    const token = randomBytes(32).toString('base64url')

    try {
      await this.database.db.transaction(async () => {
        await this.database.db.prepare(`
          INSERT INTO users (id, email, display_name, phone_number, password_hash, role, created_at)
          VALUES (?, ?, ?, ?, ?, 'PLAYER', ?)
        `).run(id, email, displayName, phoneNumber, passwordHash, createdAt)
        await this.insertSession(token, id, createdAt)
      })
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        throw new ConflictException('البريد الإلكتروني أو اسم العرض أو رقم الهاتف مستخدم بالفعل.')
      }
      throw error
    }

    return {
      user: await this.getUserById(id),
      token,
    }
  }

  async login(emailInput: string, password: string, clientIp = 'local') {
    this.enforceRateLimit(`login:${clientIp}`, 60, 15 * 60 * 1000)
    const email = normalizeEmail(emailInput)
    const now = new Date().toISOString()
    const row = await this.database.db.prepare(`
      SELECT id, email, display_name, password_hash, role, is_admin, staff_role, created_at, suspended_until
      FROM users
      WHERE email = ? AND account_status = 'ACTIVE'
        AND (suspended_until IS NULL OR suspended_until <= ?)
    `).get(email, now) as UserRow | undefined

    if (!row) {
      await derivePassword(password, Buffer.alloc(16))
      throw new UnauthorizedException('البريد الإلكتروني أو كلمة المرور غير صحيحة.')
    }

    if (!(await this.verifyPassword(password, row.password_hash))) {
      throw new UnauthorizedException('البريد الإلكتروني أو كلمة المرور غير صحيحة.')
    }

    const token = randomBytes(32).toString('base64url')
    const createdAt = new Date().toISOString()
    await this.insertSession(token, row.id, createdAt)
    return { user: toAuthUser(row), token }
  }

  enforceGoogleLoginRateLimit(clientIp: string, stage = 'complete') {
    this.enforceRateLimit(`google-login:${stage}:${clientIp}`, 30, 15 * 60 * 1000)
  }

  enforcePasswordResetRateLimit(clientIp: string) {
    this.enforceRateLimit(`password-reset:${clientIp}`, 5, 15 * 60 * 1000)
  }

  async createPasswordResetToken(emailInput: string, clientIp: string) {
    this.enforcePasswordResetRateLimit(clientIp)
    const email = normalizeEmail(emailInput)
    this.enforceRateLimit(`password-reset-email:${this.hashToken(email)}`, 3, 60 * 60 * 1000)
    const user = await this.database.db.prepare(`
      SELECT id, email FROM users WHERE email = ? AND account_status = 'ACTIVE'
    `).get(email) as { id: string; email: string } | undefined
    if (!user) return null

    const token = randomBytes(32).toString('base64url')
    const createdAt = new Date().toISOString()
    const expiresAt = new Date(Date.now() + PASSWORD_RESET_TTL_MS).toISOString()
    await this.database.db.prepare('DELETE FROM password_reset_tokens WHERE user_id = ?').run(user.id)
    await this.database.db.prepare('DELETE FROM password_reset_tokens WHERE expires_at <= ?').run(createdAt)
    await this.database.db.prepare(`
      INSERT INTO password_reset_tokens (token_hash, user_id, expires_at, created_at)
      VALUES (?, ?, ?, ?)
    `).run(this.hashToken(token), user.id, expiresAt, createdAt)
    return { email: user.email, token }
  }

  async discardPasswordResetToken(token: string) {
    await this.database.db.prepare('DELETE FROM password_reset_tokens WHERE token_hash = ?')
      .run(this.hashToken(token))
  }

  async resetPassword(token: string, newPassword: string, clientIp: string) {
    this.enforceRateLimit(`password-reset-confirm:${clientIp}`, 10, 15 * 60 * 1000)
    const tokenHash = this.hashToken(token)
    const currentTime = new Date().toISOString()
    const reset = await this.database.db.prepare(`
      SELECT user_id FROM password_reset_tokens
      WHERE token_hash = ? AND expires_at > ?
    `).get(tokenHash, currentTime) as { user_id: string } | undefined
    if (!reset) throw new BadRequestException('رابط الاستعادة غير صالح أو انتهت صلاحيته.')

    const passwordHash = await this.hashPassword(newPassword)
    await this.database.db.transaction(async () => {
      const consumed = await this.database.db.prepare(`
        DELETE FROM password_reset_tokens WHERE token_hash = ? AND expires_at > ?
      `).run(tokenHash, new Date().toISOString())
      if (consumed.changes !== 1) {
        throw new BadRequestException('رابط الاستعادة غير صالح أو انتهت صلاحيته.')
      }
      const updated = await this.database.db.prepare(`
        UPDATE users SET password_hash = ?
        WHERE id = ? AND account_status = 'ACTIVE'
      `).run(passwordHash, reset.user_id)
      if (updated.changes !== 1) {
        throw new BadRequestException('تعذّر استعادة هذا الحساب.')
      }
      await this.database.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(reset.user_id)
      await this.database.db.prepare('DELETE FROM password_reset_tokens WHERE user_id = ?').run(reset.user_id)
    })
    return { success: true }
  }

  async loginWithGoogle(emailInput: string, displayName: string, clientIp: string) {
    this.enforceGoogleLoginRateLimit(clientIp)
    const email = normalizeEmail(emailInput)
    const existing = await this.database.db.prepare(`
      SELECT id, email, display_name, password_hash, role, is_admin, staff_role, created_at, account_status, suspended_until
      FROM users WHERE email = ?
    `).get(email) as (UserRow & { account_status: string }) | undefined
    if (existing) {
      if (existing.account_status !== 'ACTIVE' || (existing.suspended_until && existing.suspended_until > new Date().toISOString())) {
        throw new UnauthorizedException('تعذّر تسجيل الدخول بهذا الحساب.')
      }
      const token = randomBytes(32).toString('base64url')
      await this.insertSession(token, existing.id, new Date().toISOString())
      return { user: toAuthUser(existing), token }
    }

    const registrationToken = randomBytes(32).toString('base64url')
    const createdAt = new Date().toISOString()
    const normalizedName = await this.uniqueGoogleDisplayName(displayName, email)
    await this.database.db.prepare('DELETE FROM google_registration_tokens WHERE expires_at <= ?').run(createdAt)
    await this.database.db.prepare(`
      INSERT INTO google_registration_tokens (token_hash, email, display_name, expires_at, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(
      this.hashToken(registrationToken),
      email,
      normalizedName,
      new Date(Date.now() + GOOGLE_REGISTRATION_TTL_MS).toISOString(),
      createdAt,
    )
    return { registrationToken }
  }

  async completeGoogleRegistration(token: string, phoneInput: string) {
    const tokenHash = this.hashToken(token)
    const now = new Date().toISOString()
    const pending = await this.database.db.prepare(`
      SELECT email, display_name FROM google_registration_tokens
      WHERE token_hash = ? AND expires_at > ?
    `).get(tokenHash, now) as { email: string; display_name: string } | undefined
    if (!pending) throw new BadRequestException('انتهت صلاحية تسجيل Google. ابدأ تسجيل الدخول مرة أخرى.')

    const phoneNumber = phoneInput.replace(/[\s()-]/g, '')
    if (!/^\+?[1-9]\d{6,14}$/.test(phoneNumber)) {
      throw new BadRequestException('رقم الهاتف غير صالح. استخدم صيغة دولية صحيحة.')
    }
    const passwordHash = await this.hashPassword(randomBytes(32).toString('base64url'))
    const userId = randomUUID()
    const tokenForSession = randomBytes(32).toString('base64url')
    const createdAt = new Date().toISOString()

    try {
      return await this.database.db.transaction(async () => {
        const currentPending = await this.database.db.prepare(`
          SELECT email, display_name FROM google_registration_tokens
          WHERE token_hash = ? AND expires_at > ?
        `).get(tokenHash, new Date().toISOString()) as { email: string; display_name: string } | undefined
        if (!currentPending) {
          throw new BadRequestException('انتهت صلاحية تسجيل Google. ابدأ تسجيل الدخول مرة أخرى.')
        }
        const existing = await this.database.db.prepare(`
          SELECT id, email, display_name, password_hash, role, is_admin, staff_role, created_at, account_status, suspended_until
          FROM users WHERE email = ?
        `).get(currentPending.email) as (UserRow & { account_status: string }) | undefined
        if (existing) {
          if (existing.account_status !== 'ACTIVE' || (existing.suspended_until && existing.suspended_until > new Date().toISOString())) {
            throw new UnauthorizedException('تعذّر تسجيل الدخول بهذا الحساب.')
          }
          await this.database.db.prepare('DELETE FROM google_registration_tokens WHERE token_hash = ?').run(tokenHash)
          await this.insertSession(tokenForSession, existing.id, createdAt)
          return { user: toAuthUser(existing), token: tokenForSession }
        }

        const uniqueName = await this.uniqueGoogleDisplayName(currentPending.display_name, currentPending.email)
        await this.database.db.prepare(`
          INSERT INTO users (id, email, display_name, phone_number, password_hash, role, created_at)
          VALUES (?, ?, ?, ?, ?, 'PLAYER', ?)
        `).run(userId, currentPending.email, uniqueName, phoneNumber, passwordHash, createdAt)
        await this.database.db.prepare('DELETE FROM google_registration_tokens WHERE token_hash = ?').run(tokenHash)
        await this.insertSession(tokenForSession, userId, createdAt)
        return { user: await this.getUserById(userId), token: tokenForSession }
      })
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        throw new ConflictException('رقم الهاتف مستخدم بالفعل. استخدم رقمًا آخر.')
      }
      throw error
    }
  }

  async logout(token: string | null) {
    if (token) {
      await this.database.db.prepare('DELETE FROM sessions WHERE token_hash = ?')
        .run(this.hashToken(token))
    }
  }

  async getUserForSession(token: string | null): Promise<AuthUser | null> {
    if (!token) return null

    const tokenHash = this.hashToken(token)
    const now = new Date().toISOString()
    const row = await this.database.db.prepare(`
      SELECT u.id, u.email, u.display_name, u.password_hash, u.role, u.is_admin, u.staff_role, u.created_at, u.suspended_until
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ? AND s.expires_at > ? AND u.account_status = 'ACTIVE'
        AND (u.suspended_until IS NULL OR u.suspended_until <= ?)
    `).get(tokenHash, now, now) as UserRow | undefined

    if (!row) return null
    await this.database.db.prepare(`
      UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?
    `).run(now, tokenHash)
    return toAuthUser(row)
  }

  async changePassword(
    userId: string,
    sessionToken: string | null,
    currentPassword: string,
    newPassword: string,
  ) {
    if (!sessionToken) throw new UnauthorizedException('سجّل الدخول لتغيير كلمة المرور.')
    this.enforceRateLimit(`password-change:${userId}`, 5, 15 * 60 * 1000)
    const row = await this.database.db.prepare(
      'SELECT password_hash FROM users WHERE id = ? AND account_status = \'ACTIVE\'',
    ).get(userId) as { password_hash: string } | undefined
    if (!row || !(await this.verifyPassword(currentPassword, row.password_hash))) {
      throw new UnauthorizedException('كلمة المرور الحالية غير صحيحة.')
    }

    const passwordHash = await this.hashPassword(newPassword)
    const tokenHash = this.hashToken(sessionToken)
    await this.database.db.transaction(async () => {
      await this.database.db.prepare('UPDATE users SET password_hash = ? WHERE id = ?')
        .run(passwordHash, userId)
      await this.database.db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?')
        .run(userId, tokenHash)
      await this.database.db.prepare('DELETE FROM password_reset_tokens WHERE user_id = ?').run(userId)
    })
    return { success: true }
  }

  async verifyCurrentPassword(userId: string, currentPassword: string) {
    this.enforceRateLimit(`account-delete:${userId}`, 5, 15 * 60 * 1000)
    const row = await this.database.db.prepare(
      'SELECT password_hash FROM users WHERE id = ? AND account_status = \'ACTIVE\'',
    ).get(userId) as { password_hash: string } | undefined
    if (!row || !(await this.verifyPassword(currentPassword, row.password_hash))) {
      throw new UnauthorizedException('كلمة المرور الحالية غير صحيحة.')
    }
  }

  async bootstrapFounder(
    input: FounderBootstrapDto,
    providedSecret: string | undefined,
  ) {
    const configuredSecret = process.env.FOUNDER_SETUP_SECRET
    if (!configuredSecret) {
      throw new ServiceUnavailableException(
        'إعداد إنشاء حساب المؤسس غير مفعّل على الخادم.',
      )
    }

    const expected = createHmac('sha256', 'agri-battle-founder-bootstrap')
      .update(configuredSecret)
      .digest()
    const received = createHmac('sha256', 'agri-battle-founder-bootstrap')
      .update(providedSecret ?? '')
      .digest()

    if (!providedSecret || !timingSafeEqual(expected, received)) {
      throw new UnauthorizedException('رمز تهيئة المؤسس غير صحيح.')
    }

    const email = normalizeEmail(input.email)
    const configuredEmail = process.env.FOUNDER_EMAIL
    if (configuredEmail && normalizeEmail(configuredEmail) !== email) {
      throw new UnauthorizedException('البريد لا يطابق بريد المؤسس المُعدّ على الخادم.')
    }

    const founderExists = await this.database.db.prepare(
      "SELECT value FROM system_settings WHERE key = 'founder_user_id'",
    ).get() as { value: string } | undefined
    if (founderExists) {
      throw new ConflictException('تم إنشاء حساب المؤسس بالفعل.')
    }

    const displayName = 'الحداد'
    const passwordHash = await this.hashPassword(input.password)
    const id = randomUUID()
    const createdAt = new Date().toISOString()
    const token = randomBytes(32).toString('base64url')

    try {
      await this.database.db.transaction(async () => {
        const currentFounder = await this.database.db.prepare(
          "SELECT value FROM system_settings WHERE key = 'founder_user_id'",
        ).get()
        if (currentFounder) {
          throw new ConflictException('تم إنشاء حساب المؤسس بالفعل.')
        }
        await this.database.db.prepare(`
          INSERT INTO users (id, email, display_name, password_hash, role, is_admin, staff_role, created_at)
          VALUES (?, ?, ?, ?, 'FOUNDER', FALSE, 'FOUNDER', ?)
        `).run(id, email, displayName, passwordHash, createdAt)
        await this.database.db.prepare(`
          INSERT INTO system_settings (key, value) VALUES ('founder_user_id', ?)
        `).run(id)
        await this.insertSession(token, id, createdAt)
      })
    } catch (error) {
      if (error instanceof ConflictException) throw error
      if (this.isUniqueViolation(error)) {
        throw new ConflictException('البريد الإلكتروني أو اسم العرض مستخدم بالفعل.')
      }
      throw error
    }

    return {
      user: await this.getUserById(id),
      token,
    }
  }

  async repairPrimaryFounderCredentials(emailInput: string, password: string) {
    const email = normalizeEmail(emailInput)
    if (!isEmail(email)) throw new BadRequestException('أدخل بريدًا إلكترونيًا صالحًا.')
    if (password.length < 10 || password.length > 128) {
      throw new BadRequestException('يجب أن تكون كلمة المرور بين 10 و128 حرفًا.')
    }

    const primaryFounder = await this.database.db.prepare(`
      SELECT u.id
      FROM users u
      JOIN system_settings s ON s.key = 'founder_user_id' AND s.value = u.id
      WHERE u.role = 'FOUNDER' AND u.account_status = 'ACTIVE'
    `).get() as { id: string } | undefined
    if (!primaryFounder) throw new NotFoundException('حساب المؤسس الأساسي النشط غير موجود.')

    const passwordHash = await this.hashPassword(password)
    const createdAt = new Date().toISOString()
    try {
      await this.database.db.transaction(async () => {
        const updated = await this.database.db.prepare(`
          UPDATE users SET email = ?, password_hash = ?, staff_role = 'FOUNDER'
          WHERE id = ? AND role = 'FOUNDER' AND account_status = 'ACTIVE'
        `).run(email, passwordHash, primaryFounder.id)
        if (updated.changes !== 1) {
          throw new ConflictException('تغيرت حالة حساب المؤسس. أعد المحاولة.')
        }
        await this.database.db.prepare('DELETE FROM sessions WHERE user_id = ?')
          .run(primaryFounder.id)
        await this.database.db.prepare('DELETE FROM password_reset_tokens WHERE user_id = ?')
          .run(primaryFounder.id)
        await this.database.db.prepare(`
          INSERT INTO admin_audit (id, actor_id, target_id, action, reason, created_at)
          VALUES (?, ?, ?, 'FOUNDER_CREDENTIALS_RESET', 'Primary founder credentials repaired from the local CLI.', ?)
        `).run(randomUUID(), primaryFounder.id, primaryFounder.id, createdAt)
      })
    } catch (error) {
      if (error instanceof ConflictException) throw error
      if (this.isUniqueViolation(error)) {
        throw new ConflictException('هذا البريد مستخدم بالفعل في حساب آخر.')
      }
      throw error
    }

    return this.getUserById(primaryFounder.id)
  }

  async getPublicSummary() {
    const userCount = await this.database.db.prepare(
      "SELECT COUNT(*) AS count FROM users WHERE role = 'PLAYER' AND is_admin = FALSE AND account_status = 'ACTIVE'",
    ).get() as { count: number }
    const founder = await this.database.db.prepare(`
      SELECT u.display_name
      FROM users u
      JOIN system_settings s ON s.key = 'founder_user_id' AND s.value = u.id
      WHERE u.account_status = 'ACTIVE'
    `).get() as { display_name: string } | undefined

    const chatbotApiKey = process.env.CHATBOT_API_KEY?.trim()
    const hasProviderOverrides = Boolean(
      process.env.CHATBOT_API_URL?.trim() || process.env.CHATBOT_MODEL?.trim(),
    )
    const chatbotMode = chatbotApiKey ? 'ai' : 'local'

    return {
      registeredPlayers: Number(userCount.count),
      founder: founder ? { displayName: founder.display_name } : null,
      chatbotAvailable: Boolean(chatbotApiKey) || !hasProviderOverrides,
      chatbotMode,
      emailRecoveryAvailable: Boolean(
        process.env.SMTP_HOST
        && process.env.SMTP_USER
        && process.env.SMTP_PASS
        && process.env.EMAIL_FROM
        && (process.env.NODE_ENV !== 'production' || /^https:\/\//i.test(process.env.AGRI_BATTLE_PUBLIC_URL ?? '')),
      ),
      googleLoginAvailable: Boolean(
        process.env.GOOGLE_CLIENT_ID
        && process.env.GOOGLE_CLIENT_SECRET
        && process.env.GOOGLE_REDIRECT_URI
        && (process.env.NODE_ENV !== 'production'
          || (/^https:\/\//i.test(process.env.AGRI_BATTLE_PUBLIC_URL ?? '')
            && /^https:\/\//i.test(process.env.GOOGLE_REDIRECT_URI ?? ''))),
      ),
    }
  }

  private async getUserById(id: string): Promise<AuthUser> {
    const row = await this.database.db.prepare(`
      SELECT id, email, display_name, password_hash, role, is_admin, staff_role, created_at
      FROM users WHERE id = ?
    `).get(id) as UserRow | undefined
    if (!row) throw new Error('Registered account could not be loaded.')
    return toAuthUser(row)
  }

  private async hashPassword(password: string) {
    const salt = randomBytes(16)
    const derivedKey = await derivePassword(password, salt)
    return `scrypt$32768$8$1$${salt.toString('base64')}$${derivedKey.toString('base64')}`
  }

  private async verifyPassword(password: string, encodedHash: string) {
    const parts = encodedHash.split('$')
    if (parts.length !== 6 || parts[0] !== 'scrypt') return false
    const salt = Buffer.from(parts[4], 'base64')
    const expected = Buffer.from(parts[5], 'base64')
    if (salt.length !== 16 || expected.length !== PASSWORD_KEY_LENGTH) return false
    const actual = await derivePassword(password, salt)
    return timingSafeEqual(actual, expected)
  }

  private async insertSession(token: string, userId: string, createdAt: string) {
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString()
    await this.database.db.prepare(`
      DELETE FROM sessions WHERE expires_at <= ?
    `).run(createdAt)
    await this.database.db.prepare(`
      INSERT INTO sessions (token_hash, user_id, expires_at, created_at, last_seen_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(this.hashToken(token), userId, expiresAt, createdAt, createdAt)
  }

  private hashToken(token: string) {
    return createHash('sha256').update(token).digest('hex')
  }

  private isUniqueViolation(error: unknown) {
    return error instanceof Error
      && (('code' in error && error.code === '23505')
        || error.message.includes('UNIQUE constraint failed'))
  }

  private async uniqueGoogleDisplayName(name: string, email: string) {
    const preferred = name.trim().normalize('NFKC').replace(/\s+/g, ' ')
    const fallback = email.slice(0, email.lastIndexOf('@')).replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 24)
    const base = preferred.length >= 2 && preferred.toLocaleLowerCase('ar') !== 'الحداد'
      ? preferred
      : (fallback.length >= 2 ? fallback : 'Google member')

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const suffix = attempt === 0 ? '' : `-${randomBytes(2).toString('hex')}`
      const candidate = `${base.slice(0, 24 - suffix.length)}${suffix}`
      const existing = await this.database.db.prepare(
        'SELECT id FROM users WHERE lower(display_name) = lower(?)',
      ).get(candidate)
      if (!existing) return candidate
    }
    return `Google-${randomUUID().slice(0, 12)}`
  }

  private enforceRateLimit(key: string, maximum: number, windowMs: number) {
    const now = Date.now()
    for (const [entryKey, window] of this.authWindows) {
      if (window.resetAt <= now) this.authWindows.delete(entryKey)
    }

    const current = this.authWindows.get(key)
    if (current && current.count >= maximum) {
      throw new HttpException(
        'محاولات كثيرة. حاول مرة أخرى بعد انتهاء المهلة.',
        HttpStatus.TOO_MANY_REQUESTS,
      )
    }
    if (current) {
      current.count += 1
      return
    }
    this.authWindows.set(key, { count: 1, resetAt: now + windowMs })
  }
}
