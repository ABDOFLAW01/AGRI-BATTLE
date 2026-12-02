import { Module } from '@nestjs/common'
import { AppController } from './app.controller.js'
import { AuthController } from './auth/auth.controller.js'
import { EmailService } from './auth/email.service.js'
import { AuthService } from './auth/auth.service.js'
import { ChatbotController } from './chatbot/chatbot.controller.js'
import { ChatbotService } from './chatbot/chatbot.service.js'
import { DatabaseService } from './database/database.service.js'
import { ProfileController } from './profile/profile.controller.js'
import { ArenaController } from './arena/arena.controller.js'
import { AdminController } from './admin/admin.controller.js'
import { ChatController } from './chat/chat.controller.js'
import { MaterialsController } from './materials/materials.controller.js'

@Module({
  controllers: [AppController, AuthController, ChatbotController, ProfileController, ArenaController, AdminController, ChatController, MaterialsController],
  providers: [DatabaseService, AuthService, EmailService, ChatbotService],
})
export class AppModule {}
