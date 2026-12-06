import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Header,
  HttpException,
  HttpStatus,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Post,
  StreamableFile,
  UnauthorizedException,
  UploadedFile,
  UseInterceptors,
  ValidationPipe,
} from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import { memoryStorage } from 'multer'
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
import { AuthService } from '../auth/auth.service.js'
import { getSessionToken } from '../auth/session-cookie.js'
import { DatabaseService } from '../database/database.service.js'
import { EditChatMessageDto, ReactChatMessageDto, ReportChatMessageDto, SendChatMessageDto } from './chat.dto.js'

const MAX_ATTACHMENT_SIZE = 2 * 1024 * 1024
type ChatAttachmentKind = 'image' | 'audio'
type UploadedChatFile = {
  buffer: Buffer
  mimetype: string
  originalname: string
}

function normalizedMimeType(mimeType: string) {
  return mimeType.split(';', 1)[0].trim().toLowerCase()
}

function attachmentKindFor(mimeType: string): ChatAttachmentKind | null {
  const normalized = normalizedMimeType(mimeType)
  if (['image/jpeg', 'image/png', 'image/webp'].includes(normalized)) return 'image'
  if (['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav', 'audio/x-wav'].includes(normalized)) {
    return 'audio'
  }
  return null
}

function hasExpectedSignature(mimeType: string, data: Buffer) {
  const mime = normalizedMimeType(mimeType)
  if (mime === 'image/jpeg') return data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff
  if (mime === 'image/png') return data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  if (mime === 'image/webp') return data.length >= 12 && data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP'
  if (mime === 'audio/webm') return data.length >= 4 && data.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))
  if (mime === 'audio/ogg') return data.length >= 4 && data.toString('ascii', 0, 4) === 'OggS'
  if (mime === 'audio/mp4') return data.length >= 12 && data.toString('ascii', 4, 8) === 'ftyp'
  if (mime === 'audio/mpeg') {
    return data.length >= 3 && (
      data.toString('ascii', 0, 3) === 'ID3'
      || (data[0] === 0xff && (data[1] & 0xe0) === 0xe0)
    )
  }
  if (mime === 'audio/wav' || mime === 'audio/x-wav') {
    return data.length >= 12 && data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WAVE'
  }
  return false
}

function attachmentFromRow(id: string, row: Record<string, unknown>, deleted: boolean) {
  if (deleted || typeof row.attachment_type !== 'string' || typeof row.attachment_kind !== 'string') return null
  if (row.attachment_kind !== 'image' && row.attachment_kind !== 'audio') return null
  return {
    url: `/api/chat/messages/${encodeURIComponent(id)}/media`,
    name: typeof row.attachment_name === 'string' ? row.attachment_name : 'attachment',
    mimeType: row.attachment_type,
    kind: row.attachment_kind,
  }
}

function asBuffer(data: unknown): Buffer | null {
  if (Buffer.isBuffer(data)) return data
  if (data instanceof Uint8Array) return Buffer.from(data)
  return null
}

@Controller('api/chat')
export class ChatController {
  private readonly messageWindows = new Map<string, { count: number; resetAt: number }>()

  constructor(
    @Inject(AuthService)
    private readonly authService: AuthService,
    @Inject(DatabaseService)
    private readonly database: DatabaseService,
  ) {}

