import { Module } from '@nestjs/common'
import { AppController } from './app.controller'
import { AuthController } from './auth/auth.controller'
import { EmailService } from './auth/email.service'
import { AuthService } from './auth/auth.service'
import { ChatbotController } from './chatbot/chatbot.controller'
import { ChatbotService } from './chatbot/chatbot.service'
import { DatabaseService } from './database/database.service'
import { ProfileController } from './profile/profile.controller'
import { ArenaController } from './arena/arena.controller'
import { AdminController } from './admin/admin.controller'
import { ChatController } from './chat/chat.controller'
import { MaterialsController } from './materials/materials.controller'

@Module({
  controllers: [AppController, AuthController, ChatbotController, ProfileController, ArenaController, AdminController, ChatController, MaterialsController],
  providers: [DatabaseService, AuthService, EmailService, ChatbotService],
})
export class AppModule {}
