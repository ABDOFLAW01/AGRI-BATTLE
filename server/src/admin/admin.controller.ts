import {
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Headers,
  Inject,
  BadRequestException,
  InternalServerErrorException,
  NotFoundException,
  Param,
  Patch,
  Post,
  UnauthorizedException,
  UploadedFile,
  UseInterceptors,
  ValidationPipe,
} from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, unlinkSync } from 'node:fs'
import { FileInterceptor } from '@nestjs/platform-express'
import { diskStorage } from 'multer'
import { basename, dirname, resolve } from 'node:path'
import { AuthService } from '../auth/auth.service.js'
import { getSessionToken } from '../auth/session-cookie.js'
import { eraseAccountData } from '../database/account-deletion.js'
import { DatabaseService } from '../database/database.service.js'
import {
  AddFounderDto,
  AddUserNoteDto,
  CreateExamDto,
  CreateMaterialDto,
  RemoveAccountDto,
  UpdateAdminUserDto,
  UpdateAdminUserRoleDto,
  UpdateExamStatusDto,
} from './admin.dto.js'

const uploadExtensions = new Map<string, string>([
  ['application/pdf', '.pdf'],
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp'],
  ['video/mp4', '.mp4'],
  ['video/webm', '.webm'],
])

const ONLINE_WINDOW_MS = 2 * 60 * 1000
const SITE_DESIGN_SETTING_KEY = 'site_design_published'

type SiteDesignSettings = {
  accent: string | null
  pageBackground: string | null
  surface: string | null
  text: string | null
  buttonBackground: string | null
  buttonText: string | null
  buttonRadius: number | null
  positions: Record<string, { x: number; y: number }>
  elements: Record<string, {
    color: string | null
    backgroundColor: string | null
    borderColor: string | null
    fontSize: number | null
    fontWeight: '400' | '500' | '600' | '700' | '800' | null
    textAlign: 'start' | 'center' | 'end' | null
    borderRadius: number | null
    borderWidth: number | null
    padding: number | null
    margin: number | null
    width: number | null
    opacity: number | null
  }>
}

const defaultSiteDesign: SiteDesignSettings = {
  accent: null,
  pageBackground: null,
  surface: null,
  text: null,
  buttonBackground: null,
  buttonText: null,
  buttonRadius: null,
  positions: {},
  elements: {},
}

function isSiteDesignSelector(selector: string) {
  return selector.length <= 2048
    && /^\.site-shell\[data-page="\/[a-zA-Z0-9/_-]*"\](?: > [a-z][a-z0-9-]*(?:\.[a-zA-Z0-9_-]+)*(?::nth-of-type\([1-9]\d*\))?){1,32}$/.test(selector)
}

