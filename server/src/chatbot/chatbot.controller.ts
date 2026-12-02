import { Body, Controller, Headers, Inject, Ip, Post, ValidationPipe } from '@nestjs/common'
import { AuthService } from '../auth/auth.service.js'
import { getSessionToken } from '../auth/session-cookie.js'
import { ChatbotRequestDto } from './chatbot.dto.js'
import { ChatbotService } from './chatbot.service.js'

@Controller('api/chatbot')
export class ChatbotController {
  constructor(
    @Inject(ChatbotService)
    private readonly chatbotService: ChatbotService,
    @Inject(AuthService)
    private readonly authService: AuthService,
  ) {}

  @Post('message')
  async sendMessage(
    @Body(new ValidationPipe({
      expectedType: ChatbotRequestDto,
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    })) body: ChatbotRequestDto,
    @Ip() ip: string,
    @Headers('cookie') cookieHeader?: string,
  ) {
    const user = await this.authService.getUserForSession(getSessionToken(cookieHeader))
    return this.chatbotService.reply(body.messages, ip, user?.id ?? null, body.assistantType)
  }
}
