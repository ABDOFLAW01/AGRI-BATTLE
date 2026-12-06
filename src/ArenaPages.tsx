import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'

type Language = 'ar' | 'en'
type UserRole = 'PLAYER' | 'MODERATOR' | 'SENIOR_MODERATOR' | 'SUPERVISOR' | 'HEAD_OF_MODERATION' | 'ADMIN_ASSISTANT' | 'ARENA_LEADER' | 'FOUNDER_ASSISTANT' | 'FOUNDER'
type User = { id: string; displayName: string; role: UserRole }
type Question = {
  id: string
  prompt: string
  subject: string
  difficulty: 'easy' | 'medium' | 'hard'
  choices: string[]
}
type AdminQuestion = Question & { examId: string | null; correctIndex: number; createdAt: string }
type AdminUserNote = { id: string; note: string; authorName: string; createdAt: string }
type AdminModerationAction = {
  id: string
  action: 'WARNING' | 'SUSPENSION' | 'SUSPENSION_LIFTED'
  reason: string
  expiresAt: string | null
  createdAt: string
  actorName: string
}
type AdminAccount = {
  id: string
  email: string
  displayName: string
  role: UserRole
  points: number
  targetPoints: number
  wins: number
  losses: number
  status: 'ACTIVE' | 'DELETED'
  suspendedUntil: string | null
  warningCount: number
  isOnline: boolean
  createdAt: string
  deletedAt: string | null
  deletionReason: string | null
  isPrimaryFounder: boolean
  notes: AdminUserNote[]
  moderationActions: AdminModerationAction[]
}
type AdminExam = {
  id: string
  title: string
  subject: string
  description: string
  timeLimitSeconds: number
  status: 'DRAFT' | 'PUBLISHED'
  questionCount: number
  createdAt: string
  updatedAt: string
}
type AdminChatEntry = {
  id: string
  senderId: string
  senderName: string
  senderEmail: string
  content: string
  createdAt: string
  deleted: boolean
  deletionReason: string | null
}
type AdminReport = {
  id: string
  messageId: string
  reason: string
  status: 'OPEN' | 'RESOLVED' | 'DISMISSED'
  createdAt: string
  reporterName: string
  senderName: string
  messageContent: string
  attachment: { url: string; name: string; kind: 'image' | 'audio' } | null
}
type AdminAiInteraction = {
  id: string
  question: string
  response: string
  mode: 'local' | 'ai'
  createdAt: string
  userName: string
  userEmail: string | null
}
type AdminMaterial = {
  id: string
  title: string
  subject: string
  contentType: 'book' | 'lesson' | 'explanation' | 'image' | 'video'
  description: string
  externalUrl: string
  fileUrl: string | null
  fileMime: string | null
  fileSize: number | null
  published: boolean
  createdAt: string
  updatedAt: string
}
type AdminAuditEntry = {
  id: string
  action: string
  reason: string
  createdAt: string
  actorName: string
  targetName: string | null
}
type DuelState = {
  matchId: string
  status: 'ACTIVE' | 'COMPLETED'
  currentIndex: number
  questionCount: number
  question: Question | null
  hasAnswered: boolean
  opponentAnswered: boolean
  myScore: number
  opponentScore: number
  opponentName: string
  winnerId: string | null
  winnerName: string | null
}
type PublicChatAttachment = {
  url: string
  name: string
  mimeType: string
  kind: 'image' | 'audio'
}
type PublicChatMessage = {
  id: string
  senderId: string
  senderName: string
  senderAvatarUrl: string | null
  content: string
  createdAt: string
  deleted: boolean
  deletedBySender: boolean
  attachment: PublicChatAttachment | null
  editedAt: string | null
  reactions: PublicChatReaction[]
}
type PublicChatReaction = { emoji: string; count: number; reacted: boolean }
const roleLabels: Record<UserRole, { ar: string; en: string }> = {
  PLAYER: { ar: 'لاعب', en: 'Player' },
  MODERATOR: { ar: 'مراقب', en: 'Moderator' },
  SENIOR_MODERATOR: { ar: 'كبير المراقبين', en: 'Senior Moderator' },
  SUPERVISOR: { ar: 'مشرف', en: 'Supervisor' },
  HEAD_OF_MODERATION: { ar: 'رئيس قسم الإشراف', en: 'Head of Moderation' },
  ADMIN_ASSISTANT: { ar: 'مساعد إداري', en: 'Administrative Assistant' },
  ARENA_LEADER: { ar: 'قائد الساحة', en: 'Arena Leader' },
  FOUNDER_ASSISTANT: { ar: 'مساعد المؤسس', en: 'Founder Assistant' },
  FOUNDER: { ar: 'المؤسس', en: 'Founder' },
}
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
function canAccessAdminSection(role: UserRole, section: string) {
  const allowed: Record<string, UserRole[]> = {
    accounts: ['SENIOR_MODERATOR', 'SUPERVISOR', 'HEAD_OF_MODERATION', 'ADMIN_ASSISTANT', 'FOUNDER_ASSISTANT', 'FOUNDER'],
    questions: ['ARENA_LEADER', 'ADMIN_ASSISTANT', 'FOUNDER_ASSISTANT', 'FOUNDER'],
    exams: ['ARENA_LEADER', 'ADMIN_ASSISTANT', 'FOUNDER_ASSISTANT', 'FOUNDER'],
    chat: ['MODERATOR', 'SENIOR_MODERATOR', 'SUPERVISOR', 'HEAD_OF_MODERATION', 'ADMIN_ASSISTANT', 'FOUNDER_ASSISTANT', 'FOUNDER'],
    reports: ['MODERATOR', 'SENIOR_MODERATOR', 'SUPERVISOR', 'HEAD_OF_MODERATION', 'ADMIN_ASSISTANT', 'FOUNDER_ASSISTANT', 'FOUNDER'],
    ai: ['ADMIN_ASSISTANT', 'FOUNDER_ASSISTANT', 'FOUNDER'],
    materials: ['ADMIN_ASSISTANT', 'FOUNDER_ASSISTANT', 'FOUNDER'],
    audit: ['HEAD_OF_MODERATION', 'ADMIN_ASSISTANT', 'FOUNDER_ASSISTANT', 'FOUNDER'],
    design: ['FOUNDER_ASSISTANT', 'FOUNDER'],
  }
  return allowed[section]?.includes(role) ?? false
}
const assignableRoles: Exclude<UserRole, 'FOUNDER'>[] = [
  'PLAYER',
  'MODERATOR',
  'SENIOR_MODERATOR',
  'SUPERVISOR',
  'HEAD_OF_MODERATION',
  'ADMIN_ASSISTANT',
  'ARENA_LEADER',
  'FOUNDER_ASSISTANT',
]
function canAssignRole(actor: UserRole, target: UserRole) {
  if (target === 'FOUNDER' || ['PLAYER', 'MODERATOR', 'SENIOR_MODERATOR', 'SUPERVISOR'].includes(actor)) return false
  if (target === 'FOUNDER_ASSISTANT') return actor === 'FOUNDER'
  if (actor === 'HEAD_OF_MODERATION') return target === 'MODERATOR' || target === 'SENIOR_MODERATOR'
  return ['ADMIN_ASSISTANT', 'FOUNDER_ASSISTANT', 'FOUNDER'].includes(actor) && roleLevels[actor] > roleLevels[target]
}
function canManageRole(actor: UserRole, target: UserRole) {
  return actor === 'FOUNDER' || roleLevels[actor] > roleLevels[target]
}
const MAX_CHAT_ATTACHMENT_SIZE = 2 * 1024 * 1024
const CHAT_AUDIO_TYPES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/ogg;codecs=opus',
  'audio/mp4;codecs=mp4a.40.2',
  'audio/mp4',
]
type PageProps = {
  path: string
  language: Language
  chatMode?: 'local' | 'ai'
  user: User | null
  onLogin: () => void
  onNavigate?: (path: string) => void
  onStartSiteDesign?: () => void
}

function messageFrom(body: unknown, fallback: string) {
  if (typeof body !== 'object' || body === null || !('message' in body)) return fallback
  const message = (body as { message?: unknown }).message
  if (typeof message === 'string') return message
  if (Array.isArray(message)) return message.filter((part): part is string => typeof part === 'string').join(' ')
  return fallback
}

async function readBody<T>(response: Response): Promise<T> {
  return await response.json() as T
}

function isPublicChatMessage(value: unknown): value is PublicChatMessage {
  if (typeof value !== 'object' || value === null) return false
  const message = value as Record<string, unknown>
  const attachment = message.attachment
  const validAttachment = attachment === null || (
    typeof attachment === 'object'
    && attachment !== null
    && typeof (attachment as Record<string, unknown>).url === 'string'
    && typeof (attachment as Record<string, unknown>).name === 'string'
    && typeof (attachment as Record<string, unknown>).mimeType === 'string'
    && ['image', 'audio'].includes(String((attachment as Record<string, unknown>).kind))
  )
  return typeof message.id === 'string'
    && typeof message.senderId === 'string'
    && typeof message.senderName === 'string'
    && (message.senderAvatarUrl === null || typeof message.senderAvatarUrl === 'string')
    && typeof message.content === 'string'
    && typeof message.createdAt === 'string'
    && typeof message.deleted === 'boolean'
    && typeof message.deletedBySender === 'boolean'
    && validAttachment
    && (message.editedAt === null || typeof message.editedAt === 'string')
      && Array.isArray((message as Record<string, unknown>).reactions)
}

