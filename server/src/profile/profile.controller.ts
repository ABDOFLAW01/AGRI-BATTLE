import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  Headers,
  Inject,
  NotFoundException,
  Patch,
  Post,
  Res,
  StreamableFile,
  UnauthorizedException,
  UploadedFile,
  UseInterceptors,
  ValidationPipe,
} from '@nestjs/common'
import type { Response } from 'express'
import { FileInterceptor } from '@nestjs/platform-express'
import { diskStorage } from 'multer'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, unlinkSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
import { AuthService } from '../auth/auth.service.js'
import { isUserRole } from '../auth/roles.js'
import { ChangePasswordDto, DeleteAccountDto } from '../auth/auth.dto.js'
import { clearSessionCookie, getSessionToken } from '../auth/session-cookie.js'
import { eraseAccountData } from '../database/account-deletion.js'
import { DatabaseService } from '../database/database.service.js'
import { UpdateProfileDto } from './profile.dto.js'

interface ProfileRow {
  id: string
  email: string
  display_name: string
  phone_number: string | null
  bio: string
  avatar_key: string
  avatar_file_name: string | null
  role: 'PLAYER' | 'FOUNDER'
  is_admin: boolean | number
  staff_role: string
  created_at: string
}

const avatarExtensions = new Map([
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp'],
])

function isUniqueViolation(error: unknown) {
  return error instanceof Error
    && (('code' in error && error.code === '23505')
      || error.message.includes('UNIQUE constraint failed'))
}

function avatarDirectory() {
  if (process.env.VERCEL) return resolve('/tmp', 'agri-battle', 'avatars')
  const databasePath = resolve(process.env.AGRI_BATTLE_DB ?? '.data/agri-battle.sqlite')
  return resolve(dirname(databasePath), 'avatars')
}