  @Get('messages')
  async listMessages(@Headers('cookie') cookieHeader?: string) {
    const user = await this.requireUser(cookieHeader)
    const messages = []
    const rows = (await this.database.db.prepare(`
      SELECT m.id, m.sender_id, u.display_name, m.content, m.created_at,
      u.avatar_file_name, m.deleted_at, m.deleted_by, m.attachment_type, m.attachment_name, m.attachment_kind, m.edited_at
      FROM chat_messages m
      JOIN users u ON u.id = m.sender_id
      ORDER BY m.created_at DESC
      LIMIT 50
    `).all()).reverse()
    for (const row of rows) {
      const message = row as Record<string, unknown>
      const id = String(message.id)
      const deleted = message.deleted_at !== null
      const reactionRows = await this.database.db.prepare(`
        SELECT emoji, COUNT(*) AS count,
          MAX(CASE WHEN user_id = ? THEN 1 ELSE 0 END) AS reacted
        FROM chat_message_reactions
        WHERE message_id = ?
        GROUP BY emoji
        ORDER BY count DESC, emoji
      `).all(user.id, id) as Array<{ emoji: string; count: number; reacted: number }>
      messages.push({
        id,
        senderId: String(message.sender_id),
        senderName: String(message.display_name),
        senderAvatarUrl: typeof message.avatar_file_name === 'string'
          ? `/api/chat/users/${encodeURIComponent(String(message.sender_id))}/avatar?v=${encodeURIComponent(message.avatar_file_name)}`
          : null,
        content: deleted ? '' : String(message.content),
        createdAt: String(message.created_at),
        deleted,
        deletedBySender: deleted && message.deleted_by === message.sender_id,
        attachment: attachmentFromRow(id, message, deleted),
        editedAt: deleted || message.edited_at === null ? null : String(message.edited_at),
        reactions: reactionRows.map((reaction) => ({
          emoji: String(reaction.emoji),
          count: Number(reaction.count),
          reacted: Number(reaction.reacted) === 1,
        })),
      })
    }
    return { messages }
  }