function PracticePage({ language, user, onLogin }: PageProps) {
  const ar = language === 'ar'
  const [question, setQuestion] = useState<Question | null>(null)
  const [runId, setRunId] = useState('')
  const [score, setScore] = useState(0)
  const [questionCount, setQuestionCount] = useState(0)
  const [questionNumber, setQuestionNumber] = useState(1)
  const [completed, setCompleted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [error, setError] = useState('')

  const start = async () => {
    if (!user) {
      onLogin()
      return
    }
    setBusy(true)
    setError('')
    setFeedback('')
    try {
      const response = await fetch('/api/quiz/start', { method: 'POST', credentials: 'same-origin' })
      const body = await readBody<{
        runId?: string
        question?: Question
        questionCount?: number
        message?: unknown
      }>(response)
      if (!response.ok || !body.runId || !body.question) {
        throw new Error(messageFrom(body, ar ? 'تعذّر بدء التدريب.' : 'Could not start practice.'))
      }
      setRunId(body.runId)
      setQuestion(body.question)
      setQuestionCount(body.questionCount ?? 0)
      setQuestionNumber(1)
      setScore(0)
      setCompleted(false)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : (ar ? 'تعذّر بدء التدريب.' : 'Could not start practice.'))
    } finally {
      setBusy(false)
    }
  }

  const answer = async (selectedIndex: number) => {
    if (!question || !runId || busy) return
    setBusy(true)
    setError('')
    try {
      const response = await fetch(`/api/quiz/${encodeURIComponent(runId)}/answer`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ questionId: question.id, selectedIndex }),
      })
      const body = await readBody<{
        correct?: boolean
        completed?: boolean
        score?: number
        nextQuestion?: Question | null
        message?: unknown
      }>(response)
      if (!response.ok || typeof body.correct !== 'boolean') {
        throw new Error(messageFrom(body, ar ? 'تعذّر تسجيل الإجابة.' : 'Could not submit the answer.'))
      }
      setScore(body.score ?? 0)
      setFeedback(body.correct
        ? (ar ? 'إجابة صحيحة' : 'Correct answer')
        : (ar ? 'إجابة غير صحيحة' : 'Not quite'))
      if (body.completed) {
        setCompleted(true)
        setQuestion(null)
      } else {
        setQuestionNumber((current) => current + 1)
        setQuestion(body.nextQuestion ?? null)
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : (ar ? 'تعذّر تسجيل الإجابة.' : 'Could not submit the answer.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="app-page">
      <header className="page-heading">
        <span className="page-kicker">{ar ? 'تدريب محفوظ على الخادم' : 'SERVER-SAVED PRACTICE'}</span>
        <h1>{ar ? 'ساحة التدريب' : 'Practice arena'}</h1>
        <p>{ar
          ? 'أسئلة يضيفها المؤسس. الإجابات تُصحّح على الخادم، والتدريب لا يضيف نقاطًا للترتيب.'
          : 'Questions added by the founder. Answers are checked on the server; practice never adds leaderboard points.'}</p>
      </header>
      <div className="page-card practice-card">
        {question ? (
          <>
            <div className="quiz-meta">
              <span>{question.subject}</span>
              <span>{ar ? `سؤال ${questionNumber} من ${questionCount}` : `Question ${questionNumber} of ${questionCount}`}</span>
              <span>{ar ? `الصحيح: ${score}` : `Correct: ${score}`}</span>
            </div>
            <h2>{question.prompt}</h2>
            <div className="answer-grid">
              {question.choices.map((choice, index) => (
                <button className="answer-choice" key={`${question.id}-${index}`} disabled={busy} onClick={() => void answer(index)}>
                  <span>{String.fromCharCode(65 + index)}</span>{choice}
                </button>
              ))}
            </div>
          </>
        ) : completed ? (
          <div className="quiz-result">
            <span className="result-score">{score}<small> / {questionCount}</small></span>
            <h2>{ar ? 'انتهى التدريب' : 'Practice complete'}</h2>
            <p>{ar ? 'هذه نتيجة تدريب فقط ولا تؤثر على النقاط أو الترتيب الرسمي.' : 'This is a practice result and does not affect official points or rankings.'}</p>
            <button className="button button-primary" disabled={busy} onClick={() => void start()}>{ar ? 'ابدأ من جديد' : 'Practice again'}</button>
          </div>
        ) : (
          <div className="quiz-empty">
            <span className="page-emblem">✦</span>
            <h2>{ar ? 'ابدأ جولة تدريب' : 'Start a practice round'}</h2>
            <p>{ar
              ? 'تُختار حتى خمسة أسئلة عشوائيًا من بنك الأسئلة.'
              : 'Up to five questions are selected from the question bank.'}</p>
            <button className="button button-primary" disabled={busy} onClick={() => void start()}>
              {busy ? (ar ? 'جارٍ التحميل...' : 'Loading...') : (ar ? 'ابدأ التدريب' : 'Start practice')}
            </button>
          </div>
        )}
        {feedback && <p className="quiz-feedback" role="status">{feedback}</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
      </div>
    </section>
  )
}

function AdminPage({ language, user, onLogin, onNavigate, onStartSiteDesign, path }: PageProps) {
  const ar = language === 'ar'
  const sectionKey = path.startsWith('/admin/') ? path.slice('/admin/'.length) : 'overview'
  const adminSections = [
    { key: 'accounts', ar: 'الحسابات', en: 'Accounts', descriptionAr: 'عرض الحسابات ونقاطها وأهدافها وإضافة الملاحظات وإدارة حالة الحساب.', descriptionEn: 'Review accounts, points, targets, notes, and account status.' },
    { key: 'questions', ar: 'الأسئلة', en: 'Questions', descriptionAr: 'إضافة الأسئلة إلى البنك وربط السؤال بامتحان ومراجعة الأسئلة المحفوظة.', descriptionEn: 'Add questions to the bank, assign exams, and review saved questions.' },
    { key: 'exams', ar: 'الامتحانات', en: 'Exams', descriptionAr: 'إنشاء امتحان كمسودة ثم نشره أو إلغاء نشره وإدارة أسئلته.', descriptionEn: 'Create draft exams, publish or unpublish them, and manage their questions.' },
    { key: 'chat', ar: 'إشراف الدردشة', en: 'Chat moderation', descriptionAr: 'مراجعة الرسائل العامة وإزالة الرسائل المخالفة مع تسجيل سبب الإشراف.', descriptionEn: 'Review public messages and remove inappropriate content with an audit reason.' },
    { key: 'reports', ar: 'البلاغات', en: 'Reports', descriptionAr: 'مراجعة بلاغات الأعضاء عن رسائل الدردشة واتخاذ الإجراء المناسب.', descriptionEn: 'Review member reports on chat messages and record a resolution.' },
    { key: 'ai', ar: 'المعلّم والذكاء الاصطناعي', en: 'AI tutor', descriptionAr: 'متابعة أسئلة المستخدمين وردود المعلّم المسجلة لمراجعة الجودة.', descriptionEn: 'Review recorded learner questions and tutor responses for quality.' },
    { key: 'materials', ar: 'المكتبة والمنهج', en: 'Learning materials', descriptionAr: 'إضافة الكتب والدروس والصور والفيديوهات ونشر محتوى المنهج.', descriptionEn: 'Add and publish books, lessons, images, and videos.' },
    { key: 'audit', ar: 'سجل الإدارة', en: 'Audit log', descriptionAr: 'مراجعة التغييرات الإدارية وأسبابها وتواريخ تنفيذها.', descriptionEn: 'Review administrative changes, reasons, and timestamps.' },
    { key: 'design', ar: 'تصميم الموقع', en: 'Site design', descriptionAr: 'تخصيص الألوان والخطوط والمسافات والحدود وأحجام العناصر ومواضعها ثم معاينة التعديلات ونشرها.', descriptionEn: 'Customize colors, typography, spacing, borders, element sizes and positions, then preview and publish changes.' },
  ]
  const activeSection = adminSections.find((section) => section.key === sectionKey)
  const sectionAllowed = !activeSection || Boolean(user && canAccessAdminSection(user.role, activeSection.key))
  const availableSections = adminSections.filter((section) => user && canAccessAdminSection(user.role, section.key))
  const isOverview = !activeSection
  const navigateAdmin = (nextPath: string) => {
    if (onNavigate) onNavigate(nextPath)
    else window.location.assign(nextPath)
  }
  const [questions, setQuestions] = useState<AdminQuestion[]>([])
  const [accounts, setAccounts] = useState<AdminAccount[]>([])
  const [auditEntries, setAuditEntries] = useState<AdminAuditEntry[]>([])
  const [exams, setExams] = useState<AdminExam[]>([])
  const [chatEntries, setChatEntries] = useState<AdminChatEntry[]>([])
  const [reports, setReports] = useState<AdminReport[]>([])
  const [aiInteractions, setAiInteractions] = useState<AdminAiInteraction[]>([])
  const [materials, setMaterials] = useState<AdminMaterial[]>([])
  const [removalReasons, setRemovalReasons] = useState<Record<string, string>>({})
  const [permanentDeleteReasons, setPermanentDeleteReasons] = useState<Record<string, string>>({})
  const [mutatingAccountId, setMutatingAccountId] = useState<string | null>(null)
  const [mutatingReviewId, setMutatingReviewId] = useState<string | null>(null)
  const [targetDrafts, setTargetDrafts] = useState<Record<string, string>>({})
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({})
  const [chatRemovalReasons, setChatRemovalReasons] = useState<Record<string, string>>({})
  const [warningDrafts, setWarningDrafts] = useState<Record<string, string>>({})
  const [suspensionDrafts, setSuspensionDrafts] = useState<Record<string, string>>({})
  const [suspensionHoursDrafts, setSuspensionHoursDrafts] = useState<Record<string, string>>({})
  const [materialFiles, setMaterialFiles] = useState<Record<string, File | undefined>>({})
  const [accountSearch, setAccountSearch] = useState('')
  const [refreshVersion, setRefreshVersion] = useState(0)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [siteDesignAccess, setSiteDesignAccess] = useState<{ userId: string; permitted: boolean; error: string } | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const visibleAccounts = accounts.filter((account) => {
    const search = accountSearch.trim().toLocaleLowerCase()
    return !search
      || account.displayName.toLocaleLowerCase().includes(search)
      || account.email.toLocaleLowerCase().includes(search)
  })
  const sectionCounts: Record<string, number> = {
    accounts: accounts.length,
    questions: questions.length,
    exams: exams.length,
    chat: chatEntries.length,
    reports: reports.filter((report) => report.status === 'OPEN').length,
    ai: aiInteractions.length,
    materials: materials.length,
    audit: auditEntries.length,
    design: 0,
  }
  const canEditDesign = user?.role === 'FOUNDER' || user?.role === 'FOUNDER_ASSISTANT'
  const canManagePoints = Boolean(user && ['ADMIN_ASSISTANT', 'FOUNDER_ASSISTANT', 'FOUNDER'].includes(user.role))
  const canManageAccounts = Boolean(user && ['ADMIN_ASSISTANT', 'FOUNDER_ASSISTANT', 'FOUNDER'].includes(user.role))
  const canWarnAccounts = Boolean(user && ['SENIOR_MODERATOR', 'SUPERVISOR', 'HEAD_OF_MODERATION', 'ADMIN_ASSISTANT', 'FOUNDER_ASSISTANT', 'FOUNDER'].includes(user.role))
  const canSuspendAccounts = Boolean(user && ['SUPERVISOR', 'HEAD_OF_MODERATION', 'ADMIN_ASSISTANT', 'FOUNDER_ASSISTANT', 'FOUNDER'].includes(user.role))
  const canRestoreAccounts = Boolean(user && ['SUPERVISOR', 'HEAD_OF_MODERATION', 'ADMIN_ASSISTANT', 'FOUNDER_ASSISTANT', 'FOUNDER'].includes(user.role))
  const canRemoveAccounts = Boolean(user && ['ADMIN_ASSISTANT', 'FOUNDER_ASSISTANT', 'FOUNDER'].includes(user.role))
  const canPermanentlyDeleteAccounts = user?.role === 'FOUNDER'
  const canDeleteChat = Boolean(user && ['SUPERVISOR', 'HEAD_OF_MODERATION', 'ADMIN_ASSISTANT', 'FOUNDER_ASSISTANT', 'FOUNDER'].includes(user.role))
  const canManageReports = Boolean(user && ['SUPERVISOR', 'HEAD_OF_MODERATION', 'ADMIN_ASSISTANT', 'FOUNDER_ASSISTANT', 'FOUNDER'].includes(user.role))
  const canManageAi = Boolean(user && ['ADMIN_ASSISTANT', 'FOUNDER_ASSISTANT', 'FOUNDER'].includes(user.role))
  const canManageAudit = user?.role === 'FOUNDER'
  const designAccessGranted = Boolean(canEditDesign && siteDesignAccess?.userId === user?.id && siteDesignAccess.permitted)
  const designAccessError = !canEditDesign
    ? (ar ? 'محرر التصميم متاح للمؤسس ومساعده.' : 'The design editor is restricted to the founder and assistant.')
    : siteDesignAccess?.userId === user.id ? siteDesignAccess.error : ''
  const checkingDesignAccess = Boolean(canEditDesign && path.startsWith('/admin') && siteDesignAccess?.userId !== user?.id)

  useEffect(() => {
    if (!user || user.role === 'PLAYER') return
    let active = true
    void (async () => {
      try {
        const fetchSection = (section: string, url: string) => canAccessAdminSection(user.role, section)
          ? fetch(url, { credentials: 'same-origin' })
          : Promise.resolve(null)
        const [
          questionsResponse,
          usersResponse,
          auditResponse,
          examsResponse,
          chatResponse,
          reportsResponse,
          aiResponse,
          materialsResponse,
        ] = await Promise.all([
          fetchSection('questions', '/api/admin/questions'),
          fetchSection('accounts', '/api/admin/users'),
          fetchSection('audit', '/api/admin/audit'),
          fetchSection('exams', '/api/admin/exams'),
          fetchSection('chat', '/api/admin/chat/messages'),
          fetchSection('reports', '/api/admin/reports'),
          fetchSection('ai', '/api/admin/ai-interactions'),
          fetchSection('materials', '/api/admin/materials'),
        ])
        const [
          questionBody,
          userBody,
          auditBody,
          examBody,
          chatBody,
          reportsBody,
          aiBody,
          materialsBody,
        ] = await Promise.all([
          questionsResponse ? readBody<{ questions?: AdminQuestion[]; message?: unknown }>(questionsResponse) : null,
          usersResponse ? readBody<{ users?: AdminAccount[]; message?: unknown }>(usersResponse) : null,
          auditResponse ? readBody<{ entries?: AdminAuditEntry[]; message?: unknown }>(auditResponse) : null,
          examsResponse ? readBody<{ exams?: AdminExam[]; message?: unknown }>(examsResponse) : null,
          chatResponse ? readBody<{ messages?: AdminChatEntry[]; message?: unknown }>(chatResponse) : null,
          reportsResponse ? readBody<{ reports?: AdminReport[]; message?: unknown }>(reportsResponse) : null,
          aiResponse ? readBody<{ interactions?: AdminAiInteraction[]; message?: unknown }>(aiResponse) : null,
          materialsResponse ? readBody<{ materials?: AdminMaterial[]; message?: unknown }>(materialsResponse) : null,
        ])
        if (questionsResponse && (!questionsResponse.ok || !questionBody?.questions)) throw new Error(messageFrom(questionBody, ar ? 'تعذّر تحميل الأسئلة.' : 'Could not load questions.'))
        if (usersResponse && (!usersResponse.ok || !userBody?.users)) throw new Error(messageFrom(userBody, ar ? 'تعذّر تحميل الحسابات.' : 'Could not load accounts.'))
        if (auditResponse && (!auditResponse.ok || !auditBody?.entries)) throw new Error(messageFrom(auditBody, ar ? 'تعذّر تحميل سجل الإدارة.' : 'Could not load admin audit.'))
        if (examsResponse && (!examsResponse.ok || !examBody?.exams)) throw new Error(messageFrom(examBody, ar ? 'تعذّر تحميل الامتحانات.' : 'Could not load exams.'))
        if (chatResponse && (!chatResponse.ok || !chatBody?.messages)) throw new Error(messageFrom(chatBody, ar ? 'تعذّر تحميل الدردشة.' : 'Could not load chat messages.'))
        if (reportsResponse && (!reportsResponse.ok || !reportsBody?.reports)) throw new Error(messageFrom(reportsBody, ar ? 'تعذّر تحميل البلاغات.' : 'Could not load reports.'))
        if (aiResponse && (!aiResponse.ok || !aiBody?.interactions)) throw new Error(messageFrom(aiBody, ar ? 'تعذّر تحميل ردود المساعد.' : 'Could not load assistant responses.'))
        if (materialsResponse && (!materialsResponse.ok || !materialsBody?.materials)) throw new Error(messageFrom(materialsBody, ar ? 'تعذّر تحميل محتوى المنهج.' : 'Could not load course materials.'))
        if (active) {
          if (questionBody?.questions) setQuestions(questionBody.questions)
          if (userBody?.users) setAccounts(userBody.users)
          if (auditBody?.entries) setAuditEntries(auditBody.entries)
          if (examBody?.exams) setExams(examBody.exams)
          if (chatBody?.messages) setChatEntries(chatBody.messages)
          if (reportsBody?.reports) setReports(reportsBody.reports)
          if (aiBody?.interactions) setAiInteractions(aiBody.interactions)
          if (materialsBody?.materials) setMaterials(materialsBody.materials)
          setError('')
        }
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : (ar ? 'تعذّر تحميل لوحة الإدارة.' : 'Could not load admin console.'))
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => { active = false }
  }, [user, ar, refreshVersion])

  useEffect(() => {
    const userId = user?.id
    if (!path.startsWith('/admin') || (user?.role !== 'FOUNDER' && user?.role !== 'FOUNDER_ASSISTANT') || !userId) return
    let active = true
    void fetch('/api/admin/design', { credentials: 'same-origin' })
      .then(async (response) => {
        const body = await readBody<{ design?: unknown; message?: unknown }>(response)
        if (!response.ok || !body.design) {
          throw new Error(messageFrom(body, ar ? 'هذه الصفحة متاحة للمؤسسين فقط.' : 'This page is restricted to founders.'))
        }
        if (active) setSiteDesignAccess({ userId, permitted: true, error: '' })
      })
      .catch((reason: unknown) => {
        if (active) setSiteDesignAccess({
          userId,
          permitted: false,
          error: reason instanceof Error ? reason.message : (ar ? 'تعذّر التحقق من صلاحية التصميم.' : 'Could not verify design permissions.'),
        })
      })
    return () => { active = false }
  }, [path, user?.id, user?.role, ar])

  useEffect(() => {
    if (!user || !canAccessAdminSection(user.role, 'accounts') || sectionKey !== 'accounts') return
    let active = true
    let refreshing = false
    const refreshAccountPresence = async () => {
      if (refreshing) return
      refreshing = true
      try {
        const response = await fetch('/api/admin/users', { credentials: 'same-origin' })
        const body = await readBody<{ users?: AdminAccount[]; message?: unknown }>(response)
        if (!response.ok || !body.users) {
          throw new Error(messageFrom(body, ar ? 'تعذّر تحديث حالة اتصال الحسابات.' : 'Could not refresh account presence.'))
        }
        if (active) setAccounts(body.users)
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : (ar ? 'تعذّر تحديث حالة اتصال الحسابات.' : 'Could not refresh account presence.'))
      } finally {
        refreshing = false
      }
    }
    const timer = window.setInterval(() => void refreshAccountPresence(), 30_000)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [user, sectionKey, ar])

  const moderateAccount = async (event: FormEvent<HTMLFormElement>, account: AdminAccount, action: 'warning' | 'suspension') => {
    event.preventDefault()
    const reason = (action === 'warning' ? warningDrafts[account.id] : suspensionDrafts[account.id])?.trim() ?? ''
    if (reason.length < 8) {
      setError(ar ? 'اكتب سببًا من 8 أحرف على الأقل.' : 'Enter a reason of at least 8 characters.')
      return
    }
    const endpoint = `/api/admin/users/${encodeURIComponent(account.id)}/${action === 'warning' ? 'warnings' : 'suspension'}`
    const payload = action === 'warning'
      ? { reason }
      : { reason, durationHours: Number(suspensionHoursDrafts[account.id] ?? '24') }
    setError('')
    setNotice('')
    setMutatingAccountId(account.id)
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(payload),
      })
      const body = await readBody<{ suspendedUntil?: string; message?: unknown }>(response)
      if (!response.ok || (action === 'suspension' && !body.suspendedUntil)) {
        throw new Error(messageFrom(body, ar ? 'تعذّر تنفيذ الإجراء.' : 'Could not apply the moderation action.'))
      }
      if (action === 'warning') {
        setWarningDrafts((current) => ({ ...current, [account.id]: '' }))
        setAccounts((current) => current.map((item) => item.id === account.id
          ? { ...item, warningCount: item.warningCount + 1 }
          : item))
        setNotice(ar ? `تم توجيه إنذار إلى ${account.displayName}.` : `A warning was recorded for ${account.displayName}.`)
      } else {
        setSuspensionDrafts((current) => ({ ...current, [account.id]: '' }))
        setAccounts((current) => current.map((item) => item.id === account.id
          ? { ...item, suspendedUntil: body.suspendedUntil ?? null, isOnline: false }
          : item))
        setNotice(ar ? `تم إيقاف ${account.displayName} مؤقتًا وإبطال جلساته.` : `${account.displayName} was suspended and their sessions were revoked.`)
      }
      setRefreshVersion((current) => current + 1)
    } catch (reasonError) {
      setError(reasonError instanceof Error ? reasonError.message : (ar ? 'تعذّر تنفيذ الإجراء.' : 'Could not apply the moderation action.'))
    } finally {
      setMutatingAccountId(null)
    }
  }

  const liftSuspension = async (account: AdminAccount) => {
    setError('')
    setNotice('')
    setMutatingAccountId(account.id)
    try {
      const response = await fetch(`/api/admin/users/${encodeURIComponent(account.id)}/suspension`, {
        method: 'DELETE',
        credentials: 'same-origin',
      })
      const body = await readBody<{ message?: unknown }>(response)
      if (!response.ok) throw new Error(messageFrom(body, ar ? 'تعذّر رفع الإيقاف.' : 'Could not lift the suspension.'))
      setAccounts((current) => current.map((item) => item.id === account.id ? { ...item, suspendedUntil: null } : item))
      setNotice(ar ? 'تم رفع الإيقاف؛ يمكن للحساب تسجيل الدخول مجددًا.' : 'Suspension lifted; the user can sign in again.')
      setRefreshVersion((current) => current + 1)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : (ar ? 'تعذّر رفع الإيقاف.' : 'Could not lift the suspension.'))
    } finally {
      setMutatingAccountId(null)
    }
  }

  const reviewReport = async (report: AdminReport, status: 'RESOLVED' | 'DISMISSED') => {
    setMutatingReviewId(report.id)
    setError('')
    setNotice('')
    try {
      const response = await fetch(`/api/admin/reports/${encodeURIComponent(report.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ status }),
      })
      const body = await readBody<{ message?: unknown }>(response)
      if (!response.ok) throw new Error(messageFrom(body, ar ? 'تعذّر تحديث البلاغ.' : 'Could not update report.'))
      setReports((current) => current.map((item) => item.id === report.id ? { ...item, status } : item))
      setNotice(ar ? 'تم تحديث حالة البلاغ.' : 'Report status updated.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : (ar ? 'تعذّر تحديث البلاغ.' : 'Could not update report.'))
    } finally {
      setMutatingReviewId(null)
    }
  }

  const updateAccountRole = async (account: AdminAccount, role: Exclude<UserRole, 'FOUNDER'>) => {
    if (account.role === role) return
    const roleLabel = roleLabels[role][language]
    const confirmed = window.confirm(ar
      ? `هل تريد تغيير رتبة ${account.displayName} إلى ${roleLabel}؟ سيتم تسجيل الخروج من جميع أجهزته.`
      : `Change ${account.displayName}'s role to ${roleLabel}? This will sign them out of all devices.`)
    if (!confirmed) return
    setError('')
    setNotice('')
    setMutatingAccountId(account.id)
    try {
      const response = await fetch(`/api/admin/users/${encodeURIComponent(account.id)}/role`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ role }),
      })
      const body = await readBody<{ role?: UserRole; message?: unknown }>(response)
      if (!response.ok || body.role !== role) {
        throw new Error(messageFrom(body, ar ? 'تعذّر تغيير رتبة الحساب.' : 'Could not change account role.'))
      }
      setAccounts((current) => current.map((item) => item.id === account.id ? { ...item, role } : item))
      setNotice(ar ? 'تم تغيير الرتبة وإبطال الجلسات السابقة.' : 'Role updated and previous sessions revoked.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : (ar ? 'تعذّر تغيير رتبة الحساب.' : 'Could not change account role.'))
    } finally {
      setMutatingAccountId(null)
    }
  }

  const removeAccount = async (accountId: string) => {
    const reason = removalReasons[accountId]?.trim() ?? ''
    if (reason.length < 8) {
      setError(ar ? 'اكتب سببًا من 8 أحرف على الأقل قبل إزالة الحساب.' : 'Enter a removal reason of at least 8 characters.')
      return
    }
    const account = accounts.find((item) => item.id === accountId)
    const confirmed = window.confirm(ar
      ? `هل تريد تعطيل حساب ${account?.displayName ?? ''}؟ سيتم إبطال جلساته وتسجيل السبب.`
      : `Disable ${account?.displayName ?? 'this account'}? Its sessions will be revoked and the reason audited.`)
    if (!confirmed) return
    setError('')
    setNotice('')
    setMutatingAccountId(accountId)
    try {
      const response = await fetch(`/api/admin/users/${encodeURIComponent(accountId)}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ reason }),
      })
      const body = await readBody<{ message?: unknown }>(response)
      if (!response.ok) throw new Error(messageFrom(body, ar ? 'تعذّرت إزالة الحساب.' : 'Could not remove account.'))
      setNotice(ar ? 'تم تعطيل الحساب وإبطال جلساته، مع الاحتفاظ بسجل الإدارة والمباريات.' : 'Account disabled and sessions revoked; audit and match history are retained.')
      setRefreshVersion((current) => current + 1)
    } catch (reasonError) {
      setError(reasonError instanceof Error ? reasonError.message : (ar ? 'تعذّرت إزالة الحساب.' : 'Could not remove account.'))
    } finally {
      setMutatingAccountId(null)
    }
  }

  const restoreAccount = async (account: AdminAccount) => {
    const confirmed = window.confirm(ar
      ? `هل تريد فك تعطيل حساب ${account.displayName}؟ سيتمكن صاحبه من تسجيل الدخول مجددًا.`
      : `Reactivate ${account.displayName}'s account? They will be able to sign in again.`)
    if (!confirmed) return
    setError('')
    setNotice('')
    setMutatingAccountId(account.id)
    try {
      const response = await fetch(`/api/admin/users/${encodeURIComponent(account.id)}/restore`, {
        method: 'PATCH',
        credentials: 'same-origin',
      })
      const body = await readBody<{ message?: unknown }>(response)
      if (!response.ok) throw new Error(messageFrom(body, ar ? 'تعذّر فك تعطيل الحساب.' : 'Could not reactivate account.'))
      setNotice(ar ? 'تم فك تعطيل الحساب؛ يحتاج صاحبه إلى تسجيل الدخول من جديد.' : 'Account reactivated; the user must sign in again.')
      setRefreshVersion((current) => current + 1)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : (ar ? 'تعذّر فك تعطيل الحساب.' : 'Could not reactivate account.'))
    } finally {
      setMutatingAccountId(null)
    }
  }

  const permanentlyDeleteAccount = async (account: AdminAccount) => {
    const reason = permanentDeleteReasons[account.id]?.trim() ?? ''
    if (reason.length < 8) {
      setError(ar ? 'اكتب سببًا من 8 أحرف على الأقل قبل الحذف النهائي.' : 'Enter a reason of at least 8 characters before permanent deletion.')
      return
    }
    const confirmed = window.confirm(ar
      ? `حذف نهائي لحساب ${account.displayName}؟ سيُحذف الحساب وبياناته ورسائله ومبارياته من قاعدة البيانات، ولن يمكن استعادته. سيبقى سجل التدقيق دون ربط بالحساب.`
      : `Permanently delete ${account.displayName}? The account, its data, messages, and matches will be removed from the database and cannot be restored. Audit history will remain unlinked from the account.`)
    if (!confirmed) return
    setError('')
    setNotice('')
    setMutatingAccountId(account.id)
    try {
      const response = await fetch(`/api/admin/users/${encodeURIComponent(account.id)}/permanent`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ reason }),
      })
      const body = await readBody<{ message?: unknown }>(response)
      if (!response.ok) throw new Error(messageFrom(body, ar ? 'تعذّر حذف الحساب نهائيًا.' : 'Could not permanently delete account.'))
      setPermanentDeleteReasons((current) => ({ ...current, [account.id]: '' }))
      setNotice(ar
        ? 'تم حذف الحساب وبياناته من قاعدة البيانات.'
        : 'The account and its data have been removed from the database.')
      setRefreshVersion((current) => current + 1)
    } catch (reasonError) {
      setError(reasonError instanceof Error ? reasonError.message : (ar ? 'تعذّر حذف الحساب نهائيًا.' : 'Could not permanently delete account.'))
    } finally {
      setMutatingAccountId(null)
    }
  }

  const updateTarget = async (accountId: string) => {
    const targetPoints = Number(targetDrafts[accountId])
    if (!Number.isInteger(targetPoints) || targetPoints < 0 || targetPoints > 100000000) {
      setError(ar ? 'اكتب هدف نقاط صحيحًا بين صفر و100 مليون.' : 'Enter a whole-number target from 0 to 100 million.')
      return
    }
    setError('')
    setNotice('')
    try {
      const response = await fetch(`/api/admin/users/${encodeURIComponent(accountId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ targetPoints }),
      })
      const body = await readBody<{ message?: unknown }>(response)
      if (!response.ok) throw new Error(messageFrom(body, ar ? 'تعذّر حفظ الهدف.' : 'Could not save target.'))
      setAccounts((current) => current.map((account) => account.id === accountId ? { ...account, targetPoints } : account))
      setNotice(ar ? 'تم حفظ هدف النقاط.' : 'Points target saved.')
      setRefreshVersion((current) => current + 1)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : (ar ? 'تعذّر حفظ الهدف.' : 'Could not save target.'))
    }
  }

  const addAccountNote = async (accountId: string) => {
    const note = noteDrafts[accountId]?.trim() ?? ''
    if (note.length < 2) {
      setError(ar ? 'اكتب ملاحظة من حرفين على الأقل.' : 'Enter a note of at least two characters.')
      return
    }
    setError('')
    setNotice('')
    try {
      const response = await fetch(`/api/admin/users/${encodeURIComponent(accountId)}/notes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ note }),
      })
      const body = await readBody<{ message?: unknown }>(response)
      if (!response.ok) throw new Error(messageFrom(body, ar ? 'تعذّرت إضافة الملاحظة.' : 'Could not add note.'))
      setNoteDrafts((current) => ({ ...current, [accountId]: '' }))
      setNotice(ar ? 'تم حفظ الملاحظة في سجل الإدارة.' : 'Note saved to the administrative record.')
      setRefreshVersion((current) => current + 1)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : (ar ? 'تعذّرت إضافة الملاحظة.' : 'Could not add note.'))
    }
  }

  const removeChatMessage = async (messageId: string) => {
    const reason = chatRemovalReasons[messageId]?.trim() ?? ''
    if (reason.length < 8) {
      setError(ar ? 'اكتب سببًا من 8 أحرف على الأقل.' : 'Enter a reason of at least 8 characters.')
      return
    }
    setError('')
    try {
      const response = await fetch(`/api/admin/chat/messages/${encodeURIComponent(messageId)}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ reason }),
      })
      const body = await readBody<{ message?: unknown }>(response)
      if (!response.ok) throw new Error(messageFrom(body, ar ? 'تعذّر حذف الرسالة.' : 'Could not remove message.'))
      setChatEntries((current) => current.map((message) => message.id === messageId
        ? { ...message, content: '', deleted: true, deletionReason: reason }
        : message))
      setChatRemovalReasons((current) => ({ ...current, [messageId]: '' }))
      setNotice(ar ? 'تمت إزالة الرسالة وتسجيل السبب.' : 'Message removed and reason audited.')
      setRefreshVersion((current) => current + 1)
    } catch (reasonError) {
      setError(reasonError instanceof Error ? reasonError.message : (ar ? 'تعذّر حذف الرسالة.' : 'Could not remove message.'))
    }
  }

  const deleteReviewedRecord = async (kind: 'chat' | 'ai' | 'audit', id: string) => {
    const prompts = {
      chat: ar ? 'حذف رسالة الدردشة نهائيًا من قاعدة البيانات؟' : 'Permanently delete this chat message from the database?',
      ai: ar ? 'حذف سجل سؤال ورد المعلّم نهائيًا من قاعدة البيانات؟' : 'Permanently delete this tutor interaction from the database?',
      audit: ar ? 'حذف سجل الإدارة نهائيًا؟ لن يمكن استعادته.' : 'Permanently delete this audit entry? It cannot be restored.',
    }
    if (!window.confirm(prompts[kind])) return
    setError('')
    setNotice('')
    setMutatingReviewId(id)
    const endpoints = {
      chat: `/api/admin/chat/messages/${encodeURIComponent(id)}/review`,
      ai: `/api/admin/ai-interactions/${encodeURIComponent(id)}/review`,
      audit: `/api/admin/audit/${encodeURIComponent(id)}`,
    }
    try {
      const response = await fetch(endpoints[kind], { method: 'DELETE', credentials: 'same-origin' })
      const body = await readBody<{ message?: unknown }>(response)
      if (!response.ok) throw new Error(messageFrom(body, ar ? 'تعذّر حذف السجل.' : 'Could not delete the record.'))
      if (kind === 'chat') setChatEntries((current) => current.filter((entry) => entry.id !== id))
      if (kind === 'ai') setAiInteractions((current) => current.filter((entry) => entry.id !== id))
      if (kind === 'audit') setAuditEntries((current) => current.filter((entry) => entry.id !== id))
      setNotice(ar ? 'تم حذف السجل وتحديث العداد.' : 'Record deleted and count updated.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : (ar ? 'تعذّر حذف السجل.' : 'Could not delete the record.'))
    } finally {
      setMutatingReviewId(null)
    }
  }

  const createExam = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const formElement = event.currentTarget
    const form = new FormData(formElement)
    setError('')
    setNotice('')
    try {
      const response = await fetch('/api/admin/exams', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          title: String(form.get('exam-title') ?? ''),
          subject: String(form.get('exam-subject') ?? ''),
          description: String(form.get('exam-description') ?? ''),
          timeLimitSeconds: Number(form.get('exam-time') ?? 30) * 60,
        }),
      })
      const body = await readBody<{ exam?: AdminExam; message?: unknown }>(response)
      if (!response.ok || !body.exam) throw new Error(messageFrom(body, ar ? 'تعذّر إنشاء الامتحان.' : 'Could not create exam.'))
      formElement.reset()
      setNotice(ar ? 'تم حفظ الامتحان كمسودة؛ أضف أسئلته ثم انشره.' : 'Exam saved as a draft. Add its questions, then publish it.')
      setRefreshVersion((current) => current + 1)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : (ar ? 'تعذّر إنشاء الامتحان.' : 'Could not create exam.'))
    }
  }

  const setExamStatus = async (exam: AdminExam, status: AdminExam['status']) => {
    setError('')
    try {
      const response = await fetch(`/api/admin/exams/${encodeURIComponent(exam.id)}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ status }),
      })
      const body = await readBody<{ message?: unknown }>(response)
      if (!response.ok) throw new Error(messageFrom(body, ar ? 'تعذّر تحديث حالة الامتحان.' : 'Could not update exam status.'))
      setExams((current) => current.map((item) => item.id === exam.id ? { ...item, status } : item))
      setRefreshVersion((current) => current + 1)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : (ar ? 'تعذّر تحديث حالة الامتحان.' : 'Could not update exam status.'))
    }
  }

  const deleteExam = async (exam: AdminExam) => {
    if (exam.questionCount > 0) {
      setError(ar ? 'احذف أو انقل أسئلة الامتحان أولًا.' : 'Remove or move this exam’s questions first.')
      return
    }
    if (!window.confirm(ar ? `حذف الامتحان «${exam.title}»؟` : `Delete exam “${exam.title}”?`)) return
    try {
      const response = await fetch(`/api/admin/exams/${encodeURIComponent(exam.id)}`, {
        method: 'DELETE',
        credentials: 'same-origin',
      })
      const body = await readBody<{ message?: unknown }>(response)
      if (!response.ok) throw new Error(messageFrom(body, ar ? 'تعذّر حذف الامتحان.' : 'Could not delete exam.'))
      setExams((current) => current.filter((item) => item.id !== exam.id))
      setNotice(ar ? 'تم حذف الامتحان.' : 'Exam deleted.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : (ar ? 'تعذّر حذف الامتحان.' : 'Could not delete exam.'))
    }
  }

  const uploadMaterialFile = async (materialId: string, file: File) => {
    const upload = new FormData()
    upload.append('file', file)
    const response = await fetch(`/api/admin/materials/${encodeURIComponent(materialId)}/file`, {
      method: 'POST',
      credentials: 'same-origin',
      body: upload,
    })
    const body = await readBody<{ material?: AdminMaterial; message?: unknown }>(response)
    if (!response.ok || !body.material) throw new Error(messageFrom(body, ar ? 'تعذّر رفع الملف.' : 'Could not upload file.'))
    const uploadedMaterial = body.material
    setMaterials((current) => current.map((material) => material.id === materialId ? uploadedMaterial : material))
    setMaterialFiles((current) => {
      const next = { ...current }
      delete next[materialId]
      return next
    })
  }

  const uploadSelectedMaterial = async (materialId: string) => {
    const file = materialFiles[materialId]
    if (!file) return
    setError('')
    try {
      await uploadMaterialFile(materialId, file)
      setNotice(ar ? 'تم رفع الملف.' : 'File uploaded.')
      setRefreshVersion((current) => current + 1)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : (ar ? 'تعذّر رفع الملف.' : 'Could not upload file.'))
    }
  }

  const createMaterial = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const formElement = event.currentTarget
    const form = new FormData(formElement)
    const file = form.get('material-file')
    const externalUrl = String(form.get('material-url') ?? '').trim()
    setError('')
    setNotice('')
    try {
      const response = await fetch('/api/admin/materials', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          title: String(form.get('material-title') ?? ''),
          subject: String(form.get('material-subject') ?? ''),
          contentType: String(form.get('material-type') ?? 'lesson'),
          description: String(form.get('material-description') ?? ''),
          ...(externalUrl ? { externalUrl } : {}),
        }),
      })
      const body = await readBody<{ material?: AdminMaterial; message?: unknown }>(response)
      if (!response.ok || !body.material) throw new Error(messageFrom(body, ar ? 'تعذّر حفظ المحتوى.' : 'Could not save material.'))
      setMaterials((current) => [body.material!, ...current])
      formElement.reset()
      if (file instanceof File && file.size > 0) {
        await uploadMaterialFile(body.material.id, file)
      }
      setNotice(ar ? 'تم حفظ المحتوى في قاعدة البيانات.' : 'Material saved to the database.')
      setRefreshVersion((current) => current + 1)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : (ar ? 'تعذّر حفظ المحتوى.' : 'Could not save material.'))
      setRefreshVersion((current) => current + 1)
    }
  }

  const publishMaterial = async (material: AdminMaterial, published: boolean) => {
    setError('')
    try {
      const response = await fetch(`/api/admin/materials/${encodeURIComponent(material.id)}/publish`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ published }),
      })
      const body = await readBody<{ message?: unknown }>(response)
      if (!response.ok) throw new Error(messageFrom(body, ar ? 'تعذّر تحديث النشر.' : 'Could not update publication.'))
      setMaterials((current) => current.map((item) => item.id === material.id ? { ...item, published } : item))
      setNotice(published
        ? (ar ? 'تم نشر المادة وإتاحتها في المكتبة.' : 'Material published to the library.')
        : (ar ? 'تم إلغاء نشر المادة.' : 'Material unpublished.'))
      setRefreshVersion((current) => current + 1)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : (ar ? 'تعذّر تحديث النشر.' : 'Could not update publication.'))
    }
  }

  const deleteMaterial = async (material: AdminMaterial) => {
    if (!window.confirm(ar ? `حذف «${material.title}» وملفها؟` : `Delete “${material.title}” and its file?`)) return
    try {
      const response = await fetch(`/api/admin/materials/${encodeURIComponent(material.id)}`, {
        method: 'DELETE',
        credentials: 'same-origin',
      })
      const body = await readBody<{ message?: unknown }>(response)
      if (!response.ok) throw new Error(messageFrom(body, ar ? 'تعذّر حذف المحتوى.' : 'Could not delete material.'))
      setMaterials((current) => current.filter((item) => item.id !== material.id))
      setNotice(ar ? 'تم حذف المحتوى.' : 'Material deleted.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : (ar ? 'تعذّر حذف المحتوى.' : 'Could not delete material.'))
    }
  }

  const createQuestion = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSaving(true)
    setError('')
    setNotice('')
    const form = new FormData(event.currentTarget)
    const formElement = event.currentTarget
    const payload = {
      prompt: String(form.get('prompt') ?? ''),
      subject: String(form.get('subject') ?? ''),
      difficulty: String(form.get('difficulty') ?? 'medium'),
      examId: String(form.get('examId') ?? '') || null,
      choices: [0, 1, 2, 3].map((index) => String(form.get(`choice-${index}`) ?? '')),
      correctIndex: Number(form.get('correctIndex') ?? 0),
    }
    try {
      const response = await fetch('/api/admin/questions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(payload),
      })
      const body = await readBody<{ question?: AdminQuestion; message?: unknown }>(response)
      if (!response.ok || !body.question) throw new Error(messageFrom(body, ar ? 'تعذّر حفظ السؤال.' : 'Could not save question.'))
      const createdQuestion = body.question
      if (!createdQuestion) throw new Error(ar ? 'تعذّر حفظ السؤال.' : 'Could not save question.')
      setQuestions((current) => [createdQuestion, ...current])
      formElement.reset()
      setNotice(ar ? 'تم حفظ السؤال في قاعدة البيانات.' : 'Question saved to the database.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : (ar ? 'تعذّر حفظ السؤال.' : 'Could not save question.'))
    } finally {
      setSaving(false)
    }
  }

  const deleteQuestion = async (id: string) => {
    setError('')
    setNotice('')
    try {
      const response = await fetch(`/api/admin/questions/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        credentials: 'same-origin',
      })
      const body = await readBody<{ message?: unknown }>(response)
      if (!response.ok) throw new Error(messageFrom(body, ar ? 'تعذّر حذف السؤال.' : 'Could not delete question.'))
      setQuestions((current) => current.filter((question) => question.id !== id))
      setNotice(ar ? 'تم حذف السؤال.' : 'Question deleted.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : (ar ? 'تعذّر حذف السؤال.' : 'Could not delete question.'))
    }
  }

  if (!user) {
    return (
      <section className="app-page">
        <div className="page-card access-card">
          <h1>{ar ? 'لوحة المؤسس' : 'Founder console'}</h1>
          <p>{ar ? 'سجّل الدخول بحساب المؤسس الموثّق.' : 'Sign in with the verified founder account.'}</p>
          <button className="button button-primary" onClick={onLogin}>{ar ? 'تسجيل الدخول' : 'Log in'}</button>
        </div>
      </section>
    )
  }

  if (user.role === 'PLAYER' || !sectionAllowed) {
    return (
      <section className="app-page">
        <div className="page-card access-card">
          <h1>{ar ? 'غير مصرح' : 'Access denied'}</h1>
          <p>{ar ? 'لوحة الإدارة متاحة للأدمن والمؤسس فقط.' : 'The admin console is restricted to admins and founders.'}</p>
        </div>
      </section>
    )
  }

  return (
    <section className="app-page admin-console">
      <header className="page-heading">
        <span className="page-kicker">{ar ? 'قاعدة البيانات وإدارة الساحة' : 'DATABASE & ARENA ADMINISTRATION'}</span>
        <h1>{isOverview ? (ar ? 'لوحة الإدارة' : 'Admin console') : (ar ? activeSection?.ar : activeSection?.en)}</h1>
        <p>{isOverview
          ? (ar
            ? 'إدارة الحسابات والامتحانات والمحادثات وردود المساعد ومحتوى المنهج. التغييرات الحساسة تُسجّل على الخادم.'
            : 'Manage accounts, exams, conversations, tutor responses, and course materials. Sensitive changes are audited on the server.')
          : (ar ? `إدارة ${activeSection?.ar} ومراجعة بياناتها.` : `Manage ${activeSection?.en} and review its records.`)}</p>
        {isOverview && designAccessGranted && (
          <a
            className="button button-primary admin-design-launch"
            href="/admin/design"
            onClick={(event) => {
              event.preventDefault()
              navigateAdmin('/admin/design')
            }}
          >
            {ar ? 'تعديل تصميم الموقع' : 'Edit site design'} <span aria-hidden="true">↗</span>
          </a>
        )}
        {!isOverview && (
          <button className="button button-outline admin-back-button" type="button" onClick={() => navigateAdmin('/admin')}>
            <span aria-hidden="true">{ar ? '→' : '←'}</span> {ar ? 'العودة إلى لوحة الإدارة' : 'Back to admin'}
          </button>
        )}
      </header>
      <div className="admin-summary-grid" style={{ display: isOverview ? 'grid' : 'none' }}>
        <article><strong>{accounts.length}</strong><span>{ar ? 'حسابًا مسجلًا' : 'accounts'}</span></article>
        <article><strong>{questions.length}</strong><span>{ar ? 'سؤالًا' : 'questions'}</span></article>
        <article><strong>{exams.length}</strong><span>{ar ? 'امتحانًا' : 'exams'}</span></article>
        <article><strong>{chatEntries.length}</strong><span>{ar ? 'رسالة للمراجعة' : 'chat entries'}</span></article>
        <article><strong>{aiInteractions.length}</strong><span>{ar ? 'ردًا للمراجعة' : 'tutor replies'}</span></article>
        <article><strong>{materials.length}</strong><span>{ar ? 'مادة تعليمية' : 'materials'}</span></article>
      </div>
      {isOverview && (
        <div className="admin-overview-grid">
          {availableSections.filter((section) => section.key !== 'design' || designAccessGranted).map((section) => (
            <article className="admin-overview-card" key={section.key}>
              <div className="admin-overview-card-heading">
                <h2>{ar ? section.ar : section.en}</h2>
                <span>{sectionCounts[section.key] ?? 0}</span>
              </div>
              <p>{ar ? section.descriptionAr : section.descriptionEn}</p>
              <a
                className="button button-outline"
                href={`/admin/${section.key}`}
                onClick={(event) => {
                  event.preventDefault()
                  navigateAdmin(`/admin/${section.key}`)
                }}
              >
                {ar ? 'فتح القسم' : 'Open section'} <span aria-hidden="true">{ar ? '←' : '→'}</span>
              </a>
            </article>
          ))}
        </div>
      )}
      <nav className="admin-shortcuts" aria-label={ar ? 'أقسام لوحة الإدارة' : 'Admin sections'}>
        {availableSections.filter((section) => section.key !== 'design' || designAccessGranted).map((section) => (
          <a
            className={`button button-outline${section.key === sectionKey ? ' active' : ''}`}
            href={`/admin/${section.key}`}
            key={section.key}
            aria-current={section.key === sectionKey ? 'page' : undefined}
            onClick={(event) => {
              event.preventDefault()
              navigateAdmin(`/admin/${section.key}`)
            }}
          >
            {ar ? section.ar : section.en}
          </a>
        ))}
      </nav>
      <div className="admin-global-feedback" aria-live="polite">
        {loading && <p>{ar ? 'جارٍ تحميل بيانات قاعدة البيانات...' : 'Loading database records...'}</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
        {notice && <p className="quiz-feedback" role="status">{notice}</p>}
        <button type="button" className="button button-outline" disabled={loading} onClick={() => setRefreshVersion((current) => current + 1)}>
          {ar ? 'تحديث البيانات' : 'Refresh data'}
        </button>
      </div>
      <div className="admin-layout" id="admin-questions" style={{ display: sectionKey === 'questions' ? 'grid' : 'none' }}>
        <form className="page-card question-form" onSubmit={(event) => void createQuestion(event)}>
          <h2>{ar ? 'إضافة سؤال إلى بنك الأسئلة' : 'Add a question'}</h2>
          <label>{ar ? 'الامتحان' : 'Exam'}
            <select name="examId" defaultValue="">
              <option value="">{ar ? 'بنك عام — غير مرتبط بامتحان' : 'General bank — no exam'}</option>
              {exams.map((exam) => (
                <option key={exam.id} value={exam.id}>{exam.title} · {exam.status === 'PUBLISHED' ? (ar ? 'منشور' : 'Published') : (ar ? 'مسودة' : 'Draft')}</option>
              ))}
            </select>
          </label>
          <label>{ar ? 'نص السؤال' : 'Question'}
            <textarea name="prompt" minLength={8} maxLength={500} required rows={3} />
          </label>
          <div className="admin-fields">
            <label>{ar ? 'المادة / الموضوع' : 'Subject'}
              <input name="subject" minLength={2} maxLength={80} required />
            </label>
            <label>{ar ? 'الصعوبة' : 'Difficulty'}
              <select name="difficulty" defaultValue="medium">
                <option value="easy">{ar ? 'سهل' : 'Easy'}</option>
                <option value="medium">{ar ? 'متوسط' : 'Medium'}</option>
                <option value="hard">{ar ? 'صعب' : 'Hard'}</option>
              </select>
            </label>
          </div>
          <div className="admin-choices">
            {[0, 1, 2, 3].map((index) => (
              <label key={index}>
                {ar ? `الاختيار ${index + 1}` : `Choice ${index + 1}`}
                <input name={`choice-${index}`} minLength={1} maxLength={240} required />
              </label>
            ))}
          </div>
          <label>{ar ? 'رقم الإجابة الصحيحة' : 'Correct answer'}
            <select name="correctIndex" defaultValue="0">
              {[0, 1, 2, 3].map((index) => (
                <option key={index} value={index}>{ar ? `الاختيار ${index + 1}` : `Choice ${index + 1}`}</option>
              ))}
            </select>
          </label>
          <button className="button button-primary" type="submit" disabled={saving}>
            {saving ? (ar ? 'جارٍ الحفظ...' : 'Saving...') : (ar ? 'حفظ السؤال' : 'Save question')}
          </button>
        </form>
        <section className="page-card question-list">
          <div className="list-heading">
            <h2>{ar ? 'الأسئلة المحفوظة' : 'Saved questions'}</h2>
            <span>{questions.length}</span>
          </div>
          {loading ? <p>{ar ? 'جارٍ التحميل...' : 'Loading...'}</p> : questions.length === 0 ? (
            <p className="empty-copy">{ar ? 'لا توجد أسئلة بعد. أضف أول سؤال يدويًا.' : 'No questions yet. Add the first one above.'}</p>
          ) : questions.map((question) => (
            <article className="question-row" key={question.id}>
              <div>
                <strong>{question.prompt}</strong>
                <small>{question.subject} · {question.difficulty}{question.examId ? ` · ${exams.find((exam) => exam.id === question.examId)?.title ?? ''}` : ''}</small>
                <small>{ar ? `الإجابة الصحيحة: ${question.choices[question.correctIndex]}` : `Correct: ${question.choices[question.correctIndex]}`}</small>
              </div>
              <button className="delete-question" type="button" onClick={() => void deleteQuestion(question.id)}>
                {ar ? 'حذف' : 'Delete'}
              </button>
            </article>
          ))}
        </section>
      </div>
      <div className="admin-panels" id="admin-exams" style={{ display: sectionKey === 'exams' ? 'grid' : 'none' }}>
        <form className="page-card admin-form-card" onSubmit={(event) => void createExam(event)}>
          <h2>{ar ? 'إنشاء امتحان' : 'Create an exam'}</h2>
          <p>{ar ? 'الامتحان يبدأ كمسودة. اربط به الأسئلة ثم انشره.' : 'Exams start as drafts. Assign questions, then publish.'}</p>
          <label>{ar ? 'اسم الامتحان' : 'Exam title'}
            <input name="exam-title" minLength={2} maxLength={120} required />
          </label>
          <label>{ar ? 'المادة' : 'Subject'}
            <input name="exam-subject" minLength={2} maxLength={80} required />
          </label>
          <label>{ar ? 'وصف أو تعليمات' : 'Description or instructions'}
            <textarea name="exam-description" maxLength={2000} rows={3} />
          </label>
          <label>{ar ? 'المدة بالدقائق' : 'Time limit in minutes'}
            <input name="exam-time" type="number" min={1} max={240} defaultValue={30} required />
          </label>
          <button className="button button-primary" type="submit">{ar ? 'حفظ كمسودة' : 'Save draft'}</button>
        </form>
        <section className="page-card admin-list-card">
          <div className="list-heading">
            <h2>{ar ? 'الامتحانات' : 'Exams'}</h2>
            <span>{exams.length}</span>
          </div>
          {exams.length === 0 ? <p className="empty-copy">{ar ? 'لا توجد امتحانات بعد.' : 'No exams yet.'}</p> : exams.map((exam) => (
            <article className="admin-record" key={exam.id}>
              <div>
                <strong>{exam.title}</strong>
                <small>{exam.subject} · {Math.round(exam.timeLimitSeconds / 60)} {ar ? 'دقيقة' : 'min'} · {exam.questionCount} {ar ? 'سؤال' : 'questions'}</small>
                {exam.description && <p>{exam.description}</p>}
                <span className={`admin-status ${exam.status === 'PUBLISHED' ? 'published' : ''}`}>
                  {exam.status === 'PUBLISHED' ? (ar ? 'منشور' : 'Published') : (ar ? 'مسودة' : 'Draft')}
                </span>
              </div>
              <div className="admin-record-actions">
                <button className="button button-outline" type="button" onClick={() => void setExamStatus(exam, exam.status === 'PUBLISHED' ? 'DRAFT' : 'PUBLISHED')}>
                  {exam.status === 'PUBLISHED' ? (ar ? 'إلغاء النشر' : 'Unpublish') : (ar ? 'نشر' : 'Publish')}
                </button>
                <button className="delete-question" type="button" disabled={exam.questionCount > 0} title={exam.questionCount > 0 ? (ar ? 'احذف الأسئلة المرتبطة أولًا' : 'Remove linked questions first') : undefined} onClick={() => void deleteExam(exam)}>
                  {ar ? 'حذف' : 'Delete'}
                </button>
              </div>
            </article>
          ))}
        </section>
      </div>
      <div className="admin-account-management" style={{ display: sectionKey === 'accounts' ? 'grid' : 'none' }}>
        <section className="page-card admin-database-section">
          <div className="list-heading admin-accounts-heading">
            <div>
              <span className="page-kicker">{ar ? 'قاعدة بيانات الأعضاء' : 'MEMBER DATABASE'}</span>
              <h2>{ar ? 'الحسابات المسجلة' : 'Registered accounts'}</h2>
            </div>
            <span>{visibleAccounts.length} / {accounts.length}</span>
          </div>
          <label className="admin-account-search">
            <span>{ar ? 'ابحث بالاسم أو البريد الإلكتروني' : 'Search by name or email'}</span>
            <input
              type="search"
              value={accountSearch}
              onChange={(event) => setAccountSearch(event.target.value)}
              placeholder={ar ? 'اسم الحساب أو بريده' : 'Account name or email'}
            />
          </label>
          <div className="admin-account-table-scroll" role="region" tabIndex={0} aria-label={ar ? 'جدول الحسابات المسجلة' : 'Registered accounts table'}>
            {visibleAccounts.length === 0 ? (
              <p className="empty-copy">{ar ? 'لا توجد حسابات تطابق البحث.' : 'No accounts match your search.'}</p>
            ) : (
              <table className="admin-account-table">
                <thead>
                  <tr>
                    <th scope="col">{ar ? 'الحساب' : 'Account'}</th>
                    <th scope="col">{ar ? 'النوع والحالة' : 'Role & status'}</th>
                    <th scope="col">{ar ? 'النقاط' : 'Points'}</th>
                    <th scope="col">{ar ? 'التارجت' : 'Target'}</th>
                    <th scope="col">{ar ? 'فوز / خسارة' : 'Wins / losses'}</th>
                    <th scope="col">{ar ? 'تاريخ التسجيل' : 'Joined'}</th>
                    <th scope="col">{ar ? 'إدارة الحساب' : 'Account tools'}</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleAccounts.map((account) => (
                    <tr key={account.id}>
                      <td className="admin-database-identity">
                        <strong>{account.displayName}</strong>
                        <small className="admin-account-email" dir="ltr">{account.email}</small>
                      </td>
                      <td>
                        <span
                          className={`admin-database-status ${account.status === 'DELETED' || Boolean(account.suspendedUntil && account.suspendedUntil > new Date().toISOString()) ? 'is-disabled' : account.isOnline ? 'is-active' : 'is-offline'}`}
                          title={account.status === 'ACTIVE'
                            ? (ar ? 'نشط إذا كان آخر نشاط خلال الدقيقتين الماضيتين.' : 'Online when last active within the past two minutes.')
                            : undefined}
                        >
                          {account.status === 'DELETED'
                            ? (ar ? 'معطّل' : 'Disabled')
                            : account.suspendedUntil && account.suspendedUntil > new Date().toISOString()
                              ? (ar ? 'موقوف مؤقتًا' : 'Suspended')
                            : account.isOnline
                              ? (ar ? 'نشط الآن' : 'Online now')
                              : (ar ? 'غير متصل' : 'Offline')}
                        </span>
                        <small className="admin-database-role">{roleLabels[account.role][language]}</small>
                        {account.status === 'ACTIVE'
                          && account.id !== user.id
                          && !account.isPrimaryFounder
                          && canManageRole(user.role, account.role)
                          && assignableRoles.some((role) => canAssignRole(user.role, role))
                          && (
                          <select
                            className="admin-role-select"
                            aria-label={ar ? `رتبة ${account.displayName}` : `${account.displayName} role`}
                            value={account.role}
                            disabled={mutatingAccountId === account.id}
                            onChange={(event) => {
                              const role = event.target.value as Exclude<UserRole, 'FOUNDER'>
                              if (assignableRoles.includes(role) && canAssignRole(user.role, role)) void updateAccountRole(account, role)
                            }}
                          >
                            {!assignableRoles.includes(account.role as Exclude<UserRole, 'FOUNDER'>) && (
                              <option value={account.role}>{roleLabels[account.role][language]}</option>
                            )}
                            {assignableRoles
                              .filter((role) => canAssignRole(user.role, role))
                              .map((role) => <option value={role} key={role}>{roleLabels[role][language]}</option>)}
                          </select>
                        )}
                      </td>
                      <td className="admin-database-number">{account.points.toLocaleString(ar ? 'ar-EG' : 'en-US')}</td>
                      <td>
                        {account.status === 'ACTIVE' && canManagePoints ? (
                          <form className="admin-table-target" onSubmit={(event) => { event.preventDefault(); void updateTarget(account.id) }}>
                            <input
                              aria-label={ar ? `هدف نقاط ${account.displayName}` : `${account.displayName} points target`}
                              type="number"
                              min={0}
                              max={100000000}
                              value={targetDrafts[account.id] ?? String(account.targetPoints)}
                              onChange={(event) => setTargetDrafts((current) => ({ ...current, [account.id]: event.target.value }))}
                            />
                            <button className="button button-outline" type="submit">{ar ? 'حفظ' : 'Save'}</button>
                          </form>
                        ) : account.targetPoints.toLocaleString(ar ? 'ar-EG' : 'en-US')}
                      </td>
                      <td className="admin-database-number">{account.wins} / {account.losses}</td>
                      <td><time dateTime={account.createdAt}>{new Date(account.createdAt).toLocaleDateString(ar ? 'ar-EG' : 'en-US')}</time></td>
                      <td className="admin-database-tools">
                        <div className="admin-account-quick-actions">
                          {canRestoreAccounts && account.status === 'DELETED' && account.id !== user.id && !account.isPrimaryFounder && (
                            <button
                              className="button button-outline admin-restore-button"
                              type="button"
                              disabled={mutatingAccountId === account.id}
                              onClick={() => void restoreAccount(account)}
                            >
                              {mutatingAccountId === account.id ? (ar ? 'جارٍ التحديث...' : 'Updating...') : (ar ? 'فك التعطيل' : 'Reactivate account')}
                            </button>
                          )}
                          {canPermanentlyDeleteAccounts && account.id !== user.id && !account.isPrimaryFounder && (
                            <form
                              className="admin-permanent-delete"
                              onSubmit={(event) => {
                                event.preventDefault()
                                void permanentlyDeleteAccount(account)
                              }}
                            >
                              <input
                                aria-label={ar ? `سبب الحذف النهائي لحساب ${account.displayName}` : `Reason for permanently deleting ${account.displayName}`}
                                placeholder={ar ? 'سبب الحذف النهائي' : 'Reason for permanent deletion'}
                                minLength={8}
                                maxLength={500}
                                value={permanentDeleteReasons[account.id] ?? ''}
                                onChange={(event) => setPermanentDeleteReasons((current) => ({ ...current, [account.id]: event.target.value }))}
                              />
                              <button className="delete-question permanent-delete-button" type="submit" disabled={mutatingAccountId === account.id}>
                                {mutatingAccountId === account.id ? (ar ? 'جارٍ الحذف...' : 'Deleting...') : (ar ? 'حذف نهائي' : 'Delete permanently')}
                              </button>
                            </form>
                          )}
                        </div>
                        <details className="admin-account-details">
                          <summary>{ar ? `ملاحظات وإجراءات (${account.notes.length}) · إنذارات ${account.warningCount}` : `Notes & actions (${account.notes.length}) · ${account.warningCount} warnings`}</summary>
                          {account.notes.length > 0 && (
                            <div className="admin-notes">
                              <strong>{ar ? 'ملاحظات الإدارة' : 'Admin notes'}</strong>
                              {account.notes.map((note) => (
                                <p key={note.id}>{note.note}<small>{note.authorName} · {new Date(note.createdAt).toLocaleString(ar ? 'ar-EG' : 'en-US')}</small></p>
                              ))}
                            </div>
                          )}
                          {canManageAccounts && account.status === 'ACTIVE' && (
                            <form className="admin-note-form" onSubmit={(event) => { event.preventDefault(); void addAccountNote(account.id) }}>
                              <textarea
                                aria-label={ar ? `ملاحظة عن ${account.displayName}` : `Note about ${account.displayName}`}
                                placeholder={ar ? 'أضف ملاحظة إدارية...' : 'Add an administrative note...'}
                                minLength={2}
                                maxLength={1000}
                                value={noteDrafts[account.id] ?? ''}
                                onChange={(event) => setNoteDrafts((current) => ({ ...current, [account.id]: event.target.value }))}
                              />
                              <button className="button button-outline" type="submit">{ar ? 'حفظ الملاحظة' : 'Save note'}</button>
                            </form>
                          )}
                          {account.status === 'DELETED' && account.deletionReason && (
                            <small>{ar ? `سبب التعطيل: ${account.deletionReason}` : `Deactivation reason: ${account.deletionReason}`}</small>
                          )}
                          {account.suspendedUntil && account.suspendedUntil > new Date().toISOString() && (
                            <small>{ar ? `الإيقاف المؤقت حتى: ${new Date(account.suspendedUntil).toLocaleString('ar-EG')}` : `Suspended until: ${new Date(account.suspendedUntil).toLocaleString('en-US')}`}</small>
                          )}
                          {account.moderationActions.length > 0 && (
                            <div className="admin-notes">
                              <strong>{ar ? 'سجل الإنذارات والإيقاف' : 'Warnings and suspensions'}</strong>
                              {account.moderationActions.map((action) => (
                                <p key={action.id}>
                                  {action.action === 'WARNING'
                                    ? (ar ? 'إنذار' : 'Warning')
                                    : action.action === 'SUSPENSION'
                                      ? (ar ? 'إيقاف مؤقت' : 'Suspension')
                                      : (ar ? 'رفع إيقاف' : 'Suspension lifted')}
                                  : {action.reason}
                                  <small>
                                    {action.actorName} · {new Date(action.createdAt).toLocaleString(ar ? 'ar-EG' : 'en-US')}
                                    {action.expiresAt ? ` · ${ar ? 'ينتهي' : 'until'} ${new Date(action.expiresAt).toLocaleString(ar ? 'ar-EG' : 'en-US')}` : ''}
                                  </small>
                                </p>
                              ))}
                            </div>
                          )}
                          {account.status === 'ACTIVE'
                            && account.id !== user.id
                            && !account.isPrimaryFounder
                            && canManageRole(user.role, account.role)
                            && canWarnAccounts && (
                            <form className="admin-note-form" onSubmit={(event) => void moderateAccount(event, account, 'warning')}>
                              <textarea
                                aria-label={ar ? `سبب إنذار ${account.displayName}` : `Warning reason for ${account.displayName}`}
                                placeholder={ar ? 'سبب الإنذار (8 أحرف على الأقل)' : 'Warning reason (8+ characters)'}
                                minLength={8}
                                maxLength={500}
                                value={warningDrafts[account.id] ?? ''}
                                onChange={(event) => setWarningDrafts((current) => ({ ...current, [account.id]: event.target.value }))}
                              />
                              <button className="button button-outline" type="submit" disabled={mutatingAccountId === account.id}>
                                {ar ? 'تسجيل إنذار' : 'Record warning'}
                              </button>
                            </form>
                          )}
                          {account.status === 'ACTIVE'
                            && account.id !== user.id
                            && !account.isPrimaryFounder
                            && canManageRole(user.role, account.role)
                            && canSuspendAccounts && (
                            account.suspendedUntil && account.suspendedUntil > new Date().toISOString() ? (
                              <button className="button button-outline" type="button" disabled={mutatingAccountId === account.id} onClick={() => void liftSuspension(account)}>
                                {ar ? 'رفع الإيقاف المؤقت' : 'Lift suspension'}
                              </button>
                            ) : (
                              <form className="admin-note-form" onSubmit={(event) => void moderateAccount(event, account, 'suspension')}>
                                <textarea
                                  aria-label={ar ? `سبب إيقاف ${account.displayName}` : `Suspension reason for ${account.displayName}`}
                                  placeholder={ar ? 'سبب الإيقاف (8 أحرف على الأقل)' : 'Suspension reason (8+ characters)'}
                                  minLength={8}
                                  maxLength={500}
                                  value={suspensionDrafts[account.id] ?? ''}
                                  onChange={(event) => setSuspensionDrafts((current) => ({ ...current, [account.id]: event.target.value }))}
                                />
                                <label>
                                  {ar ? 'مدة الإيقاف بالساعات (1–720)' : 'Suspension duration in hours (1–720)'}
                                  <input
                                    type="number"
                                    min={1}
                                    max={720}
                                    value={suspensionHoursDrafts[account.id] ?? '24'}
                                    onChange={(event) => setSuspensionHoursDrafts((current) => ({ ...current, [account.id]: event.target.value }))}
                                  />
                                </label>
                                <button className="button button-outline" type="submit" disabled={mutatingAccountId === account.id}>
                                  {ar ? 'إيقاف مؤقت' : 'Suspend temporarily'}
                                </button>
                              </form>
                            )
                          )}
                          {canRemoveAccounts && account.status === 'ACTIVE' && account.id !== user.id && !account.isPrimaryFounder && (
                            <div className="account-removal">
                              <input
                                aria-label={ar ? `سبب إزالة ${account.displayName}` : `Reason to remove ${account.displayName}`}
                                placeholder={ar ? 'سبب التعطيل' : 'Reason for disabling'}
                                minLength={8}
                                maxLength={500}
                                value={removalReasons[account.id] ?? ''}
                                onChange={(event) => setRemovalReasons((current) => ({ ...current, [account.id]: event.target.value }))}
                              />
                              <button className="button button-outline" type="button" disabled={mutatingAccountId === account.id} onClick={() => void removeAccount(account.id)}>
                                {mutatingAccountId === account.id ? (ar ? 'جارٍ التحديث...' : 'Updating...') : (ar ? 'تعطيل' : 'Disable')}
                              </button>
                            </div>
                          )}
                        </details>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>
      </div>
      <section className="page-card audit-card" id="admin-audit" style={{ display: sectionKey === 'audit' ? 'block' : 'none' }}>
          <div className="list-heading">
            <h2>{ar ? 'سجل الإدارة' : 'Admin audit'}</h2>
            <span>{auditEntries.length}</span>
          </div>
          {auditEntries.length === 0 ? (
            <p className="empty-copy">{ar ? 'لا توجد عمليات إدارية مسجلة.' : 'No administrative actions recorded.'}</p>
          ) : auditEntries.map((entry) => (
            <article className="audit-row" key={entry.id}>
              <strong>{entry.action}</strong>
              <small>{entry.actorName}{entry.targetName ? ` → ${entry.targetName}` : ''}</small>
              <p>{entry.reason}</p>
              <time dateTime={entry.createdAt}>{new Date(entry.createdAt).toLocaleString(ar ? 'ar-EG' : 'en-US')}</time>
              {canManageAudit && <button
                type="button"
                className="review-delete-button"
                disabled={mutatingReviewId === entry.id}
                onClick={() => void deleteReviewedRecord('audit', entry.id)}
              >
                {mutatingReviewId === entry.id ? (ar ? 'جارٍ الحذف...' : 'Deleting...') : (ar ? 'تمت المراجعة — حذف السجل' : 'Reviewed — delete entry')}
              </button>}
            </article>
          ))}
        </section>
      <section className="page-card admin-monitor-section" id="admin-chat" style={{ display: sectionKey === 'chat' ? 'block' : 'none' }}>
        <div className="list-heading">
          <div>
            <span className="page-kicker">{ar ? 'مراجعة المحتوى' : 'MODERATION'}</span>
            <h2>{ar ? 'إشراف الدردشة العامة' : 'Public chat moderation'}</h2>
          </div>
          <span>{chatEntries.length}</span>
        </div>
        {chatEntries.length === 0 ? <p className="empty-copy">{ar ? 'لا توجد رسائل محفوظة.' : 'No saved messages.'}</p> : chatEntries.map((message) => (
          <article className={`admin-chat-record ${message.deleted ? 'is-deleted' : ''}`} key={message.id}>
            <div className="admin-record-meta">
              <strong>{message.senderName}</strong>
              <small>{message.senderEmail} · {new Date(message.createdAt).toLocaleString(ar ? 'ar-EG' : 'en-US')}</small>
            </div>
            <p>{message.deleted ? (ar ? 'أزيلت الرسالة' : 'Message removed') : message.content}</p>
            {message.deleted ? (
              message.deletionReason && <small>{ar ? `السبب: ${message.deletionReason}` : `Reason: ${message.deletionReason}`}</small>
            ) : (
              canDeleteChat && <div className="admin-record-actions">
                <input
                  aria-label={ar ? `سبب حذف رسالة ${message.senderName}` : `Reason for removing ${message.senderName}'s message`}
                  placeholder={ar ? 'سبب الإشراف (8 أحرف على الأقل)' : 'Moderation reason (8+ characters)'}
                  minLength={8}
                  maxLength={500}
                  value={chatRemovalReasons[message.id] ?? ''}
                  onChange={(event) => setChatRemovalReasons((current) => ({ ...current, [message.id]: event.target.value }))}
                />
                <button className="delete-question" type="button" onClick={() => void removeChatMessage(message.id)}>{ar ? 'إزالة الرسالة' : 'Remove message'}</button>
              </div>
            )}
            {canDeleteChat && <button
              type="button"
              className="review-delete-button"
              disabled={mutatingReviewId === message.id}
              onClick={() => void deleteReviewedRecord('chat', message.id)}
            >
              {mutatingReviewId === message.id ? (ar ? 'جارٍ الحذف...' : 'Deleting...') : (ar ? 'تمت المراجعة — حذف نهائي' : 'Reviewed — permanently delete')}
            </button>}
          </article>
        ))}
      </section>

      <section className="page-card admin-monitor-section" id="admin-reports" style={{ display: sectionKey === 'reports' ? 'block' : 'none' }}>
        <div className="list-heading">
          <div>
            <span className="page-kicker">{ar ? 'متابعة المجتمع' : 'COMMUNITY REVIEW'}</span>
            <h2>{ar ? 'بلاغات رسائل الدردشة' : 'Chat message reports'}</h2>
          </div>
          <span>{reports.filter((report) => report.status === 'OPEN').length} / {reports.length}</span>
        </div>
        {reports.length === 0 ? <p className="empty-copy">{ar ? 'لا توجد بلاغات بعد.' : 'No reports have been submitted.'}</p> : reports.map((report) => (
          <article className="admin-chat-record" key={report.id}>
            <div className="admin-record-meta">
              <strong>{report.senderName}</strong>
              <small>{ar ? `أبلغ بواسطة ${report.reporterName}` : `Reported by ${report.reporterName}`} · {new Date(report.createdAt).toLocaleString(ar ? 'ar-EG' : 'en-US')}</small>
            </div>
            <p>{report.messageContent}</p>
            {report.attachment?.kind === 'image' && <a className="admin-material-link" href={report.attachment.url} target="_blank" rel="noreferrer">{ar ? 'عرض الصورة المبلّغ عنها' : `View reported image: ${report.attachment.name}`}</a>}
            {report.attachment?.kind === 'audio' && <audio className="public-chat-audio" controls preload="metadata" src={report.attachment.url}>{ar ? 'المتصفح لا يدعم تشغيل الصوت.' : 'Your browser does not support audio playback.'}</audio>}
            <small>{ar ? `سبب البلاغ: ${report.reason}` : `Report reason: ${report.reason}`}</small>
            <span className={`admin-status ${report.status !== 'OPEN' ? 'published' : ''}`}>
              {report.status === 'OPEN' ? (ar ? 'مفتوح' : 'Open') : report.status === 'RESOLVED' ? (ar ? 'تمت المعالجة' : 'Resolved') : (ar ? 'مرفوض' : 'Dismissed')}
            </span>
            {canManageReports && report.status === 'OPEN' && (
              <div className="admin-record-actions">
                <button className="button button-outline" type="button" disabled={mutatingReviewId === report.id} onClick={() => void reviewReport(report, 'RESOLVED')}>
                  {ar ? 'تمت المعالجة' : 'Resolve report'}
                </button>
                <button className="button button-outline" type="button" disabled={mutatingReviewId === report.id} onClick={() => void reviewReport(report, 'DISMISSED')}>
                  {ar ? 'رفض البلاغ' : 'Dismiss report'}
                </button>
              </div>
            )}
          </article>
        ))}
      </section>

      <section className="page-card admin-monitor-section" id="admin-ai" style={{ display: sectionKey === 'ai' ? 'block' : 'none' }}>
        <div className="list-heading">
          <div>
            <span className="page-kicker">{ar ? 'سجل المعلّم' : 'TUTOR LOG'}</span>
            <h2>{ar ? 'متابعة أسئلة وردود الذكاء الاصطناعي' : 'Tutor questions and responses'}</h2>
          </div>
          <span>{aiInteractions.length}</span>
        </div>
        <p className="admin-privacy-note">{ar
          ? 'يُحفظ السؤال الأخير والرد فقط للمراجعة الإدارية؛ لا يُحفظ سجل المحادثة كاملًا أو عنوان IP.'
          : 'Only the latest question and reply are retained for admin review; full chat history and IP addresses are not stored.'}</p>
        {aiInteractions.length === 0 ? <p className="empty-copy">{ar ? 'لا توجد ردود مسجلة بعد.' : 'No tutor responses have been recorded yet.'}</p> : aiInteractions.map((interaction) => (
          <details className="admin-ai-record" key={interaction.id}>
            <summary>
              <span>{interaction.question}</span>
              <small>{interaction.userName}{interaction.userEmail ? ` · ${interaction.userEmail}` : ''} · {interaction.mode === 'ai' ? 'AI' : (ar ? 'محلي' : 'Local')} · {new Date(interaction.createdAt).toLocaleString(ar ? 'ar-EG' : 'en-US')}</small>
            </summary>
            <p>{interaction.response}</p>
            {canManageAi && <button
              type="button"
              className="review-delete-button"
              disabled={mutatingReviewId === interaction.id}
              onClick={() => void deleteReviewedRecord('ai', interaction.id)}
            >
              {mutatingReviewId === interaction.id ? (ar ? 'جارٍ الحذف...' : 'Deleting...') : (ar ? 'تمت المراجعة — حذف نهائي' : 'Reviewed — permanently delete')}
            </button>}
          </details>
        ))}
      </section>

      <section className="page-card site-design-admin-card" style={{ display: sectionKey === 'design' ? 'block' : 'none' }}>
        <span className="page-kicker">{ar ? 'للمؤسسين فقط' : 'FOUNDERS ONLY'}</span>
        <h2>{ar ? 'محرر تصميم كل صفحات الموقع' : 'Site-wide design editor'}</h2>
        <p>{ar
          ? 'عدّل ألوان الموقع والأزرار، ثم اختر أي عنصر لضبط ألوانه وخطه ومحاذاته وحجمه وإطاره ومسافاته وموضعه. التغييرات معاينة خاصة ولا تُنشر للزوار إلا بعد ضغط زر النشر.'
          : 'Edit site and button colors, then select an element to adjust its colors, typography, alignment, size, borders, spacing, and position. Changes stay private until you publish them.'}</p>
        <p className="design-editor-route">{ar ? 'مسار الصفحة: /admin/design' : 'Page path: /admin/design'}</p>
        {checkingDesignAccess && <p>{ar ? 'جارٍ التحقق من صلاحية المؤسس...' : 'Checking founder permissions...'}</p>}
        {designAccessError && <p className="form-error" role="alert">{designAccessError}</p>}
        {designAccessGranted && (
          <button type="button" className="button button-primary" onClick={onStartSiteDesign}>
            {ar ? 'بدء تخصيص صفحات الموقع' : 'Start customizing site pages'}
          </button>
        )}
      </section>

      <div className="admin-panels" id="admin-materials" style={{ display: sectionKey === 'materials' ? 'grid' : 'none' }}>
        <form className="page-card admin-form-card" onSubmit={(event) => void createMaterial(event)}>
          <h2>{ar ? 'إضافة محتوى المنهج' : 'Add course material'}</h2>
          <p>{ar ? 'ارفع كتاب PDF أو صورة أو فيديو، أو أضف رابطًا خارجيًا. لا تُتاح المادة للطلاب إلا بعد نشرها.' : 'Upload a PDF, image, or video, or add an external link. Materials stay private until published.'}</p>
          <label>{ar ? 'العنوان' : 'Title'}
            <input name="material-title" minLength={2} maxLength={160} required />
          </label>
          <label>{ar ? 'المادة / الموضوع' : 'Subject'}
            <input name="material-subject" minLength={2} maxLength={100} required />
          </label>
          <label>{ar ? 'نوع المحتوى' : 'Content type'}
            <select name="material-type" defaultValue="lesson">
              <option value="book">{ar ? 'كتاب منهج' : 'Course book'}</option>
              <option value="lesson">{ar ? 'درس' : 'Lesson'}</option>
              <option value="explanation">{ar ? 'شرح' : 'Explanation'}</option>
              <option value="image">{ar ? 'صورة' : 'Image'}</option>
              <option value="video">{ar ? 'فيديو' : 'Video'}</option>
            </select>
          </label>
          <label>{ar ? 'وصف أو شرح مختصر' : 'Description'}
            <textarea name="material-description" maxLength={4000} rows={3} />
          </label>
          <label>{ar ? 'رابط خارجي اختياري' : 'Optional external URL'}
            <input name="material-url" type="url" maxLength={2000} placeholder="https://" />
          </label>
          <label>{ar ? 'ملف (PDF / صورة / فيديو، حتى 50 ميجابايت)' : 'File (PDF / image / video, up to 50 MB)'}
            <input name="material-file" type="file" accept=".pdf,image/jpeg,image/png,image/webp,video/mp4,video/webm" />
          </label>
          <button className="button button-primary" type="submit">{ar ? 'حفظ المحتوى' : 'Save material'}</button>
        </form>

        <section className="page-card admin-list-card">
          <div className="list-heading">
            <h2>{ar ? 'مكتبة المنهج' : 'Course library'}</h2>
            <span>{materials.length}</span>
          </div>
          {materials.length === 0 ? <p className="empty-copy">{ar ? 'لا توجد كتب أو دروس مضافة بعد.' : 'No books or lessons added yet.'}</p> : materials.map((material) => (
            <article className="admin-record" key={material.id}>
              <div>
                <strong>{material.title}</strong>
                <small>{material.subject} · {material.contentType} · {material.fileMime ?? (material.externalUrl ? (ar ? 'رابط خارجي' : 'External link') : (ar ? 'بلا ملف' : 'No file'))}</small>
                {material.description && <p>{material.description}</p>}
                <span className={`admin-status ${material.published ? 'published' : ''}`}>
                  {material.published ? (ar ? 'منشور' : 'Published') : (ar ? 'مسودة' : 'Draft')}
                </span>
                {material.published && material.fileUrl && <a className="admin-material-link" href={material.fileUrl} target="_blank" rel="noreferrer">{ar ? 'فتح الملف' : 'Open file'}</a>}
                {material.published && material.externalUrl && <a className="admin-material-link" href={material.externalUrl} target="_blank" rel="noreferrer">{ar ? 'فتح الرابط' : 'Open link'}</a>}
              </div>
              <div className="admin-record-actions">
                {!material.fileUrl && (
                  <div className="admin-upload-control">
                    <input type="file" aria-label={ar ? `ملف ${material.title}` : `File for ${material.title}`} accept=".pdf,image/jpeg,image/png,image/webp,video/mp4,video/webm" onChange={(event) => setMaterialFiles((current) => ({ ...current, [material.id]: event.target.files?.[0] }))} />
                    <button className="button button-outline" type="button" disabled={!materialFiles[material.id]} onClick={() => void uploadSelectedMaterial(material.id)}>{ar ? 'رفع الملف' : 'Upload file'}</button>
                  </div>
                )}
                <button className="button button-outline" type="button" disabled={!material.fileUrl && !material.externalUrl} onClick={() => void publishMaterial(material, !material.published)}>
                  {material.published ? (ar ? 'إلغاء النشر' : 'Unpublish') : (ar ? 'نشر' : 'Publish')}
                </button>
                <button className="delete-question" type="button" onClick={() => void deleteMaterial(material)}>{ar ? 'حذف' : 'Delete'}</button>
              </div>
            </article>
          ))}
        </section>
      </div>
    </section>
  )
}

