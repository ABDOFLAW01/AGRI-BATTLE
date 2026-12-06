export const STAFF_ROLES = [
  'PLAYER',
  'MODERATOR',
  'SENIOR_MODERATOR',
  'SUPERVISOR',
  'HEAD_OF_MODERATION',
  'ADMIN_ASSISTANT',
  'ARENA_LEADER',
  'FOUNDER_ASSISTANT',
  'FOUNDER',
] as const

export type UserRole = typeof STAFF_ROLES[number]
export type RolePermission =
  | 'admin_dashboard'
  | 'view_chat'
  | 'submit_reports'
  | 'view_reports'
  | 'manage_reports'
  | 'delete_chat'
  | 'manage_moderators'
  | 'view_accounts'
  | 'manage_accounts'
  | 'manage_points'
  | 'manage_competitions'
  | 'manage_questions'
  | 'manage_materials'
  | 'view_ai'
  | 'manage_ai'
  | 'view_audit'
  | 'manage_audit'
  | 'manage_design'
  | 'restore_accounts'
  | 'remove_accounts'
  | 'permanently_delete_accounts'
  | 'warn_accounts'
  | 'suspend_accounts'

const roleLevels: Record<UserRole, number> = {
  PLAYER: 0,
  MODERATOR: 1,
  SENIOR_MODERATOR: 2,
  SUPERVISOR: 3,
  HEAD_OF_MODERATION: 4,
  ADMIN_ASSISTANT: 5,
  ARENA_LEADER: 5,
  FOUNDER_ASSISTANT: 6,
  FOUNDER: 7,
}

const rolePermissions: Record<UserRole, readonly RolePermission[]> = {
  PLAYER: [],
  MODERATOR: ['admin_dashboard', 'view_chat', 'submit_reports'],
  SENIOR_MODERATOR: ['admin_dashboard', 'view_chat', 'submit_reports', 'view_reports', 'view_accounts', 'warn_accounts'],
  SUPERVISOR: [
    'admin_dashboard', 'view_chat', 'submit_reports', 'view_reports', 'manage_reports',
    'delete_chat', 'view_accounts', 'warn_accounts', 'suspend_accounts', 'restore_accounts',
  ],
  HEAD_OF_MODERATION: [
    'admin_dashboard', 'view_chat', 'submit_reports', 'view_reports', 'manage_reports',
    'delete_chat', 'manage_moderators', 'warn_accounts', 'suspend_accounts', 'restore_accounts', 'view_audit',
  ],
  ADMIN_ASSISTANT: [
    'admin_dashboard', 'view_chat', 'submit_reports', 'view_reports', 'manage_reports', 'delete_chat', 'manage_moderators', 'manage_accounts', 'manage_points',
    'manage_competitions', 'manage_questions', 'manage_materials', 'view_ai', 'manage_ai',
    'view_audit', 'restore_accounts', 'remove_accounts', 'warn_accounts', 'suspend_accounts',
  ],
  ARENA_LEADER: ['admin_dashboard', 'manage_points', 'manage_competitions', 'manage_questions'],
  FOUNDER_ASSISTANT: [
    'admin_dashboard', 'view_chat', 'submit_reports', 'view_reports', 'manage_reports', 'delete_chat', 'manage_moderators', 'manage_accounts',
    'manage_points', 'manage_competitions', 'manage_questions', 'manage_materials',
    'view_ai', 'manage_ai', 'view_audit', 'manage_design', 'restore_accounts', 'remove_accounts', 'warn_accounts', 'suspend_accounts',
  ],
  FOUNDER: [
    'admin_dashboard', 'view_chat', 'submit_reports', 'view_reports', 'manage_reports', 'delete_chat', 'manage_moderators', 'manage_accounts',
    'manage_points', 'manage_competitions', 'manage_questions', 'manage_materials',
    'view_ai', 'manage_ai', 'view_audit', 'manage_audit', 'manage_design',
    'restore_accounts', 'remove_accounts', 'permanently_delete_accounts', 'warn_accounts', 'suspend_accounts',
  ],
}

export function isUserRole(value: unknown): value is UserRole {
  return typeof value === 'string' && STAFF_ROLES.some((role) => role === value)
}

export function roleHasPermission(role: UserRole, permission: RolePermission) {
  return rolePermissions[role].includes(permission)
}

export function roleLevel(role: UserRole) {
  return roleLevels[role]
}

export function canAssignRole(actor: UserRole, target: UserRole) {
  if (target === 'FOUNDER' || actor === 'PLAYER' || actor === 'MODERATOR' || actor === 'SENIOR_MODERATOR' || actor === 'SUPERVISOR') {
    return false
  }
  if (target === 'FOUNDER_ASSISTANT') return actor === 'FOUNDER'
  if (!roleHasPermission(actor, 'manage_moderators')) return false
  if (actor === 'HEAD_OF_MODERATION') {
    return target === 'MODERATOR' || target === 'SENIOR_MODERATOR'
  }
  return roleLevel(actor) > roleLevel(target)
}

export function canManageRole(actor: UserRole, target: UserRole) {
  return actor === 'FOUNDER' || roleLevel(actor) > roleLevel(target)
}