  @Post('messages')
  @UseInterceptors(FileInterceptor('file', {
    storage: memoryStorage(),
    limits: { fileSize: MAX_ATTACHMENT_SIZE, files: 1 },
    fileFilter: (_request, file, callback) => {
      if (!attachmentKindFor(file.mimetype)) {
        callback(new HttpException('نوع المرفق غير مدعوم.', HttpStatus.BAD_REQUEST), false)
        return
      }
      callback(null, true)
    },
  }))
  async sendMessage(
    @Headers('cookie') cookieHeader: string | undefined,
    @Body(new ValidationPipe({
      expectedType: SendChatMessageDto,
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    })) body: SendChatMessageDto,
    @UploadedFile() file?: UploadedChatFile,
  ) {
    const user = await this.requireUser(cookieHeader)
    this.enforceRateLimit(user.id)
    const content = body.content?.trim() ?? ''
    const kind = file ? attachmentKindFor(file.mimetype) : null
    if (file && (!kind || !hasExpectedSignature(file.mimetype, file.buffer))) {
      throw new HttpException('محتوى المرفق لا يطابق نوعه.', HttpStatus.BAD_REQUEST)
    }
    if (!content && !file) throw new HttpException('لا يمكن إرسال رسالة فارغة.', HttpStatus.BAD_REQUEST)
    const id = randomUUID()
    const createdAt = new Date().toISOString()
    const attachmentName = file
      ? file.originalname
        .replace(/[\\/]/g, '_')
        .split('')
        .filter((character) => {
          const code = character.charCodeAt(0)
          return code >= 0x20 && code !== 0x7f
        })
        .join('')
        .slice(0, 120) || 'attachment'
      : null
    await this.database.db.prepare(`
      INSERT INTO chat_messages (
        id, sender_id, content, created_at, attachment_data, attachment_type, attachment_name, attachment_kind
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      user.id,
      content,
      createdAt,
      file?.buffer ?? null,
      file ? normalizedMimeType(file.mimetype) : null,
      attachmentName,
      kind,
    )
    const message = {
      id,
      senderId: user.id,
      senderName: user.displayName,
      content,
      createdAt,
      deleted: false,
      deletedBySender: false,
      attachment: file ? {
        url: `/api/chat/messages/${encodeURIComponent(id)}/media`,
        name: attachmentName,
        mimeType: normalizedMimeType(file.mimetype),
        kind,
      } : null,
      editedAt: null,
      reactions: [],
    }
    return { message }
  }

  @Get('users/:userId/avatar')
  @Header('Cache-Control', 'private, max-age=300')
  @Header('X-Content-Type-Options', 'nosniff')
  async getUserAvatar(
    @Headers('cookie') cookieHeader: string | undefined,
    @Param('userId') userId: string,
  ) {
    await this.requireUser(cookieHeader)
    const row = await this.database.db.prepare(
      'SELECT avatar_file_name, avatar_data FROM users WHERE id = ? AND account_status = ?',
    ).get(userId, 'ACTIVE') as { avatar_file_name: string | null; avatar_data: Uint8Array | null } | undefined
    const fileName = row?.avatar_file_name
    if (!fileName || basename(fileName) !== fileName) {
      throw new NotFoundException('الصورة الشخصية غير موجودة.')
    }
    const mimeType = fileName.endsWith('.jpg') ? 'image/jpeg'
      : fileName.endsWith('.png') ? 'image/png'
        : fileName.endsWith('.webp') ? 'image/webp'
          : null
    if (!mimeType) throw new NotFoundException('صيغة الصورة غير مدعومة.')
    let data: Buffer
    if (row.avatar_data) {
      data = Buffer.from(row.avatar_data)
    } else {
      const filePath = resolve(this.database.avatarsDirectory, fileName)
      if (dirname(filePath) !== this.database.avatarsDirectory || !existsSync(filePath)) {
        throw new NotFoundException('الصورة الشخصية غير موجودة.')
      }
      data = readFileSync(filePath)
    }
    return new StreamableFile(data, { type: mimeType, disposition: 'inline' })
  }

  @Post('messages/:id/report')
  async reportMessage(
    @Headers('cookie') cookieHeader: string | undefined,
    @Param('id') messageId: string,
    @Body(new ValidationPipe({
      expectedType: ReportChatMessageDto,
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    })) body: ReportChatMessageDto,
  ) {
    const reporter = await this.requireUser(cookieHeader)
    this.enforceRateLimit(reporter.id)
    const message = await this.database.db.prepare(`
      SELECT sender_id FROM chat_messages WHERE id = ? AND deleted_at IS NULL
    `).get(messageId) as { sender_id: string } | undefined
    if (!message) throw new NotFoundException('الرسالة غير موجودة.')
    if (message.sender_id === reporter.id) {
      throw new HttpException('لا يمكنك الإبلاغ عن رسالتك.', HttpStatus.BAD_REQUEST)
    }
    const createdAt = new Date().toISOString()
    const inserted = await this.database.db.prepare(`
      INSERT INTO chat_reports (id, message_id, reporter_id, reason, created_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(message_id, reporter_id) DO NOTHING
    `).run(randomUUID(), messageId, reporter.id, body.reason.trim(), createdAt)
    if (inserted.changes !== 1) {
      throw new HttpException('سبق أن أبلغت عن هذه الرسالة.', HttpStatus.CONFLICT)
    }
    return { success: true }
  }

  @Post('messages/:id/reactions')
  async reactToMessage(
    @Headers('cookie') cookieHeader: string | undefined,
    @Param('id') messageId: string,
    @Body(new ValidationPipe({
      expectedType: ReactChatMessageDto,
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    })) body: ReactChatMessageDto,
  ) {
    const user = await this.requireUser(cookieHeader)
    const message = await this.database.db.prepare(
      'SELECT id FROM chat_messages WHERE id = ? AND deleted_at IS NULL',
    ).get(messageId)
    if (!message) throw new NotFoundException('الرسالة غير موجودة.')
    const createdAt = new Date().toISOString()
    await this.database.db.prepare(`
      INSERT INTO chat_message_reactions (message_id, user_id, emoji, created_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(message_id, user_id, emoji) DO NOTHING
    `).run(messageId, user.id, body.emoji, createdAt)
    return { success: true, emoji: body.emoji }
  }

  @Delete('messages/:id/reactions/:emoji')
  async removeReaction(
    @Headers('cookie') cookieHeader: string | undefined,
    @Param('id') messageId: string,
    @Param('emoji') emoji: string,
  ) {
    const user = await this.requireUser(cookieHeader)
    if (!['👍', '❤️', '😂', '😮', '😢', '🙏'].includes(decodeURIComponent(emoji))) {
      throw new HttpException('الرياكشن غير مدعوم.', HttpStatus.BAD_REQUEST)
    }
    await this.database.db.prepare(`
      DELETE FROM chat_message_reactions
      WHERE message_id = ? AND user_id = ? AND emoji = ?
    `).run(messageId, user.id, decodeURIComponent(emoji))
    return { success: true }
  }

  @Get('messages/:id/media')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Content-Disposition', 'inline')
  async getMessageMedia(
    @Headers('cookie') cookieHeader: string | undefined,
    @Param('id') messageId: string,
  ) {
    await this.requireUser(cookieHeader)
    const row = await this.database.db.prepare(`
      SELECT attachment_data, attachment_type, deleted_at
      FROM chat_messages WHERE id = ?
    `).get(messageId) as Record<string, unknown> | undefined
    if (!row || row.deleted_at !== null || typeof row.attachment_type !== 'string') {
      throw new NotFoundException('المرفق غير موجود.')
    }
    const data = asBuffer(row.attachment_data)
    const mimeType = normalizedMimeType(row.attachment_type)
    if (!data || !attachmentKindFor(mimeType) || !hasExpectedSignature(mimeType, data)) {
      throw new NotFoundException('المرفق غير موجود.')
    }
    return new StreamableFile(data, { type: mimeType })
  }

  @Patch('messages/:id')
  async editMessage(
    @Headers('cookie') cookieHeader: string | undefined,
    @Param('id') messageId: string,
    @Body(new ValidationPipe({
      expectedType: EditChatMessageDto,
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    })) body: EditChatMessageDto,
  ) {
    const user = await this.requireUser(cookieHeader)
    const current = await this.database.db.prepare(`
      SELECT sender_id, attachment_data, deleted_at FROM chat_messages WHERE id = ?
    `).get(messageId) as Record<string, unknown> | undefined
    if (!current || current.deleted_at !== null || current.sender_id !== user.id) {
      throw new NotFoundException('الرسالة غير موجودة.')
    }
    const content = body.content.trim()
    if (!content && !asBuffer(current.attachment_data)) {
      throw new HttpException('لا يمكن ترك الرسالة فارغة.', HttpStatus.BAD_REQUEST)
    }
    const editedAt = new Date().toISOString()
    const result = await this.database.db.prepare(`
      UPDATE chat_messages SET content = ?, edited_at = ?
      WHERE id = ? AND sender_id = ? AND deleted_at IS NULL
    `).run(content, editedAt, messageId, user.id)
    if (result.changes === 0) throw new NotFoundException('الرسالة غير موجودة.')
    return { success: true, editedAt }
  }

  @Delete('messages/:id')
  async deleteMessage(
    @Headers('cookie') cookieHeader: string | undefined,
    @Param('id') messageId: string,
  ) {
    const user = await this.requireUser(cookieHeader)
    const deletedAt = new Date().toISOString()
    const result = await this.database.db.prepare(`
      UPDATE chat_messages
      SET content = '', attachment_data = NULL, attachment_type = NULL,
        attachment_name = NULL, attachment_kind = NULL, deleted_at = ?, deleted_by = ?, deletion_reason = NULL
      WHERE id = ? AND sender_id = ? AND deleted_at IS NULL
    `).run(deletedAt, user.id, messageId, user.id)
    if (result.changes === 0) throw new NotFoundException('الرسالة غير موجودة.')
    return { success: true }
  }

  private async requireUser(cookieHeader: string | undefined) {
    const user = await this.authService.getUserForSession(getSessionToken(cookieHeader))
    if (!user) throw new UnauthorizedException('سجّل الدخول لاستخدام الدردشة.')
    return user
  }

  private enforceRateLimit(userId: string) {
    const now = Date.now()
    for (const [id, window] of this.messageWindows) {
      if (window.resetAt <= now) this.messageWindows.delete(id)
    }
    const current = this.messageWindows.get(userId)
    if (current && current.count >= 30) {
      throw new HttpException('أرسلت رسائل كثيرة. انتظر قليلًا قبل المحاولة مجددًا.', HttpStatus.TOO_MANY_REQUESTS)
    }
    if (current) {
      current.count += 1
      return
    }
    this.messageWindows.set(userId, { count: 1, resetAt: now + 60_000 })
  }
}