function DuelPage({ language, user, onLogin }: PageProps) {
  const ar = language === 'ar'
  const userId = user?.id
  const [queue, setQueue] = useState<'idle' | 'waiting' | 'matched'>('idle')
  const [matchId, setMatchId] = useState('')
  const [duel, setDuel] = useState<DuelState | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [feedback, setFeedback] = useState('')

  useEffect(() => {
    if (queue !== 'waiting' || !userId) return
    let active = true
    const pollQueue = async () => {
      try {
        const response = await fetch('/api/matches/queue', { credentials: 'same-origin' })
        if (!response.ok) throw new Error(ar ? 'تعذّر تحديث حالة البحث عن خصم.' : 'Could not refresh matchmaking status.')
        const body = await readBody<{ status: 'waiting' | 'matched' | 'idle'; matchId?: string }>(response)
        if (active && body.status === 'matched' && body.matchId) {
          setMatchId(body.matchId)
          setQueue('matched')
        }
      } catch {
        if (active) setError(ar ? 'تعذّر تحديث حالة البحث عن خصم.' : 'Could not refresh matchmaking status.')
      }
    }
    void pollQueue()
    const timer = window.setInterval(() => void pollQueue(), 1500)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [queue, userId, ar])

  useEffect(() => {
    if (queue !== 'matched' || !matchId) return
    let active = true
    const pollMatch = async () => {
      try {
        const response = await fetch(`/api/matches/${encodeURIComponent(matchId)}`, { credentials: 'same-origin' })
        const body = await readBody<DuelState & { message?: unknown }>(response)
        if (!response.ok) throw new Error(messageFrom(body, ar ? 'تعذّر تحميل المواجهة.' : 'Could not load the match.'))
        if (active) {
          setDuel(body)
          if (body.status === 'COMPLETED') setBusy(false)
        }
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : (ar ? 'تعذّر تحميل المواجهة.' : 'Could not load the match.'))
      }
    }
    void pollMatch()
    const timer = window.setInterval(() => void pollMatch(), 1200)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [queue, matchId, ar])

  const joinQueue = async () => {
    if (!user) {
      onLogin()
      return
    }
    setBusy(true)
    setError('')
    setFeedback('')
    try {
      const response = await fetch('/api/matches/queue', {
        method: 'POST',
        credentials: 'same-origin',
      })
      const body = await readBody<{ status?: 'waiting' | 'matched'; matchId?: string; message?: unknown }>(response)
      if (!response.ok || !body.status) throw new Error(messageFrom(body, ar ? 'تعذّر دخول طابور المواجهات.' : 'Could not join matchmaking.'))
      setQueue(body.status)
      if (body.matchId) setMatchId(body.matchId)
      setDuel(null)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : (ar ? 'تعذّر دخول طابور المواجهات.' : 'Could not join matchmaking.'))
    } finally {
      setBusy(false)
    }
  }

  const leaveQueue = async () => {
    setBusy(true)
    try {
      const response = await fetch('/api/matches/queue', {
        method: 'DELETE',
        credentials: 'same-origin',
      })
      if (!response.ok) {
        const body = await readBody<{ message?: unknown }>(response)
        throw new Error(messageFrom(body, ar ? 'تعذّر مغادرة الطابور.' : 'Could not leave the queue.'))
      }
      setQueue('idle')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : (ar ? 'تعذّر مغادرة الطابور.' : 'Could not leave the queue.'))
    } finally {
      setBusy(false)
    }
  }

  const answer = async (selectedIndex: number) => {
    if (!duel?.question || !matchId || busy) return
    setBusy(true)
    setError('')
    try {
      const response = await fetch(`/api/matches/${encodeURIComponent(matchId)}/answer`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ questionId: duel.question.id, selectedIndex }),
      })
      const body = await readBody<{ correct?: boolean; message?: unknown }>(response)
      if (!response.ok || typeof body.correct !== 'boolean') {
        throw new Error(messageFrom(body, ar ? 'تعذّر إرسال الإجابة.' : 'Could not submit the answer.'))
      }
      setFeedback(body.correct ? (ar ? 'إجابتك صحيحة' : 'Your answer is correct') : (ar ? 'إجابتك غير صحيحة' : 'Your answer is incorrect'))
      const stateResponse = await fetch(`/api/matches/${encodeURIComponent(matchId)}`, { credentials: 'same-origin' })
      const stateBody = await readBody<DuelState & { message?: unknown }>(stateResponse)
      if (!stateResponse.ok) throw new Error(messageFrom(stateBody, ar ? 'تعذّر تحديث النتيجة.' : 'Could not update the score.'))
      setDuel(stateBody)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : (ar ? 'تعذّر إرسال الإجابة.' : 'Could not submit the answer.'))
    } finally {
      setBusy(false)
    }
  }

  const reset = () => {
    setQueue('idle')
    setMatchId('')
    setDuel(null)
    setError('')
    setFeedback('')
  }

  return (
    <section className="app-page">
      <header className="page-heading">
        <span className="page-kicker">{ar ? 'مواجهة لاعب ضد لاعب' : 'PLAYER VS PLAYER'}</span>
        <h1>{ar ? 'تحدّي 1 ضد 1' : '1 vs 1 duel'}</h1>
        <p>{ar
          ? 'الخادم يختار الأسئلة ويصحّح الإجابات ويسجل النتيجة مرة واحدة. كل إجابة صحيحة = نقطة، والفوز = 3 نقاط إضافية.'
          : 'The server selects questions, grades answers, and records the result once. Each correct answer earns one point; a win earns three bonus points.'}</p>
      </header>
      <div className="page-card duel-card">
        {queue === 'idle' ? (
          <div className="quiz-empty">
            <span className="page-emblem">⚔</span>
            <h2>{ar ? 'ابحث عن خصم' : 'Find an opponent'}</h2>
            <p>{ar ? 'ستبقى في قائمة الانتظار حتى ينضم لاعب آخر. تحتاج المواجهة إلى أسئلة أضافها المؤسس.' : 'You will wait until another player joins. Matches require questions added by the founder.'}</p>
            <button className="button button-primary" disabled={busy} onClick={() => void joinQueue()}>
              {busy ? (ar ? 'جارٍ البحث...' : 'Joining...') : (ar ? 'ابحث عن خصم' : 'Find opponent')}
            </button>
          </div>
        ) : queue === 'waiting' ? (
          <div className="quiz-empty queue-waiting">
            <span className="page-emblem">◌</span>
            <h2>{ar ? 'أنت في قائمة الانتظار' : 'You are in the queue'}</h2>
            <p>{ar ? 'يتم تحديث البحث تلقائيًا. لا تُنشأ حسابات خصوم وهمية.' : 'Matchmaking updates automatically. No opponent accounts are fabricated.'}</p>
            <button className="button button-outline" disabled={busy} onClick={() => void leaveQueue()}>{ar ? 'إلغاء البحث' : 'Cancel search'}</button>
          </div>
        ) : duel?.status === 'COMPLETED' ? (
          <div className="quiz-result">
            <span className="result-score">{duel.myScore}<small> — {duel.opponentScore}</small></span>
            <h2>{duel.winnerId === user?.id ? (ar ? 'فزت بالمواجهة' : 'You won the duel') : duel.winnerId ? (ar ? 'انتهت المواجهة' : 'Duel complete') : (ar ? 'تعادل' : 'It is a draw')}</h2>
            <p>{ar ? `خصمك: ${duel.opponentName}. النتيجة والنقاط حُفظت على الخادم.` : `Opponent: ${duel.opponentName}. The result and points were saved on the server.`}</p>
            <button className="button button-primary" onClick={reset}>{ar ? 'العودة للساحة' : 'Back to arena'}</button>
          </div>
        ) : duel?.question ? (
          <>
            <div className="duel-scoreboard">
              <span>{user?.displayName} <b>{duel.myScore}</b></span>
              <strong>{ar ? `السؤال ${duel.currentIndex + 1} من ${duel.questionCount}` : `Question ${duel.currentIndex + 1} of ${duel.questionCount}`}</strong>
              <span>{duel.opponentName} <b>{duel.opponentScore}</b></span>
            </div>
            <h2 className="duel-question">{duel.question.prompt}</h2>
            {duel.hasAnswered ? (
              <p className="duel-waiting">{duel.opponentAnswered
                ? (ar ? 'جارٍ تحميل السؤال التالي...' : 'Loading the next question...')
                : (ar ? 'تم تسجيل إجابتك. بانتظار خصمك...' : 'Your answer is recorded. Waiting for your opponent...')}</p>
            ) : (
              <div className="answer-grid">
                {duel.question.choices.map((choice, index) => (
                  <button className="answer-choice" key={`${duel.question!.id}-${index}`} disabled={busy} onClick={() => void answer(index)}>
                    <span>{String.fromCharCode(65 + index)}</span>{choice}
                  </button>
                ))}
              </div>
            )}
            {feedback && <p className="quiz-feedback" role="status">{feedback}</p>}
          </>
        ) : (
          <div className="quiz-empty">
            <span className="page-emblem">◌</span>
            <h2>{ar ? 'جارٍ تحميل المواجهة' : 'Loading duel'}</h2>
          </div>
        )}
        {error && <p className="form-error" role="alert">{error}</p>}
      </div>
    </section>
  )
}