function parseSiteDesign(value: unknown): SiteDesignSettings | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const design = value as Record<string, unknown>
  const colorKeys = ['accent', 'pageBackground', 'surface', 'text', 'buttonBackground', 'buttonText'] as const
  if (colorKeys.some((key) => design[key] !== null
    && (typeof design[key] !== 'string' || !/^#[\da-fA-F]{6}$/.test(design[key] as string)))) return null
  if (design.buttonRadius !== null && (typeof design.buttonRadius !== 'number'
    || !Number.isFinite(design.buttonRadius) || design.buttonRadius < 0 || design.buttonRadius > 40)) return null
  if (typeof design.positions !== 'object' || design.positions === null || Array.isArray(design.positions)) return null

  const entries = Object.entries(design.positions as Record<string, unknown>)
  if (entries.length > 200) return null
  const positions: SiteDesignSettings['positions'] = {}
  for (const [selector, value] of entries) {
    if (!isSiteDesignSelector(selector) || typeof value !== 'object' || value === null || Array.isArray(value)) return null
    const position = value as Record<string, unknown>
    if (typeof position.x !== 'number' || !Number.isFinite(position.x) || Math.abs(position.x) > 800
      || typeof position.y !== 'number' || !Number.isFinite(position.y) || Math.abs(position.y) > 800) return null
    positions[selector] = { x: position.x, y: position.y }
  }

  const rawElements = design.elements ?? {}
  if (typeof rawElements !== 'object' || rawElements === null || Array.isArray(rawElements)) return null
  const elementEntries = Object.entries(rawElements as Record<string, unknown>)
  if (elementEntries.length > 200) return null
  const elements: SiteDesignSettings['elements'] = {}
  const elementStyleKeys = [
    'color', 'backgroundColor', 'borderColor', 'fontSize', 'fontWeight', 'textAlign',
    'borderRadius', 'borderWidth', 'padding', 'margin', 'width', 'opacity',
  ] as const
  const styleColorKeys = ['color', 'backgroundColor', 'borderColor'] as const
  const numberRanges: Record<string, [number, number]> = {
    fontSize: [8, 80],
    borderRadius: [0, 40],
    borderWidth: [0, 10],
    padding: [0, 80],
    margin: [0, 80],
    width: [10, 100],
    opacity: [0, 100],
  }
  for (const [selector, value] of elementEntries) {
    if (!isSiteDesignSelector(selector) || typeof value !== 'object' || value === null || Array.isArray(value)) return null
    const style = value as Record<string, unknown>
    if (Object.keys(style).some((key) => !elementStyleKeys.includes(key as typeof elementStyleKeys[number]))) return null
    for (const key of styleColorKeys) {
      if (style[key] !== undefined && style[key] !== null
        && (typeof style[key] !== 'string' || !/^#[\da-fA-F]{6}$/.test(style[key] as string))) return null
    }
    for (const [key, [min, max]] of Object.entries(numberRanges)) {
      if (style[key] !== undefined && style[key] !== null
        && (typeof style[key] !== 'number' || !Number.isFinite(style[key] as number)
          || (style[key] as number) < min || (style[key] as number) > max)) return null
    }
    if (style.fontWeight !== undefined && style.fontWeight !== null
      && !['400', '500', '600', '700', '800'].includes(String(style.fontWeight))) return null
    if (style.textAlign !== undefined && style.textAlign !== null
      && !['start', 'center', 'end'].includes(String(style.textAlign))) return null
    elements[selector] = {
      color: style.color as string | null ?? null,
      backgroundColor: style.backgroundColor as string | null ?? null,
      borderColor: style.borderColor as string | null ?? null,
      fontSize: style.fontSize as number | null ?? null,
      fontWeight: style.fontWeight as SiteDesignSettings['elements'][string]['fontWeight'] ?? null,
      textAlign: style.textAlign as SiteDesignSettings['elements'][string]['textAlign'] ?? null,
      borderRadius: style.borderRadius as number | null ?? null,
      borderWidth: style.borderWidth as number | null ?? null,
      padding: style.padding as number | null ?? null,
      margin: style.margin as number | null ?? null,
      width: style.width as number | null ?? null,
      opacity: style.opacity as number | null ?? null,
    }
  }

  return {
    accent: design.accent as string | null,
    pageBackground: design.pageBackground as string | null,
    surface: design.surface as string | null,
    text: design.text as string | null,
    buttonBackground: design.buttonBackground as string | null,
    buttonText: design.buttonText as string | null,
    buttonRadius: design.buttonRadius as number | null,
    positions,
    elements,
  }
}

function materialsDirectory() {
  if (process.env.VERCEL) return resolve('/tmp', 'agri-battle', 'materials')
  const databasePath = resolve(process.env.AGRI_BATTLE_DB ?? '.data/agri-battle.sqlite')
  return resolve(dirname(databasePath), 'materials')
}

@Controller('api/admin')
export class AdminController {
  constructor(
    @Inject(AuthService)
    private readonly authService: AuthService,
    @Inject(DatabaseService)
    private readonly database: DatabaseService,
  ) {}

  @Get('design/published')
  async getPublishedDesign() {
    const stored = await this.database.db.prepare(
      'SELECT value FROM system_settings WHERE key = ?',
    ).get(SITE_DESIGN_SETTING_KEY) as { value: string } | undefined
    if (!stored) return { design: defaultSiteDesign }
    let parsed: unknown
    try {
      parsed = JSON.parse(stored.value)
    } catch {
      throw new InternalServerErrorException('إعدادات تصميم الموقع غير صالحة.')
    }
    const design = parseSiteDesign(parsed)
    if (!design) throw new InternalServerErrorException('إعدادات تصميم الموقع غير صالحة.')
    return { design }
  }

  @Get('design')
  async getSiteDesign(@Headers('cookie') cookieHeader?: string) {
    await this.requireFounder(cookieHeader)
    const result = await this.getPublishedDesign()
    return result
  }

  @Patch('design')
  async publishSiteDesign(
    @Headers('cookie') cookieHeader: string | undefined,
    @Body() body: unknown,
  ) {
    const actor = await this.requireFounder(cookieHeader)
    const design = parseSiteDesign(body)
    if (!design) throw new BadRequestException('إعدادات التصميم غير صالحة.')
    const createdAt = new Date().toISOString()
    await this.database.db.transaction(async () => {
      await this.database.db.prepare(`
        INSERT INTO system_settings (key, value) VALUES (?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value
      `).run(SITE_DESIGN_SETTING_KEY, JSON.stringify(design))
      await this.recordAudit(actor.id, null, 'SITE_DESIGN_PUBLISHED', 'Published website design customization.', createdAt)
    })
    return { success: true, design }
  }

  @Get('users')
  async listUsers(@Headers('cookie') cookieHeader?: string) {
    await this.requireAdmin(cookieHeader)
    const now = new Date().toISOString()
    const activeSince = new Date(Date.now() - ONLINE_WINDOW_MS).toISOString()
    const primaryFounder = await this.database.db.prepare(
      "SELECT value FROM system_settings WHERE key = 'founder_user_id'",
    ).get() as { value: string } | undefined
    const users = await this.database.db.prepare(`
      SELECT id, email, display_name, role, is_admin, points, target_points, wins, losses,
        account_status, created_at, deleted_at, deletion_reason,
        EXISTS (
          SELECT 1 FROM sessions s
          WHERE s.user_id = users.id AND s.expires_at > ? AND s.last_seen_at >= ?
        ) AS is_online
      FROM users
      ORDER BY CASE WHEN role = 'FOUNDER' THEN 0 WHEN is_admin = TRUE THEN 1 ELSE 2 END, created_at DESC
    `).all(now, activeSince)
    const notes = await this.database.db.prepare(`
      SELECT n.id, n.user_id, n.note, n.created_at, author.display_name AS author_name
      FROM admin_user_notes n
      JOIN users author ON author.id = n.author_id
      ORDER BY n.created_at DESC
      LIMIT 1000
    `).all()
    const notesByUser = new Map<string, Array<{ id: string; note: string; authorName: string; createdAt: string }>>()
    for (const note of notes) {
      const userId = String(note.user_id)
      const current = notesByUser.get(userId) ?? []
      current.push({
        id: String(note.id),
        note: String(note.note),
        authorName: String(note.author_name),
        createdAt: String(note.created_at),
      })
      notesByUser.set(userId, current)
    }
    return { users: users.map((row) => ({
      id: String(row.id),
      email: String(row.email),
      displayName: String(row.display_name),
      role: row.role === 'FOUNDER'
        ? 'FOUNDER' as const
        : row.is_admin
          ? 'ADMIN' as const
          : 'PLAYER' as const,
      points: Number(row.points),
      targetPoints: Number(row.target_points),
      wins: Number(row.wins),
      losses: Number(row.losses),
      notes: notesByUser.get(String(row.id)) ?? [],
      status: String(row.account_status),
      isOnline: Number(row.is_online) === 1,
      createdAt: String(row.created_at),
      deletedAt: row.deleted_at === null ? null : String(row.deleted_at),
      deletionReason: row.deletion_reason === null ? null : String(row.deletion_reason),
      isPrimaryFounder: String(row.id) === primaryFounder?.value,
    })), primaryFounderId: primaryFounder?.value ?? null }
  }

  @Patch('users/:id')
  async updateAccountTarget(
    @Headers('cookie') cookieHeader: string | undefined,
    @Param('id') targetId: string,
    @Body(new ValidationPipe({
      expectedType: UpdateAdminUserDto,
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    })) body: UpdateAdminUserDto,
  ) {
    const actor = await this.requireAdmin(cookieHeader)
    const updated = await this.database.db.prepare(`
      UPDATE users SET target_points = ?
      WHERE id = ? AND account_status = 'ACTIVE'
    `).run(body.targetPoints, targetId)
    if (updated.changes === 0) throw new NotFoundException('الحساب النشط غير موجود.')
    await this.database.db.prepare(`
      INSERT INTO admin_audit (id, actor_id, target_id, action, reason, created_at)
      VALUES (?, ?, ?, 'ACCOUNT_TARGET_UPDATED', ?, ?)
    `).run(
      randomUUID(),
      actor.id,
      targetId,
      `Target points set to ${body.targetPoints}`,
      new Date().toISOString(),
    )
    return { success: true, targetPoints: body.targetPoints }
  }

  @Patch('users/:id/role')
  async updateAccountRole(
    @Headers('cookie') cookieHeader: string | undefined,
    @Param('id') targetId: string,
    @Body(new ValidationPipe({
      expectedType: UpdateAdminUserRoleDto,
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    })) body: UpdateAdminUserRoleDto,
  ) {
    const actor = await this.requireAdmin(cookieHeader)
    if (targetId === actor.id) {
      throw new ForbiddenException('لا يمكنك تغيير رتبة حسابك من هذه الشاشة.')
    }

    const primaryFounder = await this.database.db.prepare(
      "SELECT value FROM system_settings WHERE key = 'founder_user_id'",
    ).get() as { value: string } | undefined
    if (primaryFounder?.value === targetId) {
      throw new ForbiddenException('لا يمكن تغيير رتبة المؤسس الأساسي.')
    }

    const target = await this.database.db.prepare(`
      SELECT id, role, is_admin, account_status FROM users WHERE id = ?
    `).get(targetId) as {
      id: string
      role: 'PLAYER' | 'FOUNDER'
      is_admin: boolean | number
      account_status: string
    } | undefined
    if (!target || target.account_status !== 'ACTIVE') {
      throw new NotFoundException('الحساب النشط غير موجود.')
    }
    const currentRole = target.role === 'FOUNDER'
      ? 'FOUNDER'
      : target.is_admin
        ? 'ADMIN'
        : 'PLAYER'
    if (currentRole === body.role) return { success: true, role: currentRole }

    const rawRole = body.role === 'FOUNDER' ? 'FOUNDER' : 'PLAYER'
    const isAdmin = body.role === 'ADMIN' ? 1 : 0
    const createdAt = new Date().toISOString()
    await this.database.db.transaction(async () => {
      const updated = await this.database.db.prepare(`
        UPDATE users SET role = ?, is_admin = CASE WHEN ? = 1 THEN TRUE ELSE FALSE END
        WHERE id = ? AND account_status = 'ACTIVE'
          AND id != COALESCE((SELECT value FROM system_settings WHERE key = 'founder_user_id'), '')
      `).run(rawRole, isAdmin, targetId)
      if (updated.changes !== 1) {
        throw new ConflictException('تغيرت حالة الحساب. حدّث القائمة وحاول مجددًا.')
      }
      await this.database.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(targetId)
      await this.database.db.prepare(`
        INSERT INTO admin_audit (id, actor_id, target_id, action, reason, created_at)
        VALUES (?, ?, ?, 'ACCOUNT_ROLE_UPDATED', ?, ?)
      `).run(
        randomUUID(),
        actor.id,
        targetId,
        `Role changed from ${currentRole} to ${body.role}`,
        createdAt,
      )
    })
    return { success: true, role: body.role }
  }

  @Patch('users/:id/restore')
  async restoreAccount(
    @Headers('cookie') cookieHeader: string | undefined,
    @Param('id') targetId: string,
  ) {
    const actor = await this.requireAdmin(cookieHeader)
    const target = await this.database.db.prepare(`
      SELECT id, account_status FROM users WHERE id = ?
    `).get(targetId) as { id: string; account_status: string } | undefined
    if (!target || target.account_status !== 'DELETED') {
      throw new NotFoundException('الحساب المعطّل غير موجود.')
    }
    const restoredAt = new Date().toISOString()
    await this.database.db.transaction(async () => {
      const restored = await this.database.db.prepare(`
        UPDATE users SET account_status = 'ACTIVE', deleted_at = NULL, deletion_reason = NULL
        WHERE id = ? AND account_status = 'DELETED' AND email NOT LIKE '%@deleted.invalid'
      `).run(targetId)
      if (restored.changes !== 1) throw new ConflictException('تغيرت حالة الحساب. حدّث القائمة وحاول مجددًا.')
      await this.database.db.prepare(`
        INSERT INTO admin_audit (id, actor_id, target_id, action, reason, created_at)
        VALUES (?, ?, ?, 'ACCOUNT_RESTORED', ?, ?)
      `).run(randomUUID(), actor.id, targetId, 'Account reactivated by founder', restoredAt)
    })
    return { success: true }
  }

  @Post('users/:id/notes')
  async addAccountNote(
    @Headers('cookie') cookieHeader: string | undefined,
    @Param('id') targetId: string,
    @Body(new ValidationPipe({
      expectedType: AddUserNoteDto,
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    })) body: AddUserNoteDto,
  ) {
    const actor = await this.requireAdmin(cookieHeader)
    const target = await this.database.db.prepare('SELECT id FROM users WHERE id = ?').get(targetId)
    if (!target) throw new NotFoundException('الحساب غير موجود.')
    const id = randomUUID()
    const createdAt = new Date().toISOString()
    const note = body.note.trim()
    await this.database.db.prepare(`
      INSERT INTO admin_user_notes (id, user_id, author_id, note, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(id, targetId, actor.id, note, createdAt)
    await this.database.db.prepare(`
      INSERT INTO admin_audit (id, actor_id, target_id, action, reason, created_at)
      VALUES (?, ?, ?, 'ACCOUNT_NOTE_ADDED', ?, ?)
    `).run(randomUUID(), actor.id, targetId, note.slice(0, 500), createdAt)
    return { note: { id, note, authorName: actor.displayName, createdAt } }
  }

  @Get('chat/messages')
  async listChatMessages(@Headers('cookie') cookieHeader?: string) {
    await this.requireAdmin(cookieHeader)
    const messages = (await this.database.db.prepare(`
      SELECT m.id, m.sender_id, sender.display_name AS sender_name, sender.email,
        m.content, m.created_at, m.deleted_at, m.deletion_reason
      FROM chat_messages m
      JOIN users sender ON sender.id = m.sender_id
      ORDER BY m.created_at DESC
      LIMIT 100
    `).all()).map((row) => ({
      id: String(row.id),
      senderId: String(row.sender_id),
      senderName: String(row.sender_name),
      senderEmail: String(row.email),
      content: String(row.content),
      createdAt: String(row.created_at),
      deleted: row.deleted_at !== null,
      deletedAt: row.deleted_at === null ? null : String(row.deleted_at),
      deletionReason: row.deletion_reason === null ? null : String(row.deletion_reason),
    }))
    return { messages }
  }

  @Delete('chat/messages/:id/review')
  async deleteReviewedChatMessage(
    @Headers('cookie') cookieHeader: string | undefined,
    @Param('id') messageId: string,
  ) {
    await this.requireAdmin(cookieHeader)
    const deleted = await this.database.db.prepare('DELETE FROM chat_messages WHERE id = ?').run(messageId)
    if (deleted.changes !== 1) throw new NotFoundException('الرسالة غير موجودة.')
    return { success: true }
  }

  @Get('ai-interactions')
  async listAiInteractions(@Headers('cookie') cookieHeader?: string) {
    await this.requireAdmin(cookieHeader)
    const interactions = (await this.database.db.prepare(`
      SELECT i.id, i.question, i.response, i.mode, i.created_at,
        u.display_name AS user_name, u.email AS user_email
      FROM ai_interactions i
      LEFT JOIN users u ON u.id = i.user_id
      ORDER BY i.created_at DESC
      LIMIT 100
    `).all()).map((row) => ({
      id: String(row.id),
      question: String(row.question),
      response: String(row.response),
      mode: String(row.mode),
      createdAt: String(row.created_at),
      userName: row.user_name === null ? 'زائر' : String(row.user_name),
      userEmail: row.user_email === null ? null : String(row.user_email),
    }))
    return { interactions }
  }

  @Delete('ai-interactions/:id/review')
  async deleteReviewedAiInteraction(
    @Headers('cookie') cookieHeader: string | undefined,
    @Param('id') interactionId: string,
  ) {
    await this.requireAdmin(cookieHeader)
    const deleted = await this.database.db.prepare('DELETE FROM ai_interactions WHERE id = ?').run(interactionId)
    if (deleted.changes !== 1) throw new NotFoundException('التفاعل غير موجود.')
    return { success: true }
  }

  @Get('exams')
  async listExams(@Headers('cookie') cookieHeader?: string) {
    await this.requireAdmin(cookieHeader)
    const exams = (await this.database.db.prepare(`
      SELECT e.id, e.title, e.subject, e.description, e.time_limit_seconds,
        e.status, e.created_at, e.updated_at, COUNT(q.id) AS question_count
      FROM exams e
      LEFT JOIN questions q ON q.exam_id = e.id
      GROUP BY e.id
      ORDER BY e.created_at DESC
    `).all()).map((row) => ({
      id: String(row.id),
      title: String(row.title),
      subject: String(row.subject),
      description: String(row.description),
      timeLimitSeconds: Number(row.time_limit_seconds),
      status: String(row.status),
      questionCount: Number(row.question_count),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    }))
    return { exams }
  }

  @Post('exams')
  async createExam(
    @Headers('cookie') cookieHeader: string | undefined,
    @Body(new ValidationPipe({
      expectedType: CreateExamDto,
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    })) body: CreateExamDto,
  ) {
    const actor = await this.requireAdmin(cookieHeader)
    const id = randomUUID()
    const createdAt = new Date().toISOString()
    await this.database.db.prepare(`
      INSERT INTO exams (id, title, subject, description, time_limit_seconds, status, created_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'DRAFT', ?, ?, ?)
    `).run(
      id,
      body.title.trim(),
      body.subject.trim(),
      body.description?.trim() ?? '',
      body.timeLimitSeconds ?? 1800,
      actor.id,
      createdAt,
      createdAt,
    )
    await this.recordAudit(actor.id, null, 'EXAM_CREATED', body.title.trim(), createdAt)
    return { exam: { id, title: body.title.trim(), subject: body.subject.trim(), status: 'DRAFT', questionCount: 0 } }
  }

  @Patch('exams/:id/status')
  async updateExamStatus(
    @Headers('cookie') cookieHeader: string | undefined,
    @Param('id') examId: string,
    @Body(new ValidationPipe({
      expectedType: UpdateExamStatusDto,
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    })) body: UpdateExamStatusDto,
  ) {
    const actor = await this.requireAdmin(cookieHeader)
    if (body.status === 'PUBLISHED') {
      const questionCount = await this.database.db.prepare(
        'SELECT COUNT(*) AS count FROM questions WHERE exam_id = ?',
      ).get(examId) as { count: number }
      if (Number(questionCount.count) === 0) {
        throw new ConflictException('أضف سؤالًا واحدًا على الأقل قبل نشر الامتحان.')
      }
    }
    const updatedAt = new Date().toISOString()
    const updated = await this.database.db.prepare(`
      UPDATE exams SET status = ?, updated_at = ? WHERE id = ?
    `).run(body.status, updatedAt, examId)
    if (updated.changes === 0) throw new NotFoundException('الامتحان غير موجود.')
    await this.recordAudit(actor.id, null, 'EXAM_STATUS_UPDATED', body.status, updatedAt)
    return { success: true, status: body.status }
  }

  @Delete('exams/:id')
  async deleteExam(
    @Headers('cookie') cookieHeader: string | undefined,
    @Param('id') examId: string,
  ) {
    const actor = await this.requireAdmin(cookieHeader)
    const exam = await this.database.db.prepare('SELECT title FROM exams WHERE id = ?').get(examId) as { title: string } | undefined
    if (!exam) throw new NotFoundException('الامتحان غير موجود.')
    const linkedQuestions = await this.database.db.prepare('SELECT COUNT(*) AS count FROM questions WHERE exam_id = ?')
      .get(examId) as { count: number }
    if (Number(linkedQuestions.count) > 0) {
      throw new ConflictException('انقل الأسئلة المرتبطة أو احذفها قبل حذف الامتحان.')
    }
    await this.database.db.prepare('DELETE FROM exams WHERE id = ?').run(examId)
    await this.recordAudit(actor.id, null, 'EXAM_DELETED', exam.title, new Date().toISOString())
    return { success: true }
  }

  @Get('materials')
  async listMaterials(@Headers('cookie') cookieHeader?: string) {
    await this.requireAdmin(cookieHeader)
    return { materials: await this.loadMaterials() }
  }

  @Post('materials')
  async createMaterial(
    @Headers('cookie') cookieHeader: string | undefined,
    @Body(new ValidationPipe({
      expectedType: CreateMaterialDto,
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    })) body: CreateMaterialDto,
  ) {
    const actor = await this.requireAdmin(cookieHeader)
    const id = randomUUID()
    const createdAt = new Date().toISOString()
    await this.database.db.prepare(`
      INSERT INTO learning_materials
        (id, title, subject, content_type, description, external_url, created_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      body.title.trim(),
      body.subject.trim(),
      body.contentType,
      body.description?.trim() ?? '',
      body.externalUrl?.trim() ?? '',
      actor.id,
      createdAt,
      createdAt,
    )
    await this.recordAudit(actor.id, null, 'MATERIAL_CREATED', body.title.trim(), createdAt)
    return { material: await this.loadMaterial(id) }
  }

  @Post('materials/:id/file')
  @UseInterceptors(FileInterceptor('file', {
    storage: diskStorage({
      destination: (_request, _file, callback) => {
        const directory = materialsDirectory()
        try {
          mkdirSync(directory, { recursive: true })
          callback(null, directory)
        } catch (error) {
          callback(error instanceof Error ? error : new Error('تعذّر إنشاء مجلد المواد.'), directory)
        }
      },
      filename: (_request, file, callback) => {
        const extension = uploadExtensions.get(file.mimetype)
        callback(null, `${randomUUID()}${extension ?? '.bin'}`)
      },
    }),
    limits: { fileSize: process.env.VERCEL ? 4 * 1024 * 1024 : 50 * 1024 * 1024, files: 1 },
    fileFilter: (_request, file, callback) => {
      callback(uploadExtensions.has(file.mimetype) ? null : new BadRequestException('نوع الملف غير مسموح.'), uploadExtensions.has(file.mimetype))
    },
  }))
  async uploadMaterialFile(
    @Headers('cookie') cookieHeader: string | undefined,
    @Param('id') materialId: string,
    @UploadedFile() file: { filename: string; mimetype: string; size: number; path: string } | undefined,
  ) {
    try {
      const actor = await this.requireAdmin(cookieHeader)
      if (!file) throw new BadRequestException('اختر ملف PDF أو صورة أو فيديو مدعومًا.')
      const material = await this.database.db.prepare(`
        SELECT title, content_type, file_name FROM learning_materials WHERE id = ?
      `).get(materialId) as { title: string; content_type: string; file_name: string | null } | undefined
      if (!material) throw new NotFoundException('المادة غير موجودة.')
      if (material.file_name) throw new ConflictException('يوجد ملف مرفق بالفعل؛ احذف المادة وأعد إنشاءها لاستبداله.')
      const compatible = material.content_type === 'book'
        ? file.mimetype === 'application/pdf'
        : material.content_type === 'image'
          ? file.mimetype.startsWith('image/')
          : material.content_type === 'video'
            ? file.mimetype.startsWith('video/')
            : true
      if (!compatible) throw new BadRequestException('نوع الملف لا يطابق تصنيف المادة.')
      const updatedAt = new Date().toISOString()
      await       await this.database.db.prepare(`
        UPDATE learning_materials SET file_name = ?, file_mime = ?, file_size = ?, file_data = ?, updated_at = ?
        WHERE id = ?
      `).run(file.filename, file.mimetype, file.size, readFileSync(file.path), updatedAt, materialId)
      unlinkSync(file.path)
      await this.recordAudit(actor.id, null, 'MATERIAL_FILE_UPLOADED', `${material.title}: ${basename(file.filename)}`, updatedAt)
      return { material: await this.loadMaterial(materialId) }
    } catch (error) {
      if (file && existsSync(file.path)) unlinkSync(file.path)
      throw error
    }
  }

  @Patch('materials/:id/publish')
  async publishMaterial(
    @Headers('cookie') cookieHeader: string | undefined,
    @Param('id') materialId: string,
    @Body('published') published: boolean,
  ) {
    const actor = await this.requireAdmin(cookieHeader)
    if (typeof published !== 'boolean') throw new ConflictException('قيمة النشر غير صالحة.')
    const updatedAt = new Date().toISOString()
    const updated = await this.database.db.prepare(`
      UPDATE learning_materials SET is_published = ?, updated_at = ? WHERE id = ?
    `).run(published ? 1 : 0, updatedAt, materialId)
    if (updated.changes === 0) throw new NotFoundException('المادة غير موجودة.')
    await this.recordAudit(actor.id, null, published ? 'MATERIAL_PUBLISHED' : 'MATERIAL_UNPUBLISHED', '', updatedAt)
    return { success: true, published }
  }

  @Delete('materials/:id')
  async deleteMaterial(
    @Headers('cookie') cookieHeader: string | undefined,
    @Param('id') materialId: string,
  ) {
    const actor = await this.requireAdmin(cookieHeader)
    const material = await this.database.db.prepare(`
      SELECT title, file_name FROM learning_materials WHERE id = ?
    `).get(materialId) as { title: string; file_name: string | null } | undefined
    if (!material) throw new NotFoundException('المادة غير موجودة.')
    await this.database.db.prepare('DELETE FROM learning_materials WHERE id = ?').run(materialId)
    if (material.file_name) {
      const filePath = resolve(this.database.materialsDirectory, material.file_name)
      if (dirname(filePath) === this.database.materialsDirectory && existsSync(filePath)) unlinkSync(filePath)
    }
    await this.recordAudit(actor.id, null, 'MATERIAL_DELETED', material.title, new Date().toISOString())
    return { success: true }
  }

  @Patch('founders')
  async addFounder(
    @Headers('cookie') cookieHeader: string | undefined,
    @Body(new ValidationPipe({
      expectedType: AddFounderDto,
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    })) body: AddFounderDto,
  ) {
    const actor = await this.requirePrimaryFounder(cookieHeader)
    const email = body.email.trim().toLowerCase()
    const target = await this.database.db.prepare(`
      SELECT id, role, account_status FROM users WHERE email = ?
    `).get(email) as { id: string; role: 'PLAYER' | 'FOUNDER'; account_status: string } | undefined
    if (!target || target.account_status !== 'ACTIVE') {
      throw new NotFoundException('لا يوجد حساب نشط بهذا البريد. يجب أن ينشئ صاحبه حسابًا أولًا.')
    }
    if (target.role === 'FOUNDER') throw new ConflictException('هذا الحساب مؤسس بالفعل.')
    if (target.id === actor.id) throw new ConflictException('لا يمكن تغيير رتبة حسابك بهذه العملية.')

    const createdAt = new Date().toISOString()
    await this.database.db.transaction(async () => {
      const promoted = await this.database.db.prepare("UPDATE users SET role = 'FOUNDER', is_admin = FALSE WHERE id = ? AND account_status = 'ACTIVE' AND role = 'PLAYER'")
        .run(target.id)
      if (promoted.changes !== 1) throw new ConflictException('تغيرت حالة الحساب. حدّث القائمة وحاول مجددًا.')
      await this.database.db.prepare(`
        INSERT INTO admin_audit (id, actor_id, target_id, action, reason, created_at)
        VALUES (?, ?, ?, 'FOUNDER_GRANTED', ?, ?)
      `).run(randomUUID(), actor.id, target.id, `Founder role granted to ${email}`, createdAt)
    })
    return { success: true, userId: target.id, email }
  }

  @Delete('users/:id')
  async removeAccount(
    @Headers('cookie') cookieHeader: string | undefined,
    @Param('id') targetId: string,
    @Body(new ValidationPipe({
      expectedType: RemoveAccountDto,
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    })) body: RemoveAccountDto,
  ) {
    const actor = await this.requireAdmin(cookieHeader)
    const primaryFounder = await this.database.db.prepare(
      "SELECT value FROM system_settings WHERE key = 'founder_user_id'",
    ).get() as { value: string } | undefined
    if (primaryFounder?.value === targetId) {
      throw new ForbiddenException('لا يمكن حذف حساب المؤسس الأساسي.')
    }
    if (actor.id === targetId) throw new ConflictException('لا يمكن حذف حسابك الحالي.')

    const target = await this.database.db.prepare(`
      SELECT id, account_status FROM users WHERE id = ?
    `).get(targetId) as { id: string; account_status: string } | undefined
    if (!target || target.account_status !== 'ACTIVE') {
      throw new NotFoundException('الحساب غير موجود أو سبق تعطيله.')
    }

    const deletedAt = new Date().toISOString()
    await this.database.db.transaction(async () => {
      const removed = await this.database.db.prepare(`
        UPDATE users SET account_status = 'DELETED', deleted_at = ?, deletion_reason = ?
        WHERE id = ? AND account_status = 'ACTIVE'
      `).run(deletedAt, body.reason.trim(), targetId)
      if (removed.changes !== 1) throw new NotFoundException('الحساب غير موجود أو سبق تعطيله.')
      await this.database.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(targetId)
      await this.database.db.prepare('DELETE FROM password_reset_tokens WHERE user_id = ?').run(targetId)
      await this.database.db.prepare(`
        INSERT INTO admin_audit (id, actor_id, target_id, action, reason, created_at)
        VALUES (?, ?, ?, 'ACCOUNT_REMOVED', ?, ?)
      `).run(randomUUID(), actor.id, targetId, body.reason.trim(), deletedAt)
    })
    return { success: true }
  }

  @Delete('users/:id/permanent')
  async permanentlyDeleteAccount(
    @Headers('cookie') cookieHeader: string | undefined,
    @Param('id') targetId: string,
    @Body(new ValidationPipe({
      expectedType: RemoveAccountDto,
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    })) body: RemoveAccountDto,
  ) {
    const actor = await this.requireAdmin(cookieHeader)
    const primaryFounder = await this.database.db.prepare(
      "SELECT value FROM system_settings WHERE key = 'founder_user_id'",
    ).get() as { value: string } | undefined
    if (primaryFounder?.value === targetId) {
      throw new ForbiddenException('لا يمكن حذف حساب المؤسس الأساسي.')
    }
    if (actor.id === targetId) throw new ConflictException('لا يمكن حذف حسابك الحالي.')

    const target = await this.database.db.prepare(`
      SELECT id, avatar_file_name FROM users WHERE id = ?
    `).get(targetId) as { id: string; avatar_file_name: string | null } | undefined
    if (!target) throw new NotFoundException('الحساب غير موجود.')

    const deletedAt = new Date().toISOString()
    const auditReason = body.reason.trim()
    await this.database.db.transaction(async () => {
      await this.database.db.prepare('DELETE FROM admin_audit WHERE actor_id = ?').run(targetId)
      await this.database.db.prepare('UPDATE admin_audit SET target_id = NULL WHERE target_id = ?')
        .run(targetId)
      await this.database.db.prepare(`
        INSERT INTO admin_audit (id, actor_id, target_id, action, reason, created_at)
        VALUES (?, ?, ?, 'ACCOUNT_PERMANENTLY_DELETED', ?, ?)
      `).run(randomUUID(), actor.id, null, auditReason, deletedAt)
      const erased = await eraseAccountData(this.database.db, targetId, actor.id)
      if (erased.changes !== 1) throw new ConflictException('تغيرت حالة الحساب. حدّث القائمة وحاول مجددًا.')
    })
    this.removeAvatarFile(target.avatar_file_name)
    return { success: true, deleted: true }
  }

  @Delete('chat/messages/:id')
  async removeChatMessage(
    @Headers('cookie') cookieHeader: string | undefined,
    @Param('id') messageId: string,
    @Body(new ValidationPipe({
      expectedType: RemoveAccountDto,
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    })) body: RemoveAccountDto,
  ) {
    const actor = await this.requireAdmin(cookieHeader)
    const removedAt = new Date().toISOString()
    await this.database.db.transaction(async () => {
      const result = await this.database.db.prepare(`
        UPDATE chat_messages
        SET content = '', attachment_data = NULL, attachment_type = NULL,
          attachment_name = NULL, attachment_kind = NULL, deleted_at = ?, deleted_by = ?, deletion_reason = ?
        WHERE id = ? AND deleted_at IS NULL
      `).run(removedAt, actor.id, body.reason.trim(), messageId)
      if (result.changes === 0) throw new NotFoundException('الرسالة غير موجودة أو سبق حذفها.')
      await this.database.db.prepare(`
        INSERT INTO admin_audit (id, actor_id, target_id, action, reason, created_at)
        SELECT ?, ?, sender_id, 'CHAT_MESSAGE_REMOVED', ?, ? FROM chat_messages WHERE id = ?
      `).run(randomUUID(), actor.id, body.reason.trim(), removedAt, messageId)
    })
    return { success: true }
  }

  @Get('audit')
  async listAudit(@Headers('cookie') cookieHeader?: string) {
    await this.requireAdmin(cookieHeader)
    const entries = (await this.database.db.prepare(`
      SELECT a.id, a.action, a.reason, a.created_at,
        actor.display_name AS actor_name, target.display_name AS target_name
      FROM admin_audit a
      JOIN users actor ON actor.id = a.actor_id
      LEFT JOIN users target ON target.id = a.target_id
      ORDER BY a.created_at DESC LIMIT 100
    `).all()).map((row) => ({
      id: String(row.id),
      action: String(row.action),
      reason: String(row.reason),
      createdAt: String(row.created_at),
      actorName: String(row.actor_name),
      targetName: row.target_name === null ? null : String(row.target_name),
    }))
    return { entries }
  }

  @Delete('audit/:id')
  async deleteReviewedAuditEntry(
    @Headers('cookie') cookieHeader: string | undefined,
    @Param('id') entryId: string,
  ) {
    await this.requireAdmin(cookieHeader)
    const deleted = await this.database.db.prepare('DELETE FROM admin_audit WHERE id = ?').run(entryId)
    if (deleted.changes !== 1) throw new NotFoundException('السجل غير موجود.')
    return { success: true }
  }

  private async loadMaterials() {
    return (await this.database.db.prepare(`
      SELECT id, title, subject, content_type, description, external_url,
        file_name, file_mime, file_size, is_published, created_at, updated_at
      FROM learning_materials
      ORDER BY updated_at DESC
      LIMIT 500
    `).all()).map((row) => ({
      id: String(row.id),
      title: String(row.title),
      subject: String(row.subject),
      contentType: String(row.content_type),
      description: String(row.description),
      externalUrl: String(row.external_url),
      fileUrl: row.file_name === null ? null : `/api/materials/${encodeURIComponent(String(row.id))}/file`,
      fileMime: row.file_mime === null ? null : String(row.file_mime),
      fileSize: row.file_size === null ? null : Number(row.file_size),
      published: Number(row.is_published) === 1,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    }))
  }

  private async loadMaterial(id: string) {
    return (await this.loadMaterials()).find((material) => material.id === id) ?? null
  }

  private async recordAudit(actorId: string, targetId: string | null, action: string, reason: string, createdAt: string) {
    await this.database.db.prepare(`
      INSERT INTO admin_audit (id, actor_id, target_id, action, reason, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(randomUUID(), actorId, targetId, action, reason, createdAt)
  }

  private removeAvatarFile(fileName: string | null) {
    if (!fileName || basename(fileName) !== fileName) return
    const filePath = resolve(this.database.avatarsDirectory, fileName)
    if (dirname(filePath) === this.database.avatarsDirectory && existsSync(filePath)) {
      unlinkSync(filePath)
    }
  }

  private async requireAdmin(cookieHeader: string | undefined) {
    const user = await this.authService.getUserForSession(getSessionToken(cookieHeader))
    if (!user) throw new UnauthorizedException('سجّل الدخول أولًا.')
    if (user.role !== 'FOUNDER' && user.role !== 'ADMIN') {
      throw new ForbiddenException('هذه العملية متاحة للإدارة فقط.')
    }
    return user
  }

  private async requirePrimaryFounder(cookieHeader: string | undefined) {
    const user = await this.requireAdmin(cookieHeader)
    const primaryFounder = await this.database.db.prepare(
      "SELECT value FROM system_settings WHERE key = 'founder_user_id'",
    ).get() as { value: string } | undefined
    if (user.role !== 'FOUNDER' || primaryFounder?.value !== user.id) {
      throw new ForbiddenException('إضافة مؤسسين جدد متاحة للمؤسس الأساسي فقط.')
    }
    return user
  }

  private async requireFounder(cookieHeader: string | undefined) {
    const user = await this.requireAdmin(cookieHeader)
    if (user.role !== 'FOUNDER') {
      throw new ForbiddenException('محرر التصميم متاح للمؤسسين فقط.')
    }
    return user
  }
}
