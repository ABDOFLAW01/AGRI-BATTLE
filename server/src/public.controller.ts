import { Controller, Get, Inject } from '@nestjs/common'
import { DatabaseService } from './database/database.service'
import { AuthService } from './auth/auth.service'

@Controller('api')
export class PublicController {
  constructor(
    @Inject(DatabaseService)
    private readonly database: DatabaseService,
    @Inject(AuthService)
    private readonly authService: AuthService,
  ) {}

  @Get('health')
  getHealth() {
    this.database.db.prepare('SELECT 1').get()
    return {
      status: 'ok',
      service: 'agri-battle-api',
      persistence: 'sqlite',
      timestamp: new Date().toISOString(),
    }
  }

  @Get('public/summary')
  getPublicSummary() {
    return this.authService.getPublicSummary()
  }
}