function LeaderboardPage({ language }: PageProps) {
  const ar = language === 'ar'
  const [message, setMessage] = useState(ar ? 'جارٍ التحقق من الترتيب...' : 'Checking rankings...')
  const [players, setPlayers] = useState<Array<{ id: string; rank: number; displayName: string; points: number; wins: number; losses: number }>>([])

  useEffect(() => {
    let active = true
    void fetch('/api/leaderboard')
      .then(async (response) => await readBody<{
        available: boolean
        message?: string
        players: Array<{ id: string; rank: number; displayName: string; points: number; wins: number; losses: number }>
      }>(response))
      .then((body) => {
        if (active) {
          setPlayers(body.players)
          setMessage(body.available ? (ar ? 'نتائج المواجهات الرسمية المحفوظة في قاعدة البيانات.' : 'Official match results saved in the database.') : (body.message ?? (ar ? 'الترتيب غير متاح.' : 'Rankings are unavailable.')))
        }
      })
      .catch(() => {
        if (active) setMessage(ar ? 'تعذّر الاتصال بخادم الترتيب.' : 'Could not reach the rankings server.')
      })
    return () => { active = false }
  }, [ar])

  return (
    <section className="app-page">
      <header className="page-heading">
        <span className="page-kicker">{ar ? 'نتائج موثقة فقط' : 'VERIFIED RESULTS ONLY'}</span>
        <h1>{ar ? 'المتصدرون' : 'Leaderboard'}</h1>
        <p>{message}</p>
      </header>
      <div className="page-card leaderboard-page-card">
        {players.length === 0 ? (
          <div className="empty-page-card">
            <span className="page-emblem">♛</span>
            <h2>{ar ? 'لا توجد نتائج رسمية بعد' : 'No official results yet'}</h2>
            <p>{ar ? 'جولات التدريب لا تضيف نقاطًا. سيظهر اللاعبون هنا بعد انتهاء أول مواجهة 1 ضد 1.' : 'Practice does not add points. Players will appear here after the first completed 1v1 duel.'}</p>
          </div>
        ) : players.map((player) => (
          <article className="leaderboard-row" key={player.id}>
            <span className="leaderboard-rank">{String(player.rank).padStart(2, '0')}</span>
            <strong>{player.displayName}</strong>
            <span>{player.wins} {ar ? 'فوز' : 'wins'}</span>
            <b>{player.points} {ar ? 'نقطة' : 'pts'}</b>
          </article>
        ))}
      </div>
    </section>
  )
}

