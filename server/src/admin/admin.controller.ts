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
import { canAssignRole, canManageRole, isUserRole, roleHasPermission } from '../auth/roles.js'
import type { RolePermission, UserRole } from '../auth/roles.js'
import { getSessionToken } from '../auth/session-cookie.js'
import { eraseAccountData } from '../database/account-deletion.js'
import { DatabaseService } from '../database/database.service.js'
import {
  AddFounderDto,
  AddUserNoteDto,
  CreateExamDto,
  CreateMaterialDto,
  ModerationReasonDto,
  RemoveAccountDto,
  SuspendUserDto,
  UpdateAdminUserDto,
  UpdateAdminUserRoleDto,
  UpdateChatReportDto,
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
type AdminModerationAction = {
  id: string
  action: 'WARNING' | 'SUSPENSION' | 'SUSPENSION_LIFTED'
  reason: string
  expiresAt: string | null
  createdAt: string
  actorName: string
}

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
    const actor = await this.requireAnyPermission(cookieHeader, ['view_accounts', 'manage_accounts', 'manage_moderators'])
    const now = new Date().toISOString()
    const activeSince = new Date(Date.now() - ONLINE_WINDOW_MS).toISOString()
    const primaryFounder = await this.database.db.prepare(
      "SELECT value FROM system_settings WHERE key = 'founder_user_id'",
    ).get() as { value: string } | undefined
    const users = await this.database.db.prepare(`
      SELECT id, email, display_name, role, is_admin, staff_role, points, target_points, wins, losses,
        account_status, suspended_until, created_at, deleted_at, deletion_reason,
        (SELECT COUNT(*) FROM user_moderation_actions a
          WHERE a.target_id = users.id AND a.action = 'WARNING') AS warning_count,
        EXISTS (
          SELECT 1 FROM sessions s
          WHERE s.user_id = users.id AND s.expires_at > ? AND s.last_seen_at >= ?
        ) AS is_online
      FROM users
      ORDER BY CASE WHEN staff_role = 'FOUNDER' THEN 0 WHEN staff_role != 'PLAYER' THEN 1 ELSE 2 END, created_at DESC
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
    const moderationRows = await this.database.db.prepare(`
      SELECT a.id, a.target_id, a.action, a.reason, a.expires_at, a.created_at,
        actor.display_name AS actor_name
      FROM user_moderation_actions a
      JOIN users actor ON actor.id = a.actor_id
      ORDER BY a.created_at DESC
      LIMIT 2000
    `).all()
    const actionsByUser = new Map<string, AdminModerationAction[]>()
    for (const row of moderationRows) {
      const userId = String(row.target_id)
      const current = actionsByUser.get(userId) ?? []
      current.push({
        id: String(row.id),
        action: row.action as AdminModerationAction['action'],
        reason: String(row.reason),
        expiresAt: row.expires_at === null ? null : String(row.expires_at),
        createdAt: String(row.created_at),
        actorName: String(row.actor_name),
      })
      actionsByUser.set(userId, current)
    }
    const visibleUsers = actor.role === 'HEAD_OF_MODERATION'
      ? users.filter((row) => ['MODERATOR', 'SENIOR_MODERATOR', 'SUPERVISOR'].includes(this.roleFromRow(row)))
      : actor.role === 'SENIOR_MODERATOR'
        ? users.filter((row) => this.roleFromRow(row) === 'MODERATOR')
        : actor.role === 'SUPERVISOR'
          ? users.filter((row) => this.roleFromRow(row) === 'PLAYER')
          : users
    return { users: visibleUsers.map((row) => ({
      id: String(row.id),
      email: String(row.email),
      displayName: String(row.display_name),
      role: this.roleFromRow(row),
      points: Number(row.points),
      targetPoints: Number(row.target_points),
      wins: Number(row.wins),
      losses: Number(row.losses),
      notes: roleHasPermission(actor.role, 'manage_accounts')
        ? notesByUser.get(String(row.id)) ?? []
        : [],
      moderationActions: actionsByUser.get(String(row.id)) ?? [],
      status: String(row.account_status),
      suspendedUntil: row.suspended_until === null ? null : String(row.suspended_until),
      warningCount: Number(row.warning_count),
      isOnline: Number(row.is_online) === 1,
      createdAt: String(row.created_at),
      deletedAt: row.deleted_at === null ? null : String(row.deleted_at),
      deletionReason: row.deletion_reason === null ? null : String(row.deletion_reason),
      isPrimaryFounder: String(row.id) === primaryFounder?.value,
    })), primaryFounderId: primaryFounder?.value ?? null }
  }

  @Get('reports')
  async listReports(@Headers('cookie') cookieHeader?: string) {
    await this.requirePermission(cookieHeader, 'view_reports')
    const reports = await this.database.db.prepare(`
      SELECT r.id, r.message_id, r.reason, r.status, r.created_at,
        reporter.display_name AS reporter_name, sender.display_name AS sender_name,
        m.content AS message_content, m.attachment_kind, m.attachment_name
      FROM chat_reports r
      JOIN users reporter ON reporter.id = r.reporter_id
      JOIN chat_messages m ON m.id = r.message_id
      JOIN users sender ON sender.id = m.sender_id
      ORDER BY CASE WHEN r.status = 'OPEN' THEN 0 ELSE 1 END, r.created_at DESC
      LIMIT 200
    `).all()
    return { reports: reports.map((row) => ({
      id: String(row.id),
      messageId: String(row.message_id),
      reason: String(row.reason),
      status: String(row.status),
      createdAt: String(row.created_at),
      reporterName: String(row.reporter_name),
      senderName: String(row.sender_name),
      messageContent: String(row.message_content),
      attachment: row.attachment_kind === 'image' || row.attachment_kind === 'audio'
        ? {
          url: `/api/chat/messages/${encodeURIComponent(String(row.message_id))}/media`,
          name: typeof row.attachment_name === 'string' ? String(row.attachment_name) : 'attachment',
          kind: row.attachment_kind,
        }
        : null,
    })) }
  }

  @Patch('reports/:id')
  async updateReport(
    @Headers('cookie') cookieHeader: string | undefined,
    @Param('id') reportId: string,
    @Body(new ValidationPipe({
      expectedType: UpdateChatReportDto,
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    })) body: UpdateChatReportDto,
  ) {
    const actor = await this.requirePermission(cookieHeader, 'manage_reports')
    const report = await this.database.db.prepare(
      'SELECT id FROM chat_reports WHERE id = ? AND status = ?',
    ).get(reportId, 'OPEN')
    if (!report) throw new NotFoundException('البلاغ غير موجود أو سبق التعامل معه.')
    const reviewedAt = new Date().toISOString()
    await this.database.db.transaction(async () => {
      const updated = await this.database.db.prepare(`
        UPDATE chat_reports SET status = ?, reviewed_by = ?, reviewed_at = ?
        WHERE id = ? AND status = 'OPEN'
      `).run(body.status, actor.id, reviewedAt, reportId)
      if (updated.changes !== 1) throw new ConflictException('تم تحديث البلاغ من مسؤول آخر.')
      await this.recordAudit(actor.id, null, 'CHAT_REPORT_REVIEWED', `${body.status}: ${reportId}`, reviewedAt)
    })
    return { success: true, status: body.status }
  }

  @Post('users/:id/warnings')
  async warnAccount(
    @Headers('cookie') cookieHeader: string | undefined,
    @Param('id') targetId: string,
    @Body(new ValidationPipe({
      expectedType: ModerationReasonDto,
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    })) body: ModerationReasonDto,
  ) {
    const actor = await this.requirePermission(cookieHeader, 'warn_accounts')
    if (actor.id === targetId) throw new ForbiddenException('لا يمكنك إنذار حسابك.')
    const createdAt = new Date().toISOString()
    await this.database.db.transaction(async () => {
      await this.assertModerationTargetAllowed(actor.role, targetId, 'warning')
      const target = await this.database.db.prepare(
        "SELECT id FROM users WHERE id = ? AND account_status = 'ACTIVE'",
      ).get(targetId)
      if (!target) throw new NotFoundException('الحساب النشط غير موجود.')
      await this.database.db.prepare(`
        INSERT INTO user_moderation_actions (id, actor_id, target_id, action, reason, expires_at, created_at)
        VALUES (?, ?, ?, 'WARNING', ?, NULL, ?)
      `).run(randomUUID(), actor.id, targetId, body.reason.trim(), createdAt)
      await this.recordAudit(actor.id, targetId, 'ACCOUNT_WARNED', body.reason.trim(), createdAt)
    })
    return { success: true }
  }

  @Post('users/:id/suspension')
  async suspendAccount(
    @Headers('cookie') cookieHeader: string | undefined,
    @Param('id') targetId: string,
    @Body(new ValidationPipe({
      expectedType: SuspendUserDto,
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    })) body: SuspendUserDto,
  ) {
    const actor = await this.requirePermission(cookieHeader, 'suspend_accounts')
    if (actor.id === targetId) throw new ForbiddenException('لا يمكنك إيقاف حسابك.')
    const createdAt = new Date().toISOString()
    const expiresAt = new Date(Date.now() + body.durationHours * 60 * 60 * 1000).toISOString()
    await this.database.db.transaction(async () => {
      await this.assertModerationTargetAllowed(actor.role, targetId, 'suspension')
      const target = await this.database.db.prepare(`
        SELECT id, suspended_until FROM users WHERE id = ? AND account_status = 'ACTIVE'
      `).get(targetId) as { id: string; suspended_until: string | null } | undefined
      if (!target) throw new NotFoundException('الحساب النشط غير موجود.')
      if (target.suspended_until && target.suspended_until > createdAt) {
        throw new ConflictException('الحساب موقوف بالفعل.')
      }
      const updated = await this.database.db.prepare(`
        UPDATE users SET suspended_until = ?
        WHERE id = ? AND account_status = 'ACTIVE'
          AND (suspended_until IS NULL OR suspended_until <= ?)
      `).run(expiresAt, targetId, createdAt)
      if (updated.changes !== 1) throw new ConflictException('تغيرت حالة الحساب. حدّث القائمة وحاول مجددًا.')
      await this.database.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(targetId)
      await this.database.db.prepare(`
        INSERT INTO user_moderation_actions (id, actor_id, target_id, action, reason, expires_at, created_at)
        VALUES (?, ?, ?, 'SUSPENSION', ?, ?, ?)
      `).run(randomUUID(), actor.id, targetId, body.reason.trim(), expiresAt, createdAt)
      await this.recordAudit(actor.id, targetId, 'ACCOUNT_SUSPENDED', `${body.reason.trim()} (until ${expiresAt})`, createdAt)
    })
    return { success: true, suspendedUntil: expiresAt }
  }

  @Delete('users/:id/suspension')
  async liftAccountSuspension(
    @Headers('cookie') cookieHeader: string | undefined,
    @Param('id') targetId: string,
  ) {
    const actor = await this.requirePermission(cookieHeader, 'suspend_accounts')
    if (actor.id === targetId) throw new ForbiddenException('لا يمكنك تغيير حالة حسابك.')
    const createdAt = new Date().toISOString()
    await this.database.db.transaction(async () => {
      await this.assertModerationTargetAllowed(actor.role, targetId, 'suspension')
      const target = await this.database.db.prepare(`
        SELECT id, suspended_until FROM users WHERE id = ? AND account_status = 'ACTIVE'
      `).get(targetId) as { id: string; suspended_until: string | null } | undefined
      if (!target || !target.suspended_until || target.suspended_until <= createdAt) {
        throw new NotFoundException('لا يوجد إيقاف نشط لهذا الحساب.')
      }
      const updated = await this.database.db.prepare(`
        UPDATE users SET suspended_until = NULL WHERE id = ? AND suspended_until = ?
      `).run(targetId, target.suspended_until)
      if (updated.changes !== 1) throw new ConflictException('تغيرت حالة الحساب. حدّث القائمة وحاول مجددًا.')
      await this.database.db.prepare(`
        INSERT INTO user_moderation_actions (id, actor_id, target_id, action, reason, expires_at, created_at)
        VALUES (?, ?, ?, 'SUSPENSION_LIFTED', 'Suspension lifted by staff.', NULL, ?)
      `).run(randomUUID(), actor.id, targetId, createdAt)
      await this.recordAudit(actor.id, targetId, 'ACCOUNT_SUSPENSION_LIFTED', 'Suspension lifted by staff.', createdAt)
    })
    return { success: true }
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
    const actor = await this.requirePermission(cookieHeader, 'manage_points')
    await this.assertTargetRoleIsManageable(actor.role, targetId)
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
    const actor = await this.requirePermission(cookieHeader, 'manage_moderators')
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
      SELECT id, role, is_admin, staff_role, account_status FROM users WHERE id = ?
    `).get(targetId) as {
      id: string
      role: 'PLAYER' | 'FOUNDER'
      is_admin: boolean | number
      staff_role: string
      account_status: string
    } | undefined
    if (!target || target.account_status !== 'ACTIVE') {
      throw new NotFoundException('الحساب النشط غير موجود.')
    }
    const currentRole = this.roleFromRow(target)
    if (currentRole === body.role) return { success: true, role: currentRole }
    if (!canAssignRole(actor.role, body.role) || !canManageRole(actor.role, currentRole)) {
      throw new ForbiddenException('لا يمكنك تعيين هذه الرتبة أو إدارة حساب يحمل رتبة مساوية أو أعلى منك.')
    }

    const rawRole = 'PLAYER'
    const isAdmin = body.role === 'PLAYER' ? 0 : 1
    const createdAt = new Date().toISOString()
    await this.database.db.transaction(async () => {
      const updated = await this.database.db.prepare(`
        UPDATE users SET role = ?, is_admin = CASE WHEN ? = 1 THEN TRUE ELSE FALSE END, staff_role = ?
        WHERE id = ? AND account_status = 'ACTIVE'
          AND id != COALESCE((SELECT value FROM system_settings WHERE key = 'founder_user_id'), '')
      `).run(rawRole, isAdmin, body.role, targetId)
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
    const actor = await this.requirePermission(cookieHeader, 'restore_accounts')
    await this.assertTargetRoleIsManageable(actor.role, targetId)
    const target = await this.database.db.prepare(`
      SELECT id, account_status FROM users WHERE id = ?
    `).get(targetId) as { id: string; account_status: string } | undefined
    if (!target || target.account_status !== 'DELETED') {
      throw new NotFoundException('الحساب المعطّل غير موجود.')
    }
    const restoredAt = new Date().toISOString()
    await this.database.db.transaction(async () => {
      const restored = await this.database.db.prepare(`
        UPDATE users SET account_status = 'ACTIVE', deleted_at = NULL, deletion_reason = NULL, suspended_until = NULL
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
    const actor = await this.requirePermission(cookieHeader, 'manage_accounts')
    await this.assertTargetRoleIsManageable(actor.role, targetId)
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
    await this.requirePermission(cookieHeader, 'view_chat')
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
    const actor = await this.requirePermission(cookieHeader, 'delete_chat')
    await this.assertChatTargetIsManageable(actor.role, messageId)
    const deleted = await this.database.db.prepare('DELETE FROM chat_messages WHERE id = ?').run(messageId)
    if (deleted.changes !== 1) throw new NotFoundException('الرسالة غير موجودة.')
    return { success: true }
  }

  @Get('ai-interactions')
  async listAiInteractions(@Headers('cookie') cookieHeader?: string) {
    await this.requirePermission(cookieHeader, 'view_ai')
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
    await this.requirePermission(cookieHeader, 'manage_ai')
    const deleted = await this.database.db.prepare('DELETE FROM ai_interactions WHERE id = ?').run(interactionId)
    if (deleted.changes !== 1) throw new NotFoundException('التفاعل غير موجود.')
    return { success: true }
  }

  @Get('exams')
  async listExams(@Headers('cookie') cookieHeader?: string) {
    await this.requirePermission(cookieHeader, 'manage_competitions')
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
    const actor = await this.requirePermission(cookieHeader, 'manage_competitions')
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
    const actor = await this.requirePermission(cookieHeader, 'manage_competitions')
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
    const actor = await this.requirePermission(cookieHeader, 'manage_competitions')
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
    await this.requirePermission(cookieHeader, 'manage_materials')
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
    const actor = await this.requirePermission(cookieHeader, 'manage_materials')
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
      const actor = await this.requirePermission(cookieHeader, 'manage_materials')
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
    const actor = await this.requirePermission(cookieHeader, 'manage_materials')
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
    const actor = await this.requirePermission(cookieHeader, 'manage_materials')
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
      SELECT id, staff_role, role, account_status FROM users WHERE email = ?
    `).get(email) as { id: string; staff_role: string; role: string; account_status: string } | undefined
    if (!target || target.account_status !== 'ACTIVE') {
      throw new NotFoundException('لا يوجد حساب نشط بهذا البريد. يجب أن ينشئ صاحبه حسابًا أولًا.')
    }
    if (target.id === actor.id) throw new ConflictException('لا يمكن تغيير رتبة حسابك بهذه العملية.')
    if (this.roleFromRow(target) === 'FOUNDER') throw new ConflictException('رتبة المؤسس حصرية لهذا الحساب.')
    if (this.roleFromRow(target) === 'FOUNDER_ASSISTANT') throw new ConflictException('هذا الحساب مساعد للمؤسس بالفعل.')
    const createdAt = new Date().toISOString()
    await this.database.db.transaction(async () => {
      const updated = await this.database.db.prepare(`
        UPDATE users SET role = 'PLAYER', is_admin = TRUE, staff_role = 'FOUNDER_ASSISTANT'
        WHERE id = ? AND account_status = 'ACTIVE'
          AND id != COALESCE((SELECT value FROM system_settings WHERE key = 'founder_user_id'), '')
      `).run(target.id)
      if (updated.changes !== 1) throw new ConflictException('تغيرت حالة الحساب. حدّث القائمة وحاول مجددًا.')
      await this.database.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(target.id)
      await this.recordAudit(actor.id, target.id, 'FOUNDER_ASSISTANT_GRANTED', 'Founder assistant appointed by the primary founder.', createdAt)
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
    const actor = await this.requirePermission(cookieHeader, 'remove_accounts')
    const primaryFounder = await this.database.db.prepare(
      "SELECT value FROM system_settings WHERE key = 'founder_user_id'",
    ).get() as { value: string } | undefined
    if (primaryFounder?.value === targetId) {
      throw new ForbiddenException('لا يمكن حذف حساب المؤسس الأساسي.')
    }
    if (actor.id === targetId) throw new ConflictException('لا يمكن حذف حسابك الحالي.')

    const target = await this.database.db.prepare(`
      SELECT id, role, is_admin, staff_role, account_status FROM users WHERE id = ?
    `).get(targetId) as { id: string; role: 'PLAYER' | 'FOUNDER'; is_admin: boolean | number; staff_role: string; account_status: string } | undefined
    if (!target || target.account_status !== 'ACTIVE') {
      throw new NotFoundException('الحساب غير موجود أو سبق تعطيله.')
    }
    if (!canManageRole(actor.role, this.roleFromRow(target))) {
      throw new ForbiddenException('لا يمكنك إدارة حساب يحمل رتبة مساوية أو أعلى منك.')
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
    const actor = await this.requirePermission(cookieHeader, 'permanently_delete_accounts')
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
    const actor = await this.requirePermission(cookieHeader, 'delete_chat')
    await this.assertChatTargetIsManageable(actor.role, messageId)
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
    await this.requirePermission(cookieHeader, 'view_audit')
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
    await this.requirePermission(cookieHeader, 'manage_audit')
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
    return this.requirePermission(cookieHeader, 'admin_dashboard')
  }

  private async requireAnyPermission(cookieHeader: string | undefined, permissions: RolePermission[]) {
    const user = await this.authService.getUserForSession(getSessionToken(cookieHeader))
    if (!user) throw new UnauthorizedException('سجّل الدخول أولًا.')
    if (!permissions.some((permission) => roleHasPermission(user.role, permission))) {
      throw new ForbiddenException('رتبتك لا تسمح بهذه العملية.')
    }
    return user
  }

  private async requirePermission(cookieHeader: string | undefined, permission: RolePermission) {
    const user = await this.authService.getUserForSession(getSessionToken(cookieHeader))
    if (!user) throw new UnauthorizedException('سجّل الدخول أولًا.')
    if (!roleHasPermission(user.role, permission)) throw new ForbiddenException('رتبتك لا تسمح بهذه العملية.')
    return user
  }

  private roleFromRow(row: { staff_role?: unknown; role?: unknown; is_admin?: unknown }): UserRole {
    if (isUserRole(row.staff_role)) return row.staff_role
    if (row.role === 'FOUNDER') return 'FOUNDER'
    if (row.is_admin) return 'ADMIN_ASSISTANT'
    return 'PLAYER'
  }

  private async assertTargetRoleIsManageable(actorRole: UserRole, targetId: string) {
    const target = await this.database.db.prepare(
      'SELECT role, is_admin, staff_role FROM users WHERE id = ?',
    ).get(targetId) as { role: string; is_admin: boolean | number; staff_role: string } | undefined
    if (!target) throw new NotFoundException('الحساب غير موجود.')
    if (!canManageRole(actorRole, this.roleFromRow(target))) {
      throw new ForbiddenException('لا يمكنك إدارة حساب يحمل رتبة مساوية أو أعلى منك.')
    }
  }

  private async assertModerationTargetAllowed(
    actorRole: UserRole,
    targetId: string,
    action: 'warning' | 'suspension',
  ) {
    const target = await this.database.db.prepare(
      'SELECT role, is_admin, staff_role FROM users WHERE id = ?',
    ).get(targetId) as { role: string; is_admin: boolean | number; staff_role: string } | undefined
    if (!target) throw new NotFoundException('الحساب غير موجود.')
    const targetRole = this.roleFromRow(target)
    if (!canManageRole(actorRole, targetRole)) {
      throw new ForbiddenException('لا يمكنك إدارة حساب يحمل رتبة مساوية أو أعلى منك.')
    }

    const permittedTarget = actorRole === 'SENIOR_MODERATOR'
      ? action === 'warning' && targetRole === 'MODERATOR'
      : actorRole === 'SUPERVISOR'
        ? targetRole === 'PLAYER'
        : actorRole === 'HEAD_OF_MODERATION'
          ? ['MODERATOR', 'SENIOR_MODERATOR', 'SUPERVISOR'].includes(targetRole)
          : true
    if (!permittedTarget) {
      throw new ForbiddenException('هذا الإجراء خارج نطاق مسؤولية رتبتك.')
    }
  }

  private async assertChatTargetIsManageable(actorRole: UserRole, messageId: string) {
    const target = await this.database.db.prepare(`
      SELECT u.role, u.is_admin, u.staff_role
      FROM chat_messages m JOIN users u ON u.id = m.sender_id
      WHERE m.id = ?
    `).get(messageId) as { role: string; is_admin: boolean | number; staff_role: string } | undefined
    if (!target) throw new NotFoundException('الرسالة غير موجودة.')
    if (!canManageRole(actorRole, this.roleFromRow(target))) {
      throw new ForbiddenException('لا يمكنك حذف رسالة شخص يحمل رتبة مساوية أو أعلى منك.')
    }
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
    return this.requirePermission(cookieHeader, 'manage_design')
  }
}
