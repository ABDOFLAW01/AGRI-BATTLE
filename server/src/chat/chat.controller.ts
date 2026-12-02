import {
  Body,
  Controller,
  Get,
  Headers,
  HttpException,
  HttpStatus,
  Inject,
  Post,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { AuthService } from '../auth/auth.service.js'
import { getSessionToken } from '../auth/session-cookie.js'
import { DatabaseService } from '../database/database.service.js'
import { SendChatMessageDto } from './chat.dto.js'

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
    await this.requireUser(cookieHeader)
    const messages = (await this.database.db.prepare(`
      SELECT m.id, m.sender_id, u.display_name, m.content, m.created_at, m.deleted_at
      FROM chat_messages m
      JOIN users u ON u.id = m.sender_id
      ORDER BY m.created_at DESC
      LIMIT 50
    `).all()).reverse().map((row) => ({
      id: String(row.id),
      senderId: String(row.sender_id),
      senderName: String(row.display_name),
      content: row.deleted_at === null ? String(row.content) : '',
      createdAt: String(row.created_at),
      deleted: row.deleted_at !== null,
    }))
    return { messages }
  }

  @Post('messages')
  async sendMessage(
    @Headers('cookie') cookieHeader: string | undefined,
    @Body(new ValidationPipe({
      expectedType: SendChatMessageDto,
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    })) body: SendChatMessageDto,
  ) {
    const user = await this.requireUser(cookieHeader)
    this.enforceRateLimit(user.id)
    const content = body.content.trim()
    if (!content) throw new HttpException('لا يمكن إرسال رسالة فارغة.', HttpStatus.BAD_REQUEST)
    const id = randomUUID()
    const createdAt = new Date().toISOString()
    await this.database.db.prepare(`
      INSERT INTO chat_messages (id, sender_id, content, created_at)
      VALUES (?, ?, ?, ?)
    `).run(id, user.id, content, createdAt)
    return {
      message: {
        id,
        senderId: user.id,
        senderName: user.displayName,
        content,
        createdAt,
        deleted: false,
      },
    }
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