function TournamentsPage({ language }: PageProps) {
  const ar = language === 'ar'
  return (
    <section className="app-page">
      <header className="page-heading">
        <span className="page-kicker">{ar ? 'المنافسات الزراعية' : 'AGRICULTURAL COMPETITIONS'}</span>
        <h1>{ar ? 'البطولات' : 'Tournaments'}</h1>
        <p>{ar ? 'قائمة البطولات التي فُتح باب التسجيل فيها.' : 'A list of tournaments open for registration.'}</p>
      </header>
      <div className="page-card empty-page-card">
        <span className="page-emblem">◇</span>
        <h2>{ar ? 'لا توجد بطولات متاحة الآن' : 'No tournaments available right now'}</h2>
      </div>
    </section>
  )
}

function LibraryPage({ language }: PageProps) {
  const ar = language === 'ar'
  const [materials, setMaterials] = useState<AdminMaterial[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const response = await fetch('/api/materials')
        const body = await readBody<{ materials?: AdminMaterial[]; message?: unknown }>(response)
        if (!response.ok || !body.materials) throw new Error(messageFrom(body, ar ? 'تعذّر تحميل المكتبة.' : 'Could not load the library.'))
        if (active) setMaterials(body.materials)
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : (ar ? 'تعذّر تحميل المكتبة.' : 'Could not load the library.'))
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => { active = false }
  }, [ar])

  const typeNames: Record<AdminMaterial['contentType'], string> = ar
    ? { book: 'كتاب منهج', lesson: 'درس', explanation: 'شرح', image: 'صورة', video: 'فيديو' }
    : { book: 'Course book', lesson: 'Lesson', explanation: 'Explanation', image: 'Image', video: 'Video' }

  return (
    <section className="app-page library-page">
      <header className="page-heading">
        <span className="page-kicker">{ar ? 'محتوى معتمد من الإدارة' : 'ADMIN-PUBLISHED CONTENT'}</span>
        <h1>{ar ? 'مكتبة المنهج' : 'Course library'}</h1>
        <p>{ar ? 'كتب ودروس وشروحات ووسائط تعليمية أضافها المؤسس.' : 'Books, lessons, explanations, and study media published by the founder.'}</p>
      </header>
      {loading ? <p>{ar ? 'جارٍ تحميل المحتوى...' : 'Loading materials...'}</p> : error ? (
        <p className="form-error" role="alert">{error}</p>
      ) : materials.length === 0 ? (
        <div className="page-card library-empty">
          <span className="page-emblem">▤</span>
          <h2>{ar ? 'المكتبة جاهزة لاستقبال محتواها' : 'The library is ready for its first materials'}</h2>
          <p>{ar ? 'لا توجد كتب أو دروس منشورة حتى الآن.' : 'No books or lessons have been published yet.'}</p>
        </div>
      ) : (
        <div className="library-grid">
          {materials.map((material) => (
            <article className="page-card library-card" key={material.id}>
              <span className="admin-status published">{typeNames[material.contentType]} · {material.subject}</span>
              <h2>{material.title}</h2>
              {material.description && <p>{material.description}</p>}
              {material.contentType === 'image' && material.fileUrl && (
                <img src={material.fileUrl} alt={material.title} loading="lazy" />
              )}
              {material.contentType === 'video' && material.fileUrl && material.fileMime?.startsWith('video/') && (
                <video src={material.fileUrl} controls preload="metadata">{ar ? 'المتصفح لا يدعم عرض الفيديو.' : 'Your browser does not support video.'}</video>
              )}
              <div className="library-links">
                {material.fileUrl && material.contentType !== 'image' && material.contentType !== 'video' && (
                  <a className="button button-primary" href={material.fileUrl} target="_blank" rel="noreferrer">{ar ? 'فتح أو تنزيل الملف' : 'Open or download file'}</a>
                )}
                {material.fileUrl && (material.contentType === 'image' || material.contentType === 'video') && (
                  <a className="button button-outline" href={material.fileUrl} target="_blank" rel="noreferrer">{ar ? 'فتح الملف الأصلي' : 'Open original'}</a>
                )}
                {material.externalUrl && (
                  <a className="button button-outline" href={material.externalUrl} target="_blank" rel="noreferrer">{ar ? 'فتح الرابط' : 'Open external link'}</a>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  )
}

function PublicChatPage({ language, user, onLogin }: PageProps) {
  const ar = language === 'ar'
  const [messages, setMessages] = useState<PublicChatMessage[]>([])
  const [draft, setDraft] = useState('')
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [recording, setRecording] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editDraft, setEditDraft] = useState('')
  const [reportingId, setReportingId] = useState<string | null>(null)
  const [reportDraft, setReportDraft] = useState('')
  const [feedback, setFeedback] = useState('')
  const [messageMenuId, setMessageMenuId] = useState<string | null>(null)
  const [reactionPickerId, setReactionPickerId] = useState<string | null>(null)
  const [busyMessageId, setBusyMessageId] = useState<string | null>(null)
  const [photoViewer, setPhotoViewer] = useState<{ src: string; alt: string } | null>(null)
  const bottomRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const recordingStreamRef = useRef<MediaStream | null>(null)
  const recordingTimerRef = useRef<number | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (recordingTimerRef.current !== null) window.clearTimeout(recordingTimerRef.current)
      const recorder = recorderRef.current
      if (recorder && recorder.state !== 'inactive') recorder.stop()
      recordingStreamRef.current?.getTracks().forEach((track) => track.stop())
    }
  }, [])

  useEffect(() => {
    if (!user) return
    let active = true
    const refresh = async () => {
      try {
        const response = await fetch('/api/chat/messages', { credentials: 'same-origin' })
        const body = await readBody<{ messages?: unknown; message?: unknown }>(response)
        if (!response.ok || !Array.isArray(body.messages) || !body.messages.every(isPublicChatMessage)) {
          throw new Error(messageFrom(body, ar ? 'تعذّر تحميل المحادثة.' : 'Could not load chat.'))
        }
        if (active) {
          const nextMessages = body.messages
          setMessages((current) => {
            const unchanged = current.length === nextMessages.length && current.every((message, index) => {
              const next = nextMessages[index]
              return message.id === next.id
                && message.senderName === next.senderName
                && message.senderAvatarUrl === next.senderAvatarUrl
                && message.content === next.content
                && message.createdAt === next.createdAt
                && message.deleted === next.deleted
                && message.deletedBySender === next.deletedBySender
                && message.editedAt === next.editedAt
                && message.attachment?.url === next.attachment?.url
                && message.attachment?.name === next.attachment?.name
                && JSON.stringify(message.reactions) === JSON.stringify(next.reactions)
            })
            return unchanged ? current : nextMessages
          })
          setError('')
        }
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : (ar ? 'تعذّر تحميل المحادثة.' : 'Could not load chat.'))
      }
    }
    void refresh()
    const timer = window.setInterval(() => void refresh(), 2000)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [user, ar])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  useEffect(() => {
    if (!messageMenuId) return
    const closeMenu = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMessageMenuId(null)
    }
    const closeOnOutsidePress = (event: PointerEvent) => {
      const target = event.target
      if (!(target instanceof Element) || !target.closest('.public-chat-message-menu')) {
        setMessageMenuId(null)
      }
    }
    document.addEventListener('keydown', closeMenu)
    document.addEventListener('pointerdown', closeOnOutsidePress)
    return () => {
      document.removeEventListener('keydown', closeMenu)
      document.removeEventListener('pointerdown', closeOnOutsidePress)
    }
  }, [messageMenuId])

  const send = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const content = draft.trim()
    if ((!content && !selectedFile) || sending || recording) return
    setSending(true)
    setError('')
    try {
      const formData = new FormData()
      if (content) formData.set('content', content)
      if (selectedFile) formData.set('file', selectedFile)
      const response = await fetch('/api/chat/messages', {
        method: 'POST',
        credentials: 'same-origin',
        body: formData,
      })
      const body = await readBody<{ message?: unknown }>(response)
      if (!response.ok || !isPublicChatMessage(body.message)) {
        throw new Error(messageFrom(body, ar ? 'تعذّر إرسال الرسالة.' : 'Could not send message.'))
      }
      const sentMessage = body.message
      setMessages((current) => current.some((message) => message.id === sentMessage.id)
        ? current
        : [...current, sentMessage].slice(-50))
      setDraft('')
      setSelectedFile(null)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : (ar ? 'تعذّر إرسال الرسالة.' : 'Could not send message.'))
    } finally {
      setSending(false)
    }
  }

  const chooseImage = (event: { currentTarget: HTMLInputElement }) => {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file) return
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError(ar ? 'اختر صورة بصيغة JPG أو PNG أو WebP.' : 'Choose a JPG, PNG, or WebP image.')
      return
    }
    if (file.size > MAX_CHAT_ATTACHMENT_SIZE) {
      setError(ar ? 'الحد الأقصى لحجم المرفق 2 ميغابايت.' : 'Attachments must be 2 MB or smaller.')
      return
    }
    setError('')
    setSelectedFile(file)
  }

  const toggleRecording = async () => {
    if (recording) {
      if (recorderRef.current?.state === 'recording') recorderRef.current.stop()
      return
    }
    if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setError(ar ? 'تسجيل الصوت غير مدعوم في هذا المتصفح.' : 'Audio recording is not supported in this browser.')
      return
    }
    let stream: MediaStream | null = null
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const mimeType = CHAT_AUDIO_TYPES.find((type) => MediaRecorder.isTypeSupported(type))
      const recorder = new MediaRecorder(stream, mimeType
        ? { mimeType, audioBitsPerSecond: 64_000 }
        : { audioBitsPerSecond: 64_000 })
      recordingStreamRef.current = stream
      recorderRef.current = recorder
      chunksRef.current = []
      let failed = false
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data)
      }
      recorder.onerror = () => {
        failed = true
        chunksRef.current = []
        stream?.getTracks().forEach((track) => track.stop())
        recordingStreamRef.current = null
        recorderRef.current = null
        if (recordingTimerRef.current !== null) window.clearTimeout(recordingTimerRef.current)
        recordingTimerRef.current = null
        if (mountedRef.current) {
          setRecording(false)
          setError(ar ? 'حدث خطأ أثناء تسجيل الصوت. حاول مرة أخرى.' : 'Audio recording failed. Please try again.')
        }
      }
      recorder.onstop = () => {
        stream?.getTracks().forEach((track) => track.stop())
        recordingStreamRef.current = null
        recorderRef.current = null
        if (recordingTimerRef.current !== null) window.clearTimeout(recordingTimerRef.current)
        recordingTimerRef.current = null
        if (failed) return
        const type = recorder.mimeType || mimeType || 'audio/webm'
        const blob = new Blob(chunksRef.current, { type })
        if (!mountedRef.current) return
        setRecording(false)
        if (!blob.size || blob.size > MAX_CHAT_ATTACHMENT_SIZE) {
          setError(ar ? 'تعذّر حفظ التسجيل أو تجاوز حجمه 2 ميغابايت.' : 'The recording is empty or exceeds 2 MB.')
          return
        }
        const extension = type.includes('ogg') ? 'ogg'
          : type.includes('mp4') ? 'm4a'
            : type.includes('mpeg') ? 'mp3'
              : type.includes('wav') ? 'wav'
                : 'webm'
        setError('')
        setSelectedFile(new File([blob], `voice-message.${extension}`, { type }))
      }
      recorder.start()
      setRecording(true)
      recordingTimerRef.current = window.setTimeout(() => {
        if (recorder.state === 'recording') recorder.stop()
      }, 60_000)
    } catch (reason) {
      stream?.getTracks().forEach((track) => track.stop())
      recordingStreamRef.current = null
      recorderRef.current = null
      setRecording(false)
      setError(reason instanceof Error
        ? (ar ? `تعذّر بدء التسجيل: ${reason.message}` : `Could not start recording: ${reason.message}`)
        : (ar ? 'تعذّر بدء التسجيل. تحقق من إذن الميكروفون.' : 'Could not start recording. Check microphone permissions.'))
    }
  }

  const editMessage = async (event: FormEvent<HTMLFormElement>, message: PublicChatMessage) => {
    event.preventDefault()
    const content = editDraft.trim()
    if (!content && !message.attachment) {
      setError(ar ? 'لا يمكن ترك الرسالة فارغة.' : 'A message cannot be empty.')
      return
    }

    setBusyMessageId(message.id)
    setError('')
    try {
      const response = await fetch(`/api/chat/messages/${encodeURIComponent(message.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ content }),
      })
      const body = await readBody<{ success?: unknown; editedAt?: unknown; message?: unknown }>(response)
      if (!response.ok || body.success !== true || typeof body.editedAt !== 'string') {
        throw new Error(messageFrom(body, ar ? 'تعذّر تعديل الرسالة.' : 'Could not edit message.'))
      }
      setMessages((current) => current.map((item) => item.id === message.id
        ? { ...item, content, editedAt: body.editedAt as string }
        : item))
      setEditingId(null)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : (ar ? 'تعذّر تعديل الرسالة.' : 'Could not edit message.'))
    } finally {
      setBusyMessageId(null)
    }
  }

  const reportMessage = async (event: FormEvent<HTMLFormElement>, message: PublicChatMessage) => {
    event.preventDefault()
    const reason = reportDraft.trim()
    if (reason.length < 8) {
      setError(ar ? 'اكتب سببًا من 8 أحرف على الأقل.' : 'Enter a reason of at least 8 characters.')
      return
    }
    setError('')
    try {
      const response = await fetch(`/api/chat/messages/${encodeURIComponent(message.id)}/report`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ reason }),
      })
      const body = await readBody<{ message?: unknown }>(response)
      if (!response.ok) throw new Error(messageFrom(body, ar ? 'تعذّر إرسال البلاغ.' : 'Could not submit report.'))
      setReportingId(null)
      setReportDraft('')
      setFeedback(ar ? 'وصل البلاغ إلى فريق الإشراف.' : 'Your report was sent to the moderation team.')
    } catch (reasonError) {
      setError(reasonError instanceof Error ? reasonError.message : (ar ? 'تعذّر إرسال البلاغ.' : 'Could not submit report.'))
    }
  }

  const copyMessage = async (message: PublicChatMessage) => {
    const text = message.content || message.attachment?.name || ''
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      setFeedback(ar ? 'تم نسخ الرسالة.' : 'Message copied.')
    } catch {
      setError(ar ? 'تعذر النسخ في هذا المتصفح.' : 'Could not copy in this browser.')
    }
    setMessageMenuId(null)
  }

  const toggleReaction = async (message: PublicChatMessage, emoji: '👍' | '❤️' | '😂' | '😮' | '😢' | '🙏') => {
    const existing = message.reactions.find((reaction) => reaction.emoji === emoji)
    const method = existing?.reacted ? 'DELETE' : 'POST'
    const url = existing?.reacted
      ? `/api/chat/messages/${encodeURIComponent(message.id)}/reactions/${encodeURIComponent(emoji)}`
      : `/api/chat/messages/${encodeURIComponent(message.id)}/reactions`
    try {
      const response = await fetch(url, {
        method,
        headers: method === 'POST' ? { 'Content-Type': 'application/json' } : undefined,
        credentials: 'same-origin',
        body: method === 'POST' ? JSON.stringify({ emoji }) : undefined,
      })
      const body = await readBody<{ message?: unknown }>(response)
      if (!response.ok) throw new Error(messageFrom(body, ar ? 'تعذر تحديث الرياكشن.' : 'Could not update reaction.'))
      setReactionPickerId(null)
      setMessages((current) => current.map((item) => {
        if (item.id !== message.id) return item
        const reactions = item.reactions.map((reaction) => ({ ...reaction }))
        const index = reactions.findIndex((reaction) => reaction.emoji === emoji)
        if (method === 'DELETE') {
          if (index >= 0) {
            reactions[index].count = Math.max(0, reactions[index].count - 1)
            reactions[index].reacted = false
            if (reactions[index].count === 0) reactions.splice(index, 1)
          }
        } else if (index >= 0) {
          reactions[index].count += 1
          reactions[index].reacted = true
        } else {
          reactions.push({ emoji, count: 1, reacted: true })
        }
        return { ...item, reactions }
      }))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : (ar ? 'تعذر تحديث الرياكشن.' : 'Could not update reaction.'))
    }
  }

  const deleteMessage = async (message: PublicChatMessage) => {
    const confirmed = window.confirm(ar ? 'هل تريد حذف هذه الرسالة؟' : 'Delete this message?')
    if (!confirmed) return
    setBusyMessageId(message.id)
    setError('')
    try {
      const response = await fetch(`/api/chat/messages/${encodeURIComponent(message.id)}`, {
        method: 'DELETE',
        credentials: 'same-origin',
      })
      const body = await readBody<{ success?: unknown; message?: unknown }>(response)
      if (!response.ok || body.success !== true) {
        throw new Error(messageFrom(body, ar ? 'تعذّر حذف الرسالة.' : 'Could not delete message.'))
      }
      setMessages((current) => current.map((item) => item.id === message.id
        ? { ...item, content: '', deleted: true, deletedBySender: true, attachment: null, editedAt: null }
        : item))
      setEditingId(null)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : (ar ? 'تعذّر حذف الرسالة.' : 'Could not delete message.'))
    } finally {
      setBusyMessageId(null)
    }
  }

  return (
    <section className="app-page">
      <header className="page-heading">
        <span className="page-kicker">{ar ? 'محادثة الأعضاء' : 'MEMBER CHAT'}</span>
        <h1>{ar ? 'الدردشة العامة' : 'Public chat'}</h1>
        <p>{ar ? 'رسائل محفوظة على الخادم وتظهر للأعضاء الآخرين خلال ثوانٍ. الزوار لا يستطيعون الإرسال.' : 'Messages are stored on the server and appear to other members within seconds. Guests cannot send messages.'}</p>
      </header>
      {!user ? (
        <div className="page-card access-card">
          <h2>{ar ? 'سجّل الدخول للدردشة' : 'Sign in to chat'}</h2>
          <p>{ar ? 'الدردشة العامة مخصصة للحسابات المسجلة.' : 'Public chat is available to registered accounts.'}</p>
          <button className="button button-primary" onClick={onLogin}>{ar ? 'تسجيل الدخول' : 'Log in'}</button>
        </div>
      ) : (
        <div className="page-card public-chat-card">
          <div className="public-chat-messages" aria-live="polite">
            {messages.length === 0 ? (
              <p className="empty-copy">{ar ? 'لا توجد رسائل بعد. ابدأ المحادثة باحترام.' : 'No messages yet. Start the conversation respectfully.'}</p>
            ) : messages.map((message) => (
              <article
                className={`${message.senderId === user.id ? 'public-chat-message mine' : 'public-chat-message'}${messageMenuId === message.id ? ' menu-open' : ''}`}
                key={message.id}
                onContextMenu={(event) => {
                  event.preventDefault()
                  if (!message.deleted) setMessageMenuId(message.id)
                }}
                onDoubleClick={() => {
                  if (!message.deleted) setMessageMenuId(message.id)
                }}
              >
                <div className="public-chat-message-meta">
                  <div className="public-chat-sender">
                    <button
                      className="public-chat-sender-avatar"
                      type="button"
                      disabled={!message.senderAvatarUrl}
                      aria-label={ar ? `تكبير صورة ${message.senderName}` : `View ${message.senderName}'s photo`}
                      onClick={() => {
                        if (message.senderAvatarUrl) setPhotoViewer({ src: message.senderAvatarUrl, alt: message.senderName })
                      }}
                    >
                      {message.senderAvatarUrl
                        ? <img src={message.senderAvatarUrl} alt="" loading="lazy" />
                        : <span aria-hidden="true">🌿</span>}
                    </button>
                    <strong>{message.senderName}</strong>
                  </div>
                  <time dateTime={message.createdAt}>{new Date(message.createdAt).toLocaleTimeString(ar ? 'ar-EG' : 'en-US', { hour: '2-digit', minute: '2-digit' })}</time>
                </div>
                {message.deleted ? (
                  <p>{message.deletedBySender
                    ? (ar ? 'قمت بحذف هذه الرسالة.' : 'You deleted this message.')
                    : (ar ? 'حُذفت الرسالة بواسطة الإدارة.' : 'Message removed by moderation.')}</p>
                ) : editingId === message.id ? (
                  <form className="public-chat-edit-form" onSubmit={(event) => void editMessage(event, message)}>
                    <textarea
                      value={editDraft}
                      onChange={(event) => setEditDraft(event.target.value)}
                      maxLength={2000}
                      aria-label={ar ? 'تعديل الرسالة' : 'Edit message'}
                    />
                    <div className="public-chat-actions">
                      <button className="button button-primary" disabled={busyMessageId === message.id}>
                        {ar ? 'حفظ' : 'Save'}
                      </button>
                      <button className="button button-outline" type="button" onClick={() => setEditingId(null)}>
                        {ar ? 'إلغاء' : 'Cancel'}
                      </button>
                    </div>
                  </form>
                ) : (
                  <>
                    {message.content && <p>{message.content}</p>}
                    {message.attachment?.kind === 'image' && (
                      <button
                        className="public-chat-image-link"
                        type="button"
                        onClick={() => setPhotoViewer({ src: message.attachment!.url, alt: message.attachment!.name })}
                        aria-label={ar ? 'عرض الصورة بالحجم الكامل' : 'View full-size image'}
                      >
                        <img src={message.attachment.url} alt={message.attachment.name} loading="lazy" />
                      </button>
                    )}
                    {message.attachment?.kind === 'audio' && (
                      <audio className="public-chat-audio" controls preload="metadata" src={message.attachment.url}>
                        {ar ? 'المتصفح لا يدعم تشغيل الصوت.' : 'Your browser does not support audio playback.'}
                      </audio>
                    )}
                    {message.reactions.length > 0 && (
                      <div className="public-chat-reactions" aria-label={ar ? 'الرياكشنات' : 'Reactions'}>
                        {message.reactions.map((reaction) => (
                          <button
                            type="button"
                            key={reaction.emoji}
                            className={reaction.reacted ? 'reacted' : ''}
                            onClick={() => void toggleReaction(message, reaction.emoji as '👍' | '❤️' | '😂' | '😮' | '😢' | '🙏')}
                          >
                            <span>{reaction.emoji}</span>
                            <small>{reaction.count}</small>
                          </button>
                        ))}
                      </div>
                    )}
                    {reactionPickerId === message.id && (
                      <div className="public-chat-reaction-picker" role="toolbar" aria-label={ar ? 'اختيار رياكشن' : 'Choose reaction'}>
                        {(['👍', '❤️', '😂', '😮', '😢', '🙏'] as const).map((emoji) => (
                          <button type="button" key={emoji} onClick={() => void toggleReaction(message, emoji)}>
                            {emoji}
                          </button>
                        ))}
                      </div>
                    )}
                    {message.editedAt && <span className="public-chat-edited">{ar ? 'معدّلة' : 'edited'}</span>}
                    <div className="public-chat-actions message-action-strip" aria-label={ar ? 'أزرار الرسالة' : 'Message buttons'}>
                      <button type="button" className="button button-outline" onClick={() => void copyMessage(message)}>
                        {ar ? 'نسخ' : 'Copy'}
                      </button>
                      <button
                        type="button"
                        className="button button-outline"
                        onClick={() => setReactionPickerId(reactionPickerId === message.id ? null : message.id)}
                      >
                        {ar ? 'رياكشن' : 'React'}
                      </button>
                      {message.senderId === user.id ? (
                        <>
                          <button
                            type="button"
                            className="button button-outline"
                            disabled={busyMessageId === message.id}
                            onClick={() => {
                              setEditingId(message.id)
                              setEditDraft(message.content)
                              setMessageMenuId(null)
                            }}
                          >
                            {ar ? 'تعديل' : 'Edit'}
                          </button>
                          <button
                            type="button"
                            className="button button-outline"
                            disabled={busyMessageId === message.id}
                            onClick={() => void deleteMessage(message)}
                          >
                            {ar ? 'حذف' : 'Delete'}
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="button button-outline"
                          onClick={() => {
                            setReportingId(message.id)
                            setReportDraft('')
                            setMessageMenuId(null)
                          }}
                        >
                          {ar ? 'إبلاغ' : 'Report'}
                        </button>
                      )}
                    </div>
                    {messageMenuId === message.id && (
                      <div className="public-chat-message-menu" role="menu" aria-label={ar ? 'إجراءات الرسالة' : 'Message actions'}>
                        {message.senderId === user.id ? (
                          <>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => void copyMessage(message)}
                            >
                              {ar ? 'نسخ' : 'Copy'}
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setMessageMenuId(null)
                                setReactionPickerId(reactionPickerId === message.id ? null : message.id)
                              }}
                            >
                              {ar ? 'رياكشن' : 'React'}
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              disabled={busyMessageId === message.id}
                              onClick={() => {
                                setEditingId(message.id)
                                setEditDraft(message.content)
                                setMessageMenuId(null)
                              }}
                            >
                              {ar ? 'تعديل' : 'Edit'}
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              disabled={busyMessageId === message.id}
                              onClick={() => {
                                setMessageMenuId(null)
                                void deleteMessage(message)
                              }}
                            >
                              {ar ? 'حذف' : 'Delete'}
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => void copyMessage(message)}
                            >
                              {ar ? 'نسخ' : 'Copy'}
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setMessageMenuId(null)
                                setReactionPickerId(reactionPickerId === message.id ? null : message.id)
                              }}
                            >
                              {ar ? 'رياكشن' : 'React'}
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setMessageMenuId(null)
                                setReportingId(message.id)
                                setReportDraft('')
                              }}
                            >
                              {ar ? 'إبلاغ' : 'Report'}
                            </button>
                          </>
                        )}
                      </div>
                    )}
                    {message.senderId !== user.id && reportingId === message.id && (
                        <form className="public-chat-edit-form" onSubmit={(event) => void reportMessage(event, message)}>
                          <textarea
                            value={reportDraft}
                            onChange={(event) => setReportDraft(event.target.value)}
                            minLength={8}
                            maxLength={500}
                            required
                            aria-label={ar ? 'سبب الإبلاغ عن الرسالة' : 'Reason for reporting this message'}
                          />
                          <div className="public-chat-actions">
                            <button className="button button-outline" disabled={busyMessageId === message.id}>{ar ? 'إرسال بلاغ' : 'Submit report'}</button>
                            <button className="button button-outline" type="button" onClick={() => setReportingId(null)}>{ar ? 'إلغاء' : 'Cancel'}</button>
                          </div>
                        </form>
                    )}
                  </>
                )}
              </article>
            ))}
            <div ref={bottomRef} />
          </div>
          {error && <p className="form-error" role="alert">{error}</p>}
          {feedback && <p className="quiz-feedback" role="status">{feedback}</p>}
          {selectedFile && (
            <div className="public-chat-file-preview">
              <span>{selectedFile.name} ({Math.ceil(selectedFile.size / 1024)} KB)</span>
              <button
                className="button button-outline"
                type="button"
                onClick={() => setSelectedFile(null)}
                aria-label={ar ? 'إزالة المرفق' : 'Remove attachment'}
              >
                {ar ? 'إزالة' : 'Remove'}
              </button>
            </div>
          )}
          {recording && <p className="public-chat-recording" role="status">{ar ? 'جارٍ التسجيل... الحد الأقصى 60 ثانية.' : 'Recording... maximum 60 seconds.'}</p>}
          <div className="public-chat-tools">
            <input
              ref={fileInputRef}
              className="visually-hidden"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={chooseImage}
              aria-label={ar ? 'اختيار صورة' : 'Choose image'}
            />
            <button
              className="button button-outline"
              type="button"
              disabled={sending || recording}
              onClick={() => fileInputRef.current?.click()}
            >
              {ar ? 'إرفاق صورة' : 'Attach image'}
            </button>
            <button
              className="button button-outline"
              type="button"
              disabled={sending || Boolean(selectedFile)}
              onClick={() => void toggleRecording()}
            >
              {recording ? (ar ? 'إيقاف التسجيل' : 'Stop recording') : (ar ? 'تسجيل صوت' : 'Record audio')}
            </button>
          </div>
          <form className="public-chat-form" onSubmit={(event) => void send(event)}>
            <input value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={2000} placeholder={ar ? 'اكتب رسالة...' : 'Write a message...'} aria-label={ar ? 'رسالة الدردشة' : 'Chat message'} />
            <button className="button button-primary" disabled={sending || recording || (!draft.trim() && !selectedFile)}>{sending ? (ar ? 'جارٍ الإرسال...' : 'Sending...') : (ar ? 'إرسال' : 'Send')}</button>
          </form>
        </div>
      )}
      {photoViewer && (
        <div className="image-viewer-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setPhotoViewer(null)
        }}>
          <section className="image-viewer" role="dialog" aria-modal="true" aria-label={photoViewer.alt}>
            <button className="image-viewer-close" type="button" aria-label={ar ? 'إغلاق' : 'Close'} onClick={() => setPhotoViewer(null)}>×</button>
            <img src={photoViewer.src} alt={photoViewer.alt} />
            <strong>{photoViewer.alt}</strong>
          </section>
        </div>
      )}
    </section>
  )
}

