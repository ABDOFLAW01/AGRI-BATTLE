import { Controller, Get, Inject } from '@nestjs/common'
import { DatabaseService } from './database/database.service.js'
import { AuthService } from './auth/auth.service.js'

@Controller('api')
export class PublicController {
  constructor(
    @Inject(DatabaseService)
    private readonly database: DatabaseService,
    @Inject(AuthService)
    private readonly authService: AuthService,
  ) {}

  @Get('health')
  async getHealth() {
    await this.database.db.prepare('SELECT 1').get()
    return {
      status: 'ok',
      service: 'agri-battle-api',
      persistence: process.env.DATABASE_URL?.trim() ? 'postgresql' : 'sqlite',
      timestamp: new Date().toISOString(),
    }
  }

  @Get('public/summary')
  async getPublicSummary() {
    return this.authService.getPublicSummary()
  }
}