function getImageMime(filePath: string) {
  const data = readFileSync(filePath)
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg'
  if (data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png'
  if (
    data.length >= 12
    && data.toString('ascii', 0, 4) === 'RIFF'
    && data.toString('ascii', 8, 12) === 'WEBP'
  ) return 'image/webp'
  return null
}

@Controller('api/profile')
export class ProfileController {
  constructor(
    @Inject(AuthService)
    private readonly authService: AuthService,
    @Inject(DatabaseService)
    private readonly database: DatabaseService,
  ) {}

  @Get('me')
  async getProfile(@Headers('cookie') cookieHeader?: string) {
    const user = await this.requireUser(cookieHeader)
    const profile = await this.database.db.prepare(`
      SELECT id, email, display_name, phone_number, bio, avatar_key,
        avatar_file_name, role, is_admin, staff_role, created_at
      FROM users WHERE id = ?
    `).get(user.id) as ProfileRow | undefined
    if (!profile) throw new NotFoundException('الحساب غير موجود.')
    const primaryFounder = await this.database.db.prepare(
      "SELECT value FROM system_settings WHERE key = 'founder_user_id'",
    ).get() as { value: string } | undefined

    return {
      profile: {
        id: profile.id,
        email: profile.email,
        displayName: profile.display_name,
        phoneNumber: profile.phone_number ?? '',
        bio: profile.bio,
        avatarKey: profile.avatar_key,
        avatarUrl: profile.avatar_file_name
          ? `/api/profile/avatar?v=${encodeURIComponent(profile.avatar_file_name)}`
          : null,
        role: isUserRole(profile.staff_role)
          ? profile.staff_role
          : profile.role === 'FOUNDER'
            ? 'FOUNDER'
            : profile.is_admin
              ? 'ADMIN_ASSISTANT'
              : 'PLAYER',
        isPrimaryFounder: primaryFounder?.value === profile.id,
        createdAt: profile.created_at,
      },
    }
  }

  @Patch('me')
  async updateProfile(
    @Headers('cookie') cookieHeader: string | undefined,
    @Body(new ValidationPipe({
      expectedType: UpdateProfileDto,
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    })) body: UpdateProfileDto,
  ) {
    const user = await this.requireUser(cookieHeader)
    const displayName = body.displayName.trim().normalize('NFKC')
    const primaryFounder = await this.database.db.prepare(
      "SELECT value FROM system_settings WHERE key = 'founder_user_id'",
    ).get() as { value: string } | undefined
    const isPrimaryFounder = primaryFounder?.value === user.id
    if (isPrimaryFounder && displayName !== 'الحداد') {
      throw new ConflictException('اسم المؤسس الأساسي ثابت ولا يمكن تغييره.')
    }
    if (!isPrimaryFounder && displayName.toLocaleLowerCase('ar') === 'الحداد') {
      throw new ConflictException('اسم المؤسس محجوز.')
    }

    const currentProfile = await this.database.db.prepare(
      'SELECT phone_number FROM users WHERE id = ?',
    ).get(user.id) as { phone_number: string | null } | undefined
    const phoneNumber = body.phoneNumber === undefined
      ? currentProfile?.phone_number ?? null
      : body.phoneNumber.replace(/[\s()-]/g, '')
    if (body.phoneNumber !== undefined && !/^\+?[1-9]\d{6,14}$/.test(phoneNumber ?? '')) {
      throw new BadRequestException('رقم الهاتف غير صالح. استخدم صيغة دولية صحيحة.')
    }

    try {
      await this.database.db.prepare(`
        UPDATE users SET display_name = ?, phone_number = ?, bio = ?, avatar_key = ?
        WHERE id = ?
      `).run(displayName, phoneNumber, body.bio.trim(), body.avatarKey, user.id)
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException('اسم العرض أو رقم الهاتف مستخدم بالفعل.')
      }
      throw error
    }

    return this.getProfile(cookieHeader)
  }

  @Patch('me/password')
  async changePassword(
    @Headers('cookie') cookieHeader: string | undefined,
    @Body(new ValidationPipe({
      expectedType: ChangePasswordDto,
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    })) body: ChangePasswordDto,
  ) {
    const user = await this.requireUser(cookieHeader)
    return this.authService.changePassword(
      user.id,
      getSessionToken(cookieHeader),
      body.currentPassword,
      body.newPassword,
    )
  }

  @Delete('me')
  async deleteAccount(
    @Headers('cookie') cookieHeader: string | undefined,
    @Body(new ValidationPipe({
      expectedType: DeleteAccountDto,
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    })) body: DeleteAccountDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    const user = await this.requireUser(cookieHeader)
    await this.authService.verifyCurrentPassword(user.id, body.currentPassword)

    let avatarFileName: string | null = null
    await this.database.db.transaction(async () => {
      const primaryFounder = await this.database.db.prepare(
        "SELECT value FROM system_settings WHERE key = 'founder_user_id'",
      ).get() as { value: string } | undefined
      if (primaryFounder?.value === user.id) {
        throw new ConflictException('لا يمكن حذف حساب المؤسس الأساسي.')
      }

      const account = await this.database.db.prepare(`
        SELECT avatar_file_name FROM users
        WHERE id = ? AND account_status = 'ACTIVE'
      `).get(user.id) as { avatar_file_name: string | null } | undefined
      if (!account) throw new NotFoundException('الحساب غير موجود أو سبق حذفه.')
      avatarFileName = account.avatar_file_name

      await this.database.db.prepare('DELETE FROM admin_audit WHERE actor_id = ?').run(user.id)
      await this.database.db.prepare('UPDATE admin_audit SET target_id = NULL WHERE target_id = ?')
        .run(user.id)
      const removed = await eraseAccountData(this.database.db, user.id, primaryFounder?.value ?? null)
      if (removed.changes !== 1) throw new ConflictException('تعذّر حذف الحساب. حدّث الصفحة وحاول مجددًا.')
    })

    this.removeAvatarFile(avatarFileName)
    clearSessionCookie(response)
    return { success: true }
  }

  @Post('me/avatar')
  @UseInterceptors(FileInterceptor('file', {
    storage: diskStorage({
      destination: (_request, _file, callback) => {
        const directory = avatarDirectory()
        try {
          mkdirSync(directory, { recursive: true })
          callback(null, directory)
        } catch (error) {
          callback(error instanceof Error ? error : new Error('تعذّر إنشاء مجلد الصور.'), directory)
        }
      },
      filename: (_request, file, callback) => {
        const extension = avatarExtensions.get(file.mimetype)
        callback(null, `${randomUUID()}${extension ?? '.bin'}`)
      },
    }),
    limits: { fileSize: process.env.VERCEL ? 4 * 1024 * 1024 : 5 * 1024 * 1024, files: 1 },
    fileFilter: (_request, file, callback) => {
      callback(avatarExtensions.has(file.mimetype) ? null : new BadRequestException('ارفع صورة JPG أو PNG أو WebP.'), avatarExtensions.has(file.mimetype))
    },
  }))
  async uploadAvatar(
    @Headers('cookie') cookieHeader: string | undefined,
    @UploadedFile() file: { filename: string; mimetype: string; path: string } | undefined,
  ) {
    let saved = false
    try {
      const user = await this.requireUser(cookieHeader)
      if (!file) throw new BadRequestException('اختر صورة قبل الرفع.')
      if (getImageMime(file.path) !== file.mimetype) {
        throw new BadRequestException('محتوى الملف لا يطابق صيغة الصورة المسموح بها.')
      }
      const previous = await this.database.db.prepare(
        'SELECT avatar_file_name FROM users WHERE id = ?',
      ).get(user.id) as { avatar_file_name: string | null } | undefined
      await this.database.db.prepare('UPDATE users SET avatar_file_name = ?, avatar_data = ? WHERE id = ?')
        .run(file.filename, readFileSync(file.path), user.id)
      saved = true
      unlinkSync(file.path)
      this.removeAvatarFile(previous?.avatar_file_name ?? null)
      return this.getProfile(cookieHeader)
    } catch (error) {
      if (!saved && file && existsSync(file.path)) unlinkSync(file.path)
      throw error
    }
  }

  @Delete('me/avatar')
  async removeAvatar(@Headers('cookie') cookieHeader?: string) {
    const user = await this.requireUser(cookieHeader)
    const previous = await this.database.db.prepare(
      'SELECT avatar_file_name FROM users WHERE id = ?',
    ).get(user.id) as { avatar_file_name: string | null } | undefined
    await this.database.db.prepare('UPDATE users SET avatar_file_name = NULL, avatar_data = NULL WHERE id = ?')
      .run(user.id)
    this.removeAvatarFile(previous?.avatar_file_name ?? null)
    return this.getProfile(cookieHeader)
  }

  @Get('avatar')
  async getAvatar(@Headers('cookie') cookieHeader?: string) {
    const user = await this.requireUser(cookieHeader)
    const row = await this.database.db.prepare(
      'SELECT avatar_file_name, avatar_data FROM users WHERE id = ?',
    ).get(user.id) as { avatar_file_name: string | null; avatar_data: Uint8Array | null } | undefined
    const fileName = row?.avatar_file_name
    if (!fileName || basename(fileName) !== fileName) {
      throw new NotFoundException('الصورة الشخصية غير موجودة.')
    }
    const mimeType = [...avatarExtensions.entries()].find(([, extension]) => fileName.endsWith(extension))?.[0]
    if (!mimeType) throw new NotFoundException('صيغة الصورة غير مدعومة.')
    let data: Buffer
    if (row.avatar_data) {
      data = Buffer.from(row.avatar_data as Uint8Array)
    } else {
      const filePath = resolve(this.database.avatarsDirectory, fileName)
      if (dirname(filePath) !== this.database.avatarsDirectory || !existsSync(filePath)) {
        throw new NotFoundException('الصورة الشخصية غير موجودة.')
      }
      data = readFileSync(filePath)
    }
    return new StreamableFile(data, {
      type: mimeType,
      disposition: 'inline',
    })
  }

  private async requireUser(cookieHeader: string | undefined) {
    const user = await this.authService.getUserForSession(getSessionToken(cookieHeader))
    if (!user) throw new UnauthorizedException('سجّل الدخول للوصول إلى ملفك الشخصي.')
    return user
  }

  private removeAvatarFile(fileName: string | null) {
    if (!fileName || basename(fileName) !== fileName) return
    const filePath = resolve(this.database.avatarsDirectory, fileName)
    if (dirname(filePath) === this.database.avatarsDirectory && existsSync(filePath)) {
      unlinkSync(filePath)
    }
  }
}