type TutorMessage = { role: 'user' | 'assistant'; content: string }
type TutorReplyBody = { role?: unknown; content?: unknown; mode?: 'local' | 'ai'; message?: unknown }

function TutorPage({ language, chatMode = 'local' }: PageProps) {
  const ar = language === 'ar'
  const [responseMode, setResponseMode] = useState<{
    configuredMode: 'local' | 'ai'
    mode: 'local' | 'ai'
  } | null>(null)
  const assistantMode = responseMode?.configuredMode === chatMode
    ? responseMode.mode
    : chatMode
  const [messages, setMessages] = useState<TutorMessage[]>([])
  const [draft, setDraft] = useState('')
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  const send = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const content = draft.trim()
    if (!content || sending) return
    const nextMessages = [...messages, { role: 'user' as const, content }].slice(-20)
    setMessages(nextMessages)
    setDraft('')
    setError('')
    setSending(true)
    try {
      const response = await fetch('/api/chatbot/message', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assistantType: 'tutor', messages: nextMessages }),
      })
      let body: TutorReplyBody
      try {
        body = await readBody<TutorReplyBody>(response)
      } catch {
        throw new Error(ar ? 'تعذّر الاتصال بخادم المعلّم.' : 'Could not connect to the tutor server.')
      }
      if (!body) throw new Error(ar ? 'تعذّر الاتصال بخادم المعلّم.' : 'Could not connect to the tutor server.')
      if (!response.ok || body.role !== 'assistant' || typeof body.content !== 'string' || !body.content) {
        throw new Error(messageFrom(body, ar ? 'تعذّر الحصول على إجابة.' : 'Could not get an answer.'))
      }
      const tutorContent = body.content
      if (body.mode) setResponseMode({ configuredMode: chatMode, mode: body.mode })
      setMessages((current) => [...current, { role: 'assistant', content: tutorContent }])
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : (ar ? 'تعذّر الحصول على إجابة.' : 'Could not get an answer.'))
    } finally {
      setSending(false)
    }
  }

  return (
    <section className="app-page">
      <header className="page-heading">
        <span className="page-kicker">{ar ? 'اسأل وتعلّم خطوة بخطوة' : 'ASK AND LEARN STEP BY STEP'}</span>
        <h1>{ar ? 'المعلّم الزراعي' : 'Agriculture tutor'}</h1>
        <p>{ar ? 'اسأل عن موضوع زراعي لتحصل على شرح ومثال وسؤال مراجعة.' : 'Ask an agriculture question for an explanation, an example, and a review question.'}</p>
      </header>
      <div className="page-card tutor-card">
        <div className="tutor-messages" aria-live="polite">
          <p className="tutor-mode-note">
            <strong>{assistantMode === 'ai' ? (ar ? 'وضع المعلّم بالذكاء الاصطناعي' : 'AI tutor mode') : (ar ? 'المعلّم يعمل بالمساعدة المحلية' : 'Local tutor mode')}</strong>
            {' · '}
            {assistantMode === 'ai'
              ? (ar ? 'لا يطّلع على حسابك. لا ترسل معلومات خاصة.' : 'It cannot access your account. Do not send private information.')
              : (ar ? 'المعرفة محدودة حتى إعداد مزوّد AI على الخادم.' : 'Knowledge is limited until an AI provider is configured on the server.')}
          </p>
          {messages.map((message, index) => (
            <article className={`tutor-message ${message.role}`} key={`${index}-${message.role}`}>
              <strong>{message.role === 'assistant' ? (ar ? 'المعلّم' : 'Tutor') : (ar ? 'أنت' : 'You')}</strong>
              <p>{message.content}</p>
            </article>
          ))}
          {sending && <p className="tutor-thinking">{ar ? 'المعلّم يجهّز الشرح...' : 'Preparing an explanation...'}</p>}
          {error && <p className="form-error" role="alert">{error}</p>}
          <div ref={bottomRef} />
        </div>
        <form className="public-chat-form" onSubmit={(event) => void send(event)}>
          <input value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={2000} placeholder={ar ? 'اسأل عن موضوع زراعي...' : 'Ask about an agriculture topic...'} aria-label={ar ? 'سؤال للمعلّم' : 'Question for the tutor'} />
          <button className="button button-primary" disabled={sending || !draft.trim()}>{sending ? (ar ? 'جارٍ الرد...' : 'Thinking...') : (ar ? 'اسأل' : 'Ask')}</button>
        </form>
      </div>
    </section>
  )
}

export function ArenaPage(props: PageProps) {
  if (props.path === '/admin' || props.path.startsWith('/admin/')) {
    return <AdminPage {...props} />
  }

  switch (props.path) {
    case '/play':
      return <PracticePage {...props} />
    case '/leaderboard':
      return <LeaderboardPage {...props} />
    case '/duel':
      return <DuelPage {...props} />
    case '/chat':
      return <PublicChatPage {...props} />
    case '/assistant':
      return <TutorPage {...props} />
    case '/tournaments':
      return <TournamentsPage {...props} />
    case '/library':
      return <LibraryPage {...props} />
    default:
      return null
  }
}
