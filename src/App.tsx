import { useEffect, useRef, useState } from 'react'
import type { CSSProperties, FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { ArenaPage } from './ArenaPages'
import { DownloadPage } from './DownloadPage'
import { SiteDesignStudio } from './SiteDesignStudio'
import { DEFAULT_SITE_DESIGN, isSiteDesign, siteDesignCss } from './siteDesign'
import type { SiteDesign } from './siteDesign'
import './App.css'

type Language = 'ar' | 'en'
type Theme = 'dark' | 'light'
type UserRole = 'PLAYER' | 'MODERATOR' | 'SENIOR_MODERATOR' | 'SUPERVISOR' | 'HEAD_OF_MODERATION' | 'ADMIN_ASSISTANT' | 'ARENA_LEADER' | 'FOUNDER_ASSISTANT' | 'FOUNDER'
type ModalKind = 'guest' | 'account' | 'forgot-password' | 'reset-password' | 'welcome' | null
type AccountMode = 'login' | 'register'
type ApiState = 'checking' | 'online' | 'offline'
type User = {
  id: string
  email: string
  displayName: string
  role: UserRole
  createdAt: string
}
type Profile = User & {
  bio: string
  phoneNumber: string
  avatarKey: string
  avatarUrl: string | null
  isPrimaryFounder: boolean
}
type ChatMessage = { role: 'user' | 'assistant'; content: string }
const accentOptions = [
  { value: '#8757f2', ar: 'بنفسجي', en: 'Purple' },
  { value: '#6e63e8', ar: 'نيلي', en: 'Indigo' },
  { value: '#4d79de', ar: 'أزرق ملكي', en: 'Royal blue' },
  { value: '#5a9eea', ar: 'أزرق سماوي', en: 'Sky blue' },
  { value: '#51b7e5', ar: 'أزرق فاتح', en: 'Light blue' },
  { value: '#4ec8db', ar: 'سماوي', en: 'Cyan' },
] as const
const avatarOptions = [
  { key: 'leaf', icon: '🌿', labelKey: 'avatarLeaf' },
  { key: 'seed', icon: '🌱', labelKey: 'avatarSeed' },
  { key: 'sun', icon: '☀️', labelKey: 'avatarSun' },
  { key: 'flower', icon: '🌼', labelKey: 'avatarFlower' },
  { key: 'tree', icon: '🌳', labelKey: 'avatarTree' },
  { key: 'wheat', icon: '🌾', labelKey: 'avatarWheat' },
] as const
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

function roleName(role: UserRole, language: Language) {
  return roleLabels[role][language]
}

const translations = {
  ar: {
    navHome: 'الرئيسية',
    backHome: 'العودة للرئيسية',
    navModes: 'التدريب',
    navDuel: 'مواجهة 1 ضد 1',
    navLeaders: 'المتصدرون',
    navAbout: 'البطولات',
    navLibrary: 'المكتبة',
    navAdmin: 'الإدارة',
    navChat: 'الدردشة',
    navTutor: 'المعلّم',
    downloadApp: 'حمّل التطبيق الآن',
    login: 'تسجيل الدخول',
    register: 'إنشاء حساب',
    enter: 'ادخل الساحة',
    enterGuest: 'ادخل كزائر',
    challenge: 'تحدّى نفسك.. واثبت إنك الأفضل',
    titleLead: 'الملعب',
    titleRed: 'ملعبك.',
    titleMiddle: 'والقمة',
    titleGold: 'مستنياك.',
    welcome: 'أهلًا بك في ساحة الأسئلة والتحديات الزراعية. تدرّب، واجه لاعبين آخرين، ونافس على المركز الأول.',
    welcomeTitle: 'أهلاً بيك يا كبير في ساحة الأسئلة والإجابات 🔥',
    welcomeMessage: 'جاهز تكون الأول وتركّب اللي حواليك قطر 6 إلا تلت؟ أكيد أيوه!\n\nبص كده، هناك المركز الأول فاضي مستنيك تملاه 🏆',
    memberId: 'رقم العضوية',
    copyId: 'نسخ الرقم',
    idCopied: 'تم نسخ رقم العضوية',
    welcomeContinue: 'يلا بينا',
    explore: 'اكتشف الساحة',
    founderRole: 'القائد المؤسس',
    scroll: 'انزل واكتشف',
    startHere: 'ابدأ من هنا',
    modesTitle: 'كل تحدّي..',
    modesGold: 'حكاية.',
    modesDescription: 'ابدأ التدريب من بنك الأسئلة أو واجه لاعبًا آخر في منافسة فردية.',
    available: 'متاح الآن',
    training: 'متاح للتدريب',
    duel: 'مواجهة فردية',
    duelDescription: 'مباراة بين لاعبين، وتُحسم الإجابات والنتيجة على الخادم.',
    duelStatus: 'ابدأ البحث عن خصم',
    bot: 'التدريب الفردي',
    botDescription: 'تدرّب على أسئلة بنك المنصة دون احتساب نقاط ترتيب رسمية.',
    botStatus: 'ابدأ التدريب',
    road: 'الطريق للقمة',
    firstPlace: 'المركز الأول',
    waiting: 'فاضي.. مستنيك.',
    rankingDescription: 'تظهر النتائج هنا بعد اكتمال المواجهات واعتمادها.',
    rankingLocked: 'الترتيب الرسمي غير متاح حاليًا',
    hall: 'لوحة الشرف',
    leaders: 'المتصدرون',
    noLeaders: 'لا توجد نتائج بعد',
    firstMatch: 'ستظهر النتائج بعد أول مباراة رسمية مكتملة',
    officialUpdates: 'الترتيب الرسمي',
    afterMatch: 'بعد اعتماد النتائج',
    slogan: 'منافسة نزيهة. إنجاز يُستحق.',
    guestTitle: 'أهلًا بيك في الساحة',
    guestDescription: 'أنت تتصفح كزائر. التصفح لا ينشئ حسابًا ولا يسجل نقاطًا أو نتائج رسمية.',
    guestMode: 'وضع الزائر',
    continueBrowse: 'تمام، كمل التصفح',
    accountTitleLogin: 'سجّل دخولك',
    accountTitleRegister: 'أنشئ حسابك',
    email: 'البريد الإلكتروني',
    phoneNumber: 'رقم الهاتف',
    phoneHint: 'اكتب الرقم بالصيغة الدولية، مثال: +20 10 1234 5678',
    displayName: 'اسم العرض',
    password: 'كلمة المرور',
    showPassword: 'إظهار كلمة المرور',
    hidePassword: 'إخفاء كلمة المرور',
    passwordHint: '10 أحرف على الأقل',
    submitLogin: 'تسجيل الدخول',
    submitRegister: 'إنشاء الحساب',
    switchToRegister: 'ليس لديك حساب؟ أنشئ حسابًا',
    switchToLogin: 'لديك حساب؟ سجّل الدخول',
    noSms: 'رقم الهاتف مطلوب للتسجيل، ولا نرسل رسائل SMS حاليًا.',
    forgotPassword: 'نسيت كلمة المرور؟',
    recoveryUnavailable: 'استعادة كلمة المرور غير متاحة حاليًا. تواصل مع إدارة المنصة.',
    resetRequestTitle: 'استعادة كلمة المرور',
    resetRequestCopy: 'أدخل بريدك المسجّل، وسنرسل رابطًا صالحًا لمدة ساعة إذا كان الحساب نشطًا.',
    sendResetLink: 'إرسال رابط الاستعادة',
    resetLinkSent: 'إذا كان البريد مرتبطًا بحساب نشط، فستصلك رسالة برابط الاستعادة.',
    resetPasswordTitle: 'تعيين كلمة مرور جديدة',
    resetPassword: 'حفظ كلمة المرور الجديدة',
    resetPasswordDone: 'تم تغيير كلمة المرور. سجّل الدخول بكلمتك الجديدة.',
    invalidReset: 'رابط الاستعادة غير صالح أو انتهت صلاحيته. اطلب رابطًا جديدًا.',
    continue: 'متابعة',
    close: 'إغلاق',
    signingIn: 'جارٍ التحقق...',
    logout: 'تسجيل الخروج',
    authRequired: 'يجب تسجيل الدخول قبل استخدام ميزات الأعضاء.',
    guestBadge: 'زائر',
    themeDark: 'الوضع الداكن',
    themeLight: 'الوضع الفاتح',
    switchLanguage: 'English',
    chatOpen: 'افتح مساعد AGRI BATTLE',
    chatTitle: 'مساعد الساحة',
    chatIntro: 'اسأل عن المنصة. لن يدّعي المساعد الوصول إلى حسابك أو نتائجك.',
    chatLocalDisclosure: 'الإجابات المحلية محدودة بمواضيع المنصة وبعض موضوعات الزراعة، ولا يطّلع المساعد على بيانات حسابك.',
    chatPlaceholder: 'اكتب سؤالك...',
    chatSend: 'إرسال',
    chatUnavailable: 'تعذّر الاتصال بخادم المساعد.',
    chatLocalMode: 'مساعد محلي محدود — الإجابات العامة غير متاحة',
    chatDisclosure: 'تُرسل رسائلك إلى مزوّد AI الذي يضبطه مسؤول الخادم.',
    chatSending: 'جارٍ الرد...',
    accountError: 'تعذّر إكمال الطلب.',
    theme: 'المظهر',
    language: 'اللغة',
    appearanceSettings: 'إعدادات المظهر وإمكانية الوصول',
    palette: 'لون الواجهة',
    customColor: 'اختر لونًا',
    textScale: 'حجم النص',
    decreaseText: 'تصغير النص',
    increaseText: 'تكبير النص',
    startPractice: 'ابدأ التدريب',
    profile: 'ملفي الشخصي',
    profileDescription: 'هذه البيانات محفوظة لحسابك على الخادم.',
    profileBack: 'العودة للرئيسية',
    profileBio: 'نبذة عنك',
    avatar: 'الصورة الرمزية',
    profilePhotoHint: 'صورة JPG أو PNG أو WebP، بحد أقصى 5 ميجابايت.',
    choosePhoto: 'اختر صورة',
    uploadPhoto: 'رفع الصورة',
    removePhoto: 'إزالة الصورة المرفوعة',
    passwordChangeTitle: 'تغيير كلمة المرور',
    currentPassword: 'كلمة المرور الحالية',
    newPassword: 'كلمة المرور الجديدة',
    changePassword: 'تغيير كلمة المرور',
    passwordChanged: 'تم تغيير كلمة المرور. تم تسجيل الخروج من الجلسات الأخرى.',
    profileUpdated: 'تم حفظ بيانات الملف الشخصي.',
    joined: 'تاريخ الانضمام',
    playerRole: 'لاعب',
    founderAccount: 'المؤسس',
    saveProfile: 'حفظ الملف الشخصي',
    savingProfile: 'جارٍ الحفظ...',
    profileSaved: 'تم حفظ التعديلات.',
    profileLoad: 'تعذّر تحميل الملف الشخصي.',
    deleteAccountTitle: 'حذف الحساب',
    deleteAccountDescription: 'سيُحذف حسابك وبياناتك ورسائلك ونتائجك نهائيًا من قاعدة البيانات، وسيتم تسجيل خروجك. لا يمكن التراجع عن الحذف.',
    deleteAccountPassword: 'كلمة المرور الحالية للتأكيد',
    deleteAccountConfirm: 'هل أنت متأكد من حذف الحساب؟ لا يمكن التراجع عن ذلك.',
    deleteAccountAction: 'حذف حسابي',
    deleteAccountSaving: 'جارٍ حذف الحساب...',
    deleteAccountError: 'تعذّر حذف الحساب.',
    primaryFounderDeleteBlocked: 'لا يمكن حذف حساب المؤسس الأساسي.',
    avatarLeaf: 'ورقة',
    avatarSeed: 'بذرة',
    avatarSun: 'شمس',
    avatarFlower: 'زهرة',
    avatarTree: 'شجرة',
    avatarWheat: 'قمح',
  },
  en: {
    navHome: 'Home',
    backHome: 'Back to home',
    navModes: 'Practice',
    navDuel: '1v1 duel',
    navLeaders: 'Leaderboard',
    navAbout: 'Tournaments',
    navLibrary: 'Library',
    navAdmin: 'Admin',
    navChat: 'Chat',
    navTutor: 'Tutor',
    downloadApp: 'Download the app',
    login: 'Log in',
    register: 'Create account',
    enter: 'Enter arena',
    enterGuest: 'Continue as guest',
    challenge: 'Challenge yourself. Prove you are the best.',
    titleLead: 'The arena',
    titleRed: 'is yours.',
    titleMiddle: 'The top',
    titleGold: 'is waiting.',
    welcome: 'Welcome to AGRI BATTLE — a place for agricultural questions, practice, and fair competition. Are you ready to claim first place?',
    welcomeTitle: 'Welcome to the AGRI BATTLE arena',
    welcomeMessage: 'Ready to claim first place and leave everyone behind? Absolutely!\n\nFirst place is waiting for you to take it 🏆',
    memberId: 'Member ID',
    copyId: 'Copy ID',
    idCopied: 'Member ID copied',
    welcomeContinue: 'Let’s go',
    explore: 'Explore the arena',
    founderRole: 'Founder',
    scroll: 'Scroll to explore',
    startHere: 'Start here',
    modesTitle: 'Every challenge is a',
    modesGold: 'story.',
    modesDescription: 'Practice with questions from the bank or challenge another player in a one-on-one match.',
    available: 'Available now',
    training: 'Practice available',
    duel: '1 vs 1',
    duelDescription: 'A match between two players, with answers and results verified by the server.',
    duelStatus: 'Find an opponent',
    bot: 'Solo practice',
    botDescription: 'Practice with questions from the platform bank without affecting ranking points.',
    botStatus: 'Start practice',
    road: 'The road to the top',
    firstPlace: 'First place',
    waiting: 'is waiting for you.',
    rankingDescription: 'Results appear here after matches are completed and approved.',
    rankingLocked: 'Official rankings are not available yet',
    hall: 'Hall of fame',
    leaders: 'Leaderboard',
    noLeaders: 'No results yet',
    firstMatch: 'Results will appear after the first official match',
    officialUpdates: 'Official ranking',
    afterMatch: 'After results are approved',
    slogan: 'Fair competition. Earn your place.',
    guestTitle: 'Welcome to the arena',
    guestDescription: 'You are browsing as a guest. Browsing does not create an account or record official points or results.',
    guestMode: 'Guest mode',
    continueBrowse: 'Continue browsing',
    accountTitleLogin: 'Log in',
    accountTitleRegister: 'Create your account',
    email: 'Email address',
    phoneNumber: 'Mobile number',
    phoneHint: 'Use an international format, e.g. +20 10 1234 5678',
    displayName: 'Display name',
    password: 'Password',
    showPassword: 'Show password',
    hidePassword: 'Hide password',
    passwordHint: 'At least 10 characters',
    submitLogin: 'Log in',
    submitRegister: 'Create account',
    switchToRegister: "Don't have an account? Create one",
    switchToLogin: 'Already have an account? Log in',
    noSms: 'A mobile number is required. No SMS messages are sent at this time.',
    forgotPassword: 'Forgot your password?',
    recoveryUnavailable: 'Password recovery is not available yet. Contact the platform administrator.',
    resetRequestTitle: 'Reset your password',
    resetRequestCopy: 'Enter your registered email. If an active account exists, we will send a link valid for one hour.',
    sendResetLink: 'Send reset link',
    resetLinkSent: 'If an active account exists for this email, a reset link will be sent.',
    resetPasswordTitle: 'Set a new password',
    resetPassword: 'Save new password',
    resetPasswordDone: 'Password updated. Log in with your new password.',
    invalidReset: 'This reset link is invalid or expired. Request a new one.',
    continue: 'Continue',
    close: 'Close',
    signingIn: 'Checking...',
    logout: 'Log out',
    authRequired: 'Log in before using member features.',
    guestBadge: 'Guest',
    themeDark: 'Dark mode',
    themeLight: 'Light mode',
    switchLanguage: 'عربي',
    chatOpen: 'Open AGRI BATTLE assistant',
    chatTitle: 'Arena assistant',
    chatIntro: 'Ask about the platform. The assistant cannot access your account or results.',
    chatLocalDisclosure: 'This is a limited local helper, not an AI model. It cannot access account data.',
    chatPlaceholder: 'Ask a question...',
    chatSend: 'Send',
    chatUnavailable: 'Could not connect to the assistant server.',
    chatLocalMode: 'Local help mode — no AI provider is configured',
    chatDisclosure: 'Messages are sent to the AI provider configured by the server administrator.',
    chatSending: 'Thinking...',
    accountError: 'The request could not be completed.',
    theme: 'Appearance',
    language: 'Language',
    appearanceSettings: 'Appearance and accessibility settings',
    palette: 'Interface accent',
    customColor: 'Choose a color',
    textScale: 'Text size',
    decreaseText: 'Decrease text size',
    increaseText: 'Increase text size',
    startPractice: 'Start practicing',
    profile: 'My profile',
    profileDescription: 'This information is saved to your account on the server.',
    profileBack: 'Back to home',
    profileBio: 'About you',
    avatar: 'Avatar',
    profilePhotoHint: 'JPG, PNG, or WebP image up to 5 MB.',
    choosePhoto: 'Choose a photo',
    uploadPhoto: 'Upload photo',
    removePhoto: 'Remove uploaded photo',
    passwordChangeTitle: 'Change password',
    currentPassword: 'Current password',
    newPassword: 'New password',
    changePassword: 'Change password',
    passwordChanged: 'Password changed. Other sessions have been signed out.',
    profileUpdated: 'Profile information saved.',
    joined: 'Joined',
    playerRole: 'Player',
    founderAccount: 'Founder',
    saveProfile: 'Save profile',
    savingProfile: 'Saving...',
    profileSaved: 'Changes saved.',
    profileLoad: 'Could not load the profile.',
    deleteAccountTitle: 'Delete account',
    deleteAccountDescription: 'Your account, data, messages, and results will be permanently removed from the database, and you will be signed out. This cannot be undone.',
    deleteAccountPassword: 'Current password to confirm',
    deleteAccountConfirm: 'Are you sure you want to delete your account? This cannot be undone.',
    deleteAccountAction: 'Delete my account',
    deleteAccountSaving: 'Deleting account...',
    deleteAccountError: 'Could not delete the account.',
    primaryFounderDeleteBlocked: 'The primary founder account cannot be deleted.',
    avatarLeaf: 'Leaf',
    avatarSeed: 'Seed',
    avatarSun: 'Sun',
    avatarFlower: 'Flower',
    avatarTree: 'Tree',
    avatarWheat: 'Wheat',
  },
} as const

function getApiMessage(body: unknown, fallback: string) {
  if (typeof body !== 'object' || body === null || !('message' in body)) return fallback
  const message = (body as { message?: unknown }).message
  if (typeof message === 'string') return message
  if (Array.isArray(message)) return message.filter((item): item is string => typeof item === 'string').join(' ')
  return fallback
}

const currentYear = new Date().getFullYear()

type SiteFooterProps = {
  language: Language
  slogan: string
  onNavigate: (path: string) => void
  user: User | null
}

function SiteFooter({ language, slogan, onNavigate, user }: SiteFooterProps) {
  const links = [
    { path: '/', ar: 'الرئيسية', en: 'Home' },
    { path: '/play', ar: 'التدريب', en: 'Practice' },
    { path: '/duel', ar: 'المواجهة', en: 'Duel' },
    { path: '/leaderboard', ar: 'المتصدرون', en: 'Leaderboard' },
    { path: '/tournaments', ar: 'البطولات', en: 'Tournaments' },
    { path: '/library', ar: 'المكتبة التعليمية', en: 'Learning library' },
    { path: '/chat', ar: 'الدردشة', en: 'Chat' },
    { path: '/assistant', ar: 'المعلّم الذكي', en: 'AI tutor' },
    { path: '/profile', ar: 'الملف الشخصي', en: 'My profile' },
    { path: '/admin', ar: 'الإدارة (للمؤسس فقط)', en: 'Administration (founder only)' },
  ]

  return (
    <footer className="footer site-footer">
      <div className="footer-main">
        <section className="footer-brand-block">
          <a className="brand footer-brand" href="/" onClick={(event) => { event.preventDefault(); onNavigate('/') }}>
            <img className="brand-logo" src="/agri-battle-logo.jpg" alt="AGRI BATTLE" />
          </a>
          <p>{language === 'ar'
            ? 'منصة تعليم ومنافسة زراعية تجمع التدريب والمواجهات والمحتوى التعليمي في مكان واحد.'
            : 'An agricultural learning and competition platform bringing practice, duels, and learning resources together.'}</p>
          <span className="footer-slogan">{slogan}</span>
        </section>

        <nav className="footer-site-links" aria-label={language === 'ar' ? 'روابط الموقع' : 'Site links'}>
          <h2>{language === 'ar' ? 'روابط الموقع' : 'Explore AGRI BATTLE'}</h2>
          <div className="footer-link-grid">
            {links
              .filter((link) => link.path !== '/admin' || (user !== null && user.role !== 'PLAYER'))
              .map((link) => (
                <a key={link.path} href={link.path} onClick={(event) => { event.preventDefault(); onNavigate(link.path) }}>
                  {language === 'ar' ? link.ar : link.en}
                </a>
              ))}
          </div>
        </nav>

        <section className="footer-contact">
          <div className="footer-contact-main">
            <div className="footer-contact-copy">
              <h2>{language === 'ar' ? 'تواصل معنا' : 'Contact'}</h2>
              <p>{language === 'ar' ? 'للاستفسارات والدعم، راسلنا مباشرة عبر واتساب.' : 'For questions or support, message us directly on WhatsApp.'}</p>
              <a className="footer-contact-link" href="https://wa.me/201004873824" target="_blank" rel="noopener noreferrer">
                <span aria-hidden="true">↗</span> +20 1004873824
              </a>
            </div>
            <img className="footer-contact-tech-logo" src="/a-tech-logo.png" alt="A-TECH" />
          </div>
          <p className="footer-developer-credit">
            {language === 'ar' ? 'تم الإنشاء بواسطة' : 'Created by'} <strong>A-TECH</strong>
            <span className="footer-founder-credit"> · ٵ̷ ل̷ح̷د̷ِٵ̷ د̷ِو</span>
          </p>
        </section>

      </div>
      <div className="footer-bottom">
        <span>© {currentYear} AGRI BATTLE · {language === 'ar' ? 'جميع الحقوق محفوظة' : 'All rights reserved'}</span>
      </div>
    </footer>
  )
}

function App() {
  const [path, setPath] = useState(() => window.location.pathname)
  const [appearanceOpen, setAppearanceOpen] = useState(false)
  const [language, setLanguage] = useState<Language>(() =>
    localStorage.getItem('agri-language') === 'en' ? 'en' : 'ar',
  )
  const initialAuthUrl = new URLSearchParams(window.location.search)
  const [theme, setTheme] = useState<Theme>(() =>
    localStorage.getItem('agri-theme') === 'light' ? 'light' : 'dark',
  )
  const [accentColor, setAccentColor] = useState(() => {
    const storedColor = localStorage.getItem('agri-accent-color')
    if (!storedColor || storedColor === '#d5ad63') return '#8757f2'
    return /^#[\da-fA-F]{6}$/.test(storedColor) ? storedColor : '#8757f2'
  })
  const [fontScale, setFontScale] = useState(() => {
    const storedScale = Number(localStorage.getItem('agri-font-scale') ?? '1')
    return Number.isFinite(storedScale) ? Math.min(1.15, Math.max(0.9, storedScale)) : 1
  })
  const [modal, setModal] = useState<ModalKind>(() => initialAuthUrl.has('password_reset')
    ? 'reset-password'
    : window.location.pathname === '/register' || window.location.pathname === '/login'
      ? 'account'
      : null)
  const [accountMode, setAccountMode] = useState<AccountMode>(() =>
    window.location.pathname === '/register' ? 'register' : 'login',
  )
  const [apiState, setApiState] = useState<ApiState>('checking')
  const [user, setUser] = useState<User | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [headerAvatar, setHeaderAvatar] = useState<(Pick<Profile, 'avatarKey' | 'avatarUrl'> & { userId: string }) | null>(null)
  const [siteDesign, setSiteDesign] = useState<SiteDesign>(DEFAULT_SITE_DESIGN)
  const [publishedSiteDesign, setPublishedSiteDesign] = useState<SiteDesign>(DEFAULT_SITE_DESIGN)
  const [siteDesignEditing, setSiteDesignEditing] = useState(false)
  const [publishingSiteDesign, setPublishingSiteDesign] = useState(false)
  const [siteDesignError, setSiteDesignError] = useState('')
  const [siteDesignNotice, setSiteDesignNotice] = useState('')
  const [savingProfile, setSavingProfile] = useState(false)
  const [profileError, setProfileError] = useState('')
  const [profileSaved, setProfileSaved] = useState(false)
  const [passwordError, setPasswordError] = useState('')
  const [passwordChanged, setPasswordChanged] = useState(false)
  const [savingPassword, setSavingPassword] = useState(false)
  const [currentProfilePasswordVisible, setCurrentProfilePasswordVisible] = useState(false)
  const [newProfilePasswordVisible, setNewProfilePasswordVisible] = useState(false)
  const [deletingAccount, setDeletingAccount] = useState(false)
  const [deleteAccountError, setDeleteAccountError] = useState('')
  const [passwordVisible, setPasswordVisible] = useState(false)
  const [avatarFile, setAvatarFile] = useState<File | null>(null)
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null)
  const [savingAvatar, setSavingAvatar] = useState(false)
  const [photoViewer, setPhotoViewer] = useState<{ src: string; alt: string } | null>(null)
  const [memberIdCopied, setMemberIdCopied] = useState(false)
  const [founderName, setFounderName] = useState<string | null>(null)
  const [accountError, setAccountError] = useState('')
  const [submittingAccount, setSubmittingAccount] = useState(false)
  const [emailRecoveryAvailable, setEmailRecoveryAvailable] = useState(false)
  const [recoveryEmail, setRecoveryEmail] = useState('')
  const [recoverySubmitting, setRecoverySubmitting] = useState(false)
  const [recoveryMessage, setRecoveryMessage] = useState('')
  const [recoveryError, setRecoveryError] = useState('')
  const [passwordResetToken, setPasswordResetToken] = useState(() => initialAuthUrl.get('password_reset') ?? '')
  const [resetPasswordVisible, setResetPasswordVisible] = useState(false)
  const [guestActive, setGuestActive] = useState(false)
  const [chatAvailable, setChatAvailable] = useState(false)
  const [chatMode, setChatMode] = useState<'local' | 'ai'>('local')
  const [chatOpen, setChatOpen] = useState(false)
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([])
  const [chatDraft, setChatDraft] = useState('')
  const [chatError, setChatError] = useState('')
  const [sendingChat, setSendingChat] = useState(false)
  const chatEndRef = useRef<HTMLDivElement>(null)
  const t = translations[language]

  useEffect(() => {
    const url = new URL(window.location.href)
    if (url.searchParams.has('password_reset')) {
      url.searchParams.delete('password_reset')
      window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`)
    }
  }, [])

  useEffect(() => {
    const handlePopState = () => setPath(window.location.pathname)
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [])

  const navigate = (nextPath: string) => {
    if (window.location.pathname !== nextPath) window.history.pushState(null, '', nextPath)
    setPath(nextPath)
    document.querySelector('.main-nav')?.classList.remove('nav-open')
    window.scrollTo(0, 0)
  }

  const closeModal = () => {
    setModal(null)
    if (path === '/register' || path === '/login') navigate('/')
  }

  const shellStyle: CSSProperties & { '--user-accent': string; '--ui-zoom': string } = {
    '--user-accent': accentColor,
    '--ui-zoom': String(fontScale),
  }
  const appearanceStyle: CSSProperties & { '--gold': string } = { '--gold': accentColor }
  const pageOverview = [
    {
      path: '/play',
      icon: '◈',
      title: language === 'ar' ? 'التدريب الزراعي' : 'Agriculture practice',
      description: language === 'ar' ? 'راجع معلوماتك عبر أسئلة من بنك المنصة، من دون نقاط ترتيب رسمية.' : 'Practice with questions from the platform bank, without official ranking points.',
      action: language === 'ar' ? 'ابدأ التدريب' : 'Start practicing',
    },
    {
      path: '/duel',
      icon: '⚔',
      title: language === 'ar' ? 'المواجهة الفردية' : 'One-on-one duel',
      description: language === 'ar' ? 'نافس لاعبًا آخر، وتُحسم الإجابات والنتائج على الخادم.' : 'Compete with another player; answers and results are verified by the server.',
      action: language === 'ar' ? 'ابحث عن خصم' : 'Find an opponent',
    },
    {
      path: '/leaderboard',
      icon: '♛',
      title: language === 'ar' ? 'المتصدرون' : 'Leaderboard',
      description: language === 'ar' ? 'تابع النقاط والانتصارات المسجلة في المواجهات المكتملة.' : 'See points and wins recorded in completed duels.',
      action: language === 'ar' ? 'اعرض الترتيب' : 'View rankings',
    },
    {
      path: '/tournaments',
      icon: '🏆',
      title: language === 'ar' ? 'البطولات' : 'Tournaments',
      description: language === 'ar' ? 'لا توجد بطولات متاحة للتسجيل الآن.' : 'No tournaments are open for registration right now.',
      action: language === 'ar' ? 'عرض البطولات' : 'View tournaments',
    },
    {
      path: '/library',
      icon: '📚',
      title: language === 'ar' ? 'المكتبة الزراعية' : 'Agriculture library',
      description: language === 'ar' ? 'مكان للكتب والدروس والشروحات والمواد التعليمية التي يضيفها المؤسس.' : 'A home for books, lessons, explanations, and learning resources added by the founder.',
      action: language === 'ar' ? 'تصفّح المكتبة' : 'Browse the library',
    },
    {
      path: '/chat',
      icon: '◉',
      title: language === 'ar' ? 'الدردشة العامة' : 'Public chat',
      description: language === 'ar' ? 'تواصل مع مجتمع المنصة؛ إرسال الرسائل متاح للأعضاء المسجلين.' : 'Connect with the community; sending messages is available to registered members.',
      action: language === 'ar' ? 'افتح الدردشة' : 'Open chat',
    },
    {
      path: '/assistant',
      icon: '✦',
      title: language === 'ar' ? 'المعلّم الزراعي' : 'Agriculture tutor',
      description: language === 'ar' ? 'اسأل عن موضوعات زراعية واحصل على شرح محلي أو إجابات AI عند تفعيله.' : 'Ask about agriculture and get local explanations or AI answers when configured.',
      action: language === 'ar' ? 'اسأل المعلّم' : 'Ask the tutor',
    },
    {
      path: '/profile',
      icon: '◎',
      title: language === 'ar' ? 'الملف الشخصي' : 'Profile',
      description: language === 'ar' ? 'تحكم في بياناتك وصورتك وكلمة مرورك وإعدادات الحساب.' : 'Manage your details, avatar, password, and account settings.',
      action: language === 'ar' ? 'افتح ملفك' : 'Open your profile',
    },
    {
      path: '/admin',
      icon: '⚙',
      title: language === 'ar' ? 'لوحة الإدارة' : 'Admin dashboard',
      description: language === 'ar' ? 'إدارة الحسابات والأسئلة والامتحانات والمواد والدردشة؛ للأدمن والمؤسس.' : 'Manage accounts, questions, exams, resources, and chat; admin and founder access.',
      action: language === 'ar' ? 'افتح لوحة الإدارة' : 'Open admin',
    },
  ]

  useEffect(() => {
    document.documentElement.lang = language
    document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr'
    localStorage.setItem('agri-language', language)
  }, [language])

  useEffect(() => {
    let active = true
    void fetch('/api/admin/design/published', { cache: 'no-store' })
      .then(async (response) => {
        const body = await response.json() as { design?: unknown; message?: unknown }
        if (!response.ok || !isSiteDesign(body.design)) {
          throw new Error(getApiMessage(body, 'Could not load site design.'))
        }
        if (active) {
          setSiteDesign(body.design)
          setPublishedSiteDesign(body.design)
        }
      })
      .catch((error: unknown) => {
        if (active) setSiteDesignError(error instanceof Error ? error.message : 'Could not load site design.')
      })
    return () => { active = false }
  }, [])

  useEffect(() => {
    document.body.dataset.theme = theme
    localStorage.setItem('agri-theme', theme)
  }, [theme])

  useEffect(() => {
    localStorage.setItem('agri-accent-color', accentColor)
  }, [accentColor])

  useEffect(() => {
    localStorage.setItem('agri-font-scale', String(fontScale))
  }, [fontScale])

  useEffect(() => {
    let active = true

    async function loadPlatformData() {
      const retryDelays = [500, 1_000, 2_000, 4_000]
      for (let attempt = 0; attempt <= retryDelays.length; attempt += 1) {
        if (!active) return
        try {
          const [healthResponse, summaryResponse, userResponse] = await Promise.all([
            fetch('/api/health'),
            fetch('/api/public/summary'),
            fetch('/api/auth/me', { credentials: 'same-origin' }),
          ])
          if (!healthResponse.ok || !summaryResponse.ok || !userResponse.ok) {
            throw new Error('Backend response was not successful.')
          }

          const summary = await summaryResponse.json() as {
            founder: { displayName: string } | null
            chatbotAvailable: boolean
            chatbotMode: 'local' | 'ai'
            emailRecoveryAvailable: boolean
          }
          const session = await userResponse.json() as { user: User | null }
          if (!active) return
          setFounderName(summary.founder?.displayName ?? null)
          setChatAvailable(summary.chatbotAvailable)
          setChatMode(summary.chatbotMode)
          setEmailRecoveryAvailable(summary.emailRecoveryAvailable)
          setUser(session.user)
          if (session.user && !new URLSearchParams(window.location.search).has('password_reset')) setModal('welcome')
          setApiState('online')
          return
        } catch {
          if (!active) return
          if (attempt === retryDelays.length) {
            setApiState('offline')
            return
          }
          await new Promise((resolve) => window.setTimeout(resolve, retryDelays[attempt]))
        }
      }
    }

    void loadPlatformData()
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (!user) return
    let active = true
    let requestInFlight = false
    const refreshSessionPresence = async () => {
      if (!active || requestInFlight || document.visibilityState !== 'visible') return
      requestInFlight = true
      try {
        const response = await fetch('/api/auth/me', {
          credentials: 'same-origin',
          cache: 'no-store',
        })
        if (!response.ok) {
          if (active) setApiState('offline')
          return
        }
        const session = await response.json() as { user: User | null }
        if (!active) return
        if (!session.user) setUser(null)
        setApiState('online')
      } catch {
        if (active) setApiState('offline')
      } finally {
        requestInFlight = false
      }
    }
    const timer = window.setInterval(() => void refreshSessionPresence(), 30_000)
    document.addEventListener('visibilitychange', refreshSessionPresence)
    return () => {
      active = false
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refreshSessionPresence)
    }
  }, [user])

  const headerUserId = user?.id
  useEffect(() => {
    if (!headerUserId) return
    let active = true
    void fetch('/api/profile/me', { credentials: 'same-origin' })
      .then(async (response) => {
        const body = await response.json() as { profile?: Profile; message?: unknown }
        if (!response.ok || !body.profile) throw new Error(getApiMessage(body, t.accountError))
        if (active) setHeaderAvatar({
          userId: headerUserId,
          avatarKey: body.profile.avatarKey,
          avatarUrl: body.profile.avatarUrl,
        })
      })
      .catch(() => {
        if (active) setHeaderAvatar(null)
      })

    return () => { active = false }
  }, [headerUserId, t.accountError])

  useEffect(() => {
    if (path !== '/profile' || user?.id === undefined) return
    let active = true
    void fetch('/api/profile/me', { credentials: 'same-origin' })
      .then(async (response) => {
        const body = await response.json() as { profile?: Profile; message?: unknown }
        if (!response.ok || !body.profile) throw new Error(getApiMessage(body, t.profileLoad))
        if (active) setProfile(body.profile)
      })
      .catch((error: unknown) => {
        if (active) setProfileError(error instanceof Error ? error.message : t.profileLoad)
      })
    return () => { active = false }
  }, [path, user?.id, language, t.profileLoad])

  useEffect(() => {
    return () => {
      if (avatarPreview) URL.revokeObjectURL(avatarPreview)
    }
  }, [avatarPreview])

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [chatMessages, chatError])

  const enterAsGuest = () => {
    setGuestActive(true)
    setModal('guest')
  }

  const openAccount = (mode: AccountMode) => {
    setAccountMode(mode)
    setAccountError('')
    setRecoveryError('')
    setRecoveryMessage('')
    setPasswordVisible(false)
    setModal('account')
  }

  const openProfile = () => {
    if (!user) return
    setProfile(null)
    setProfileError('')
    setProfileSaved(false)
    setPasswordError('')
    setPasswordChanged(false)
    setDeleteAccountError('')
    navigate('/profile')
  }

  const copyMemberId = async () => {
    if (!profile) return
    try {
      await navigator.clipboard.writeText(profile.id)
      setMemberIdCopied(true)
      window.setTimeout(() => setMemberIdCopied(false), 2000)
    } catch (error) {
      setProfileError(error instanceof Error ? error.message : t.accountError)
    }
  }

  const saveProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!profile) return
    setSavingProfile(true)
    setProfileError('')
    setProfileSaved(false)
    const formData = new FormData(event.currentTarget)
    const payload = {
      displayName: String(formData.get('displayName') ?? ''),
      bio: String(formData.get('bio') ?? ''),
      phoneNumber: String(formData.get('phoneNumber') ?? ''),
      avatarKey: profile.avatarKey,
    }

    try {
      const response = await fetch('/api/profile/me', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(payload),
      })
      const body = await response.json() as { profile?: Profile; message?: unknown }
      const updatedProfile = body.profile
      if (!response.ok || !updatedProfile) {
        throw new Error(getApiMessage(body, t.accountError))
      }
      setProfile(updatedProfile)
      setHeaderAvatar({ userId: updatedProfile.id, avatarKey: updatedProfile.avatarKey, avatarUrl: updatedProfile.avatarUrl })
      setUser((current) => current ? { ...current, displayName: updatedProfile.displayName } : current)
      setProfileSaved(true)
    } catch (error) {
      setProfileError(error instanceof Error ? error.message : t.accountError)
    } finally {
      setSavingProfile(false)
    }
  }

  const uploadAvatar = async () => {
    if (!avatarFile) return
    setSavingAvatar(true)
    setProfileError('')
    const formData = new FormData()
    formData.append('file', avatarFile)
    try {
      const response = await fetch('/api/profile/me/avatar', {
        method: 'POST',
        credentials: 'same-origin',
        body: formData,
      })
      const body = await response.json() as { profile?: Profile; message?: unknown }
      if (!response.ok || !body.profile) {
        throw new Error(getApiMessage(body, t.accountError))
      }
      setProfile(body.profile)
      setHeaderAvatar({ userId: body.profile.id, avatarKey: body.profile.avatarKey, avatarUrl: body.profile.avatarUrl })
      setAvatarFile(null)
      setAvatarPreview(null)
      setProfileSaved(true)
    } catch (error) {
      setProfileError(error instanceof Error ? error.message : t.accountError)
    } finally {
      setSavingAvatar(false)
    }
  }

  const removeAvatar = async () => {
    setProfileError('')
    try {
      const response = await fetch('/api/profile/me/avatar', {
        method: 'DELETE',
        credentials: 'same-origin',
      })
      const body = await response.json() as { profile?: Profile; message?: unknown }
      if (!response.ok || !body.profile) throw new Error(getApiMessage(body, t.accountError))
      setProfile(body.profile)
      setHeaderAvatar({ userId: body.profile.id, avatarKey: body.profile.avatarKey, avatarUrl: body.profile.avatarUrl })
      setAvatarFile(null)
      setAvatarPreview(null)
    } catch (error) {
      setProfileError(error instanceof Error ? error.message : t.accountError)
    }
  }

  const changePassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSavingPassword(true)
    setPasswordError('')
    setPasswordChanged(false)
    const formElement = event.currentTarget
    const formData = new FormData(formElement)
    try {
      const response = await fetch('/api/profile/me/password', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          currentPassword: String(formData.get('currentPassword') ?? ''),
          newPassword: String(formData.get('newPassword') ?? ''),
        }),
      })
      const body = await response.json() as { message?: unknown }
      if (!response.ok) throw new Error(getApiMessage(body, t.accountError))
      formElement.reset()
      setPasswordChanged(true)
    } catch (error) {
      setPasswordError(error instanceof Error ? error.message : t.accountError)
    } finally {
      setSavingPassword(false)
    }
  }

  const deleteAccount = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!window.confirm(t.deleteAccountConfirm)) return

    const formData = new FormData(event.currentTarget)
    setDeletingAccount(true)
    setDeleteAccountError('')
    try {
      const response = await fetch('/api/profile/me', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          currentPassword: String(formData.get('currentPassword') ?? ''),
        }),
      })
      const body = await response.json() as { success?: boolean; message?: unknown }
      if (!response.ok || !body.success) {
        throw new Error(getApiMessage(body, t.deleteAccountError))
      }
      setUser(null)
      setProfile(null)
      setAvatarFile(null)
      setAvatarPreview(null)
      setGuestActive(false)
      navigate('/')
    } catch (error) {
      setDeleteAccountError(error instanceof Error ? error.message : t.deleteAccountError)
    } finally {
      setDeletingAccount(false)
    }
  }

  const submitAccount = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSubmittingAccount(true)
    setAccountError('')
    const formData = new FormData(event.currentTarget)
    const payload: Record<string, string> = {
      email: String(formData.get('email') ?? ''),
      password: String(formData.get('password') ?? ''),
    }
    if (accountMode === 'register') {
      payload.displayName = String(formData.get('displayName') ?? '')
      payload.phoneNumber = String(formData.get('phoneNumber') ?? '')
    }

    try {
      const response = await fetch(`/api/auth/${accountMode}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(payload),
      })
      const body = await response.json() as { user?: User; message?: unknown }
      if (!response.ok || !body.user) {
        throw new Error(getApiMessage(body, t.accountError))
      }
      setUser(body.user)
      setGuestActive(false)
      setModal('welcome')
      if (path === '/register' || path === '/login') navigate('/')
    } catch (error) {
      setAccountError(error instanceof Error ? error.message : t.accountError)
    } finally {
      setSubmittingAccount(false)
    }
  }

  const requestPasswordReset = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setRecoverySubmitting(true)
    setRecoveryError('')
    setRecoveryMessage('')
    try {
      const response = await fetch('/api/auth/password-reset/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: recoveryEmail }),
      })
      const body = await response.json() as { message?: unknown }
      if (!response.ok) throw new Error(getApiMessage(body, t.accountError))
      setRecoveryMessage(t.resetLinkSent)
    } catch (error) {
      setRecoveryError(error instanceof Error ? error.message : t.accountError)
    } finally {
      setRecoverySubmitting(false)
    }
  }

  const confirmPasswordReset = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const formData = new FormData(event.currentTarget)
    setRecoverySubmitting(true)
    setRecoveryError('')
    setRecoveryMessage('')
    try {
      const response = await fetch('/api/auth/password-reset/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token: passwordResetToken,
          newPassword: String(formData.get('newPassword') ?? ''),
        }),
      })
      const body = await response.json() as { success?: boolean; message?: unknown }
      if (!response.ok || !body.success) throw new Error(getApiMessage(body, t.invalidReset))
      setPasswordResetToken('')
      setResetPasswordVisible(false)
      setAccountMode('login')
      setRecoveryMessage(t.resetPasswordDone)
      setModal('account')
    } catch (error) {
      setRecoveryError(error instanceof Error ? error.message : t.invalidReset)
    } finally {
      setRecoverySubmitting(false)
    }
  }

  const logout = async () => {
    try {
      const response = await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
      })
      if (!response.ok) throw new Error(t.accountError)
      setUser(null)
      setProfile(null)
      setAccountError('')
      setGuestActive(false)
    } catch {
      setAccountError(t.accountError)
    }
  }

  const sendChatMessage = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const content = chatDraft.trim()
    if (!content || sendingChat || !chatAvailable) return

    const history = chatMessages.map(({ role, content: messageContent }) => ({ role, content: messageContent }))
    const nextMessages = [...history, { role: 'user' as const, content }].slice(-20)
    setChatMessages(nextMessages)
    setChatDraft('')
    setChatError('')
    setSendingChat(true)
    try {
      const response = await fetch('/api/chatbot/message', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assistantType: 'support', messages: nextMessages }),
      })
      let body: (ChatMessage & { message?: unknown; mode?: 'local' | 'ai' }) | null = null
      try {
        body = await response.json() as ChatMessage & { message?: unknown; mode?: 'local' | 'ai' }
      } catch {
        throw new Error(t.chatUnavailable)
      }
      if (!body) throw new Error(t.chatUnavailable)
      if (!response.ok || body.role !== 'assistant' || !body.content) {
        throw new Error(getApiMessage(body, t.accountError))
      }
      if (body.mode) setChatMode(body.mode)
      setChatMessages((messages) => [...messages, { role: body.role, content: body.content }])
    } catch (error) {
      setChatError(error instanceof Error ? error.message : t.accountError)
    } finally {
      setSendingChat(false)
    }
  }

  const publishSiteDesign = async () => {
    setPublishingSiteDesign(true)
    setSiteDesignError('')
    setSiteDesignNotice('')
    try {
      const response = await fetch('/api/admin/design', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(siteDesign),
      })
      const body = await response.json() as { design?: unknown; message?: unknown }
      if (!response.ok || !isSiteDesign(body.design)) {
        throw new Error(getApiMessage(body, language === 'ar' ? 'تعذّر نشر التصميم.' : 'Could not publish the design.'))
      }
      setSiteDesign(body.design)
      setPublishedSiteDesign(body.design)
      setSiteDesignNotice(language === 'ar' ? 'تم نشر التصميم لكل زوار الموقع.' : 'The design is now published for all visitors.')
    } catch (error) {
      setSiteDesignError(error instanceof Error ? error.message : (language === 'ar' ? 'تعذّر نشر التصميم.' : 'Could not publish the design.'))
    } finally {
      setPublishingSiteDesign(false)
    }
  }

  const discardSiteDesignPreview = () => {
    setSiteDesign(publishedSiteDesign)
    setSiteDesignEditing(false)
    setSiteDesignError('')
    setSiteDesignNotice('')
  }

  return (
    <main className="site-shell" dir={language === 'ar' ? 'rtl' : 'ltr'} data-theme={theme} data-page={path} style={shellStyle}>
      <style>{siteDesignCss(siteDesign)}</style>
      <header className="topbar">
        <a className="brand" href="/" aria-label="AGRI BATTLE" onClick={(event) => {
          event.preventDefault()
          navigate('/')
        }}>
          <img className="brand-logo" src="/agri-battle-logo.jpg" alt="" />
        </a>

        <nav className="main-nav" aria-label={language === 'ar' ? 'القائمة الرئيسية' : 'Main navigation'}>
          <a className={path === '/' ? 'active' : ''} href="/" onClick={(event) => { event.preventDefault(); navigate('/') }}>{t.navHome}</a>
          <a className={path === '/play' ? 'active' : ''} href="/play" onClick={(event) => { event.preventDefault(); navigate('/play') }}>{t.navModes}</a>
          <a className={path === '/duel' ? 'active' : ''} href="/duel" onClick={(event) => { event.preventDefault(); navigate('/duel') }}>{t.navDuel}</a>
          <a className={path === '/leaderboard' ? 'active' : ''} href="/leaderboard" onClick={(event) => { event.preventDefault(); navigate('/leaderboard') }}>{t.navLeaders}</a>
          <a className={path === '/tournaments' ? 'active' : ''} href="/tournaments" onClick={(event) => { event.preventDefault(); navigate('/tournaments') }}>{t.navAbout}</a>
          <a className={path === '/library' ? 'active' : ''} href="/library" onClick={(event) => { event.preventDefault(); navigate('/library') }}>{t.navLibrary}</a>
          <a className={path === '/chat' ? 'active' : ''} href="/chat" onClick={(event) => { event.preventDefault(); navigate('/chat') }}>{t.navChat}</a>
          <a className={path === '/assistant' ? 'active' : ''} href="/assistant" onClick={(event) => { event.preventDefault(); navigate('/assistant') }}>{t.navTutor}</a>
          {user && user.role !== 'PLAYER' && <a className={path.startsWith('/admin') ? 'active' : ''} href="/admin" onClick={(event) => { event.preventDefault(); navigate('/admin') }}>{t.navAdmin}</a>}
        </nav>

        <div className="top-actions">
          {user ? (
            <>
              <button
                className="profile-user-chip profile-open"
                onClick={() => void openProfile()}
                aria-label={language === 'ar' ? `الملف الشخصي لـ ${user.displayName}` : `${user.displayName}'s profile`}
                title={user.displayName}
              >
                <span className="profile-avatar-button">
                  {headerAvatar?.userId === user.id && headerAvatar.avatarUrl ? (
                    <img
                      src={headerAvatar.avatarUrl}
                      alt=""
                      onError={() => setHeaderAvatar((current) => current ? { ...current, avatarUrl: null } : null)}
                    />
                  ) : avatarOptions.find((option) => option.key === (headerAvatar?.userId === user.id ? headerAvatar.avatarKey : undefined))?.icon ?? '🌿'}
                </span>
                <span className="profile-header-name">{user.displayName}</span>
              </button>
              <button className="button button-quiet login-button" onClick={() => void logout()}>{t.logout}</button>
            </>
          ) : (
            <>
              {guestActive && <span className="guest-indicator">{t.guestBadge}</span>}
              <button className="button button-quiet login-button" onClick={() => openAccount('login')}>{t.login}</button>
              <a className="button button-primary header-join" href="/register" onClick={(event) => {
                event.preventDefault()
                openAccount('register')
              }}>
                {t.register} <span aria-hidden="true">↗</span>
              </a>
            </>
          )}
          <a
            className="button button-primary header-download"
            href="/download"
            onClick={(event) => { event.preventDefault(); navigate('/download') }}
          >
            {t.downloadApp}
          </a>
          <button
            className="utility-button"
            aria-label={theme === 'dark' ? t.themeLight : t.themeDark}
            title={theme === 'dark' ? t.themeLight : t.themeDark}
            onClick={() => setTheme((current) => current === 'dark' ? 'light' : 'dark')}
          >
            {theme === 'dark' ? '☼' : '☾'}
          </button>
          <button
            className="utility-button appearance-toggle"
            aria-label={t.appearanceSettings}
            aria-expanded={appearanceOpen}
            title={t.appearanceSettings}
            onClick={() => setAppearanceOpen((open) => !open)}
          >
            Aa
          </button>
          <button
            className="language-button"
            aria-label={t.switchLanguage}
            title={t.language}
            onClick={() => setLanguage((current) => current === 'ar' ? 'en' : 'ar')}
          >
            {t.switchLanguage}
          </button>
          <button
            className="menu-toggle"
            aria-label={language === 'ar' ? 'القائمة' : 'Menu'}
            onClick={() => document.querySelector('.main-nav')?.classList.toggle('nav-open')}
          >
            <span /><span />
          </button>
        </div>
      </header>

      {path !== '/' && (
        <div className="page-home-return">
          <button className="button button-outline" type="button" onClick={() => navigate('/')}>
            <span aria-hidden="true">⌂</span>{t.backHome}
          </button>
        </div>
      )}

      {appearanceOpen && createPortal(
        <section
          className="appearance-panel"
          data-theme={theme}
          aria-label={t.appearanceSettings}
          style={appearanceStyle}
        >
          <div className="appearance-panel-heading">
            <strong>{t.appearanceSettings}</strong>
            <button type="button" aria-label={t.close} onClick={() => setAppearanceOpen(false)}>×</button>
          </div>
          <div className="appearance-setting">
            <span>{t.palette}</span>
            <div className="accent-swatches">
              {accentOptions.map((option) => (
                <button
                  type="button"
                  key={option.value}
                  className={accentColor === option.value ? 'accent-swatch selected' : 'accent-swatch'}
                  style={{ backgroundColor: option.value }}
                  aria-label={language === 'ar' ? option.ar : option.en}
                  aria-pressed={accentColor === option.value}
                  onClick={() => setAccentColor(option.value)}
                />
              ))}
              <label className="custom-accent" title={t.customColor}>
                <span aria-hidden="true">＋</span>
                <input
                  type="color"
                  value={accentColor}
                  aria-label={t.customColor}
                  onChange={(event) => setAccentColor(event.target.value)}
                />
              </label>
            </div>
          </div>
          <div className="appearance-setting text-scale-setting">
            <span>{t.textScale}</span>
            <div>
              <button
                type="button"
                aria-label={t.decreaseText}
                disabled={fontScale <= 0.9}
                onClick={() => setFontScale((current) => Math.max(0.9, Number((current - 0.05).toFixed(2))))}
              >A−</button>
              <output>{Math.round(fontScale * 100)}%</output>
              <button
                type="button"
                aria-label={t.increaseText}
                disabled={fontScale >= 1.15}
                onClick={() => setFontScale((current) => Math.min(1.15, Number((current + 0.05).toFixed(2))))}
              >A+</button>
            </div>
          </div>
        </section>,
        document.body,
      )}

      {path === '/' ? (
      <>
      <section className="hero-section" id="home">
        <div className="hero-copy">
          <div className="eyebrow"><span className="live-dot" /> {t.challenge}</div>
          <h1>{t.titleLead} <span>{t.titleRed}</span><br />{t.titleMiddle} <span className="gold-text">{t.titleGold}</span></h1>
          <p className="hero-message">{t.welcome}</p>
          <div className="hero-actions">
            {user ? (
              <a className="button button-outline button-large" href="/play" onClick={(event) => { event.preventDefault(); navigate('/play') }}>
                {t.startPractice} <span className="arrow" aria-hidden="true">←</span>
              </a>
            ) : (
              <button className="button button-primary button-large" onClick={enterAsGuest}>
                {t.enterGuest} <span className="arrow" aria-hidden="true">←</span>
              </button>
            )}
            <a className="button button-outline button-large" href="/play" onClick={(event) => { event.preventDefault(); navigate('/play') }}>{t.explore} <span aria-hidden="true">⌄</span></a>
          </div>
        </div>

        <div className="hero-art" aria-label={language === 'ar' ? 'رسم توضيحي لمنصة التتويج' : 'Illustration of the winners podium'}>
          <div className="arena-hud">
            <span className="arena-name"><i /> {language === 'ar' ? 'ساحة AGRI BATTLE' : 'AGRI BATTLE ARENA'}</span>
            <span className="arena-season">{language === 'ar' ? 'البداية من هنا' : 'SEASON ONE'}</span>
          </div>
          <div className="art-glow" />
          <div className="orbit orbit-one" />
          <div className="orbit orbit-two" />
          <div className="spark spark-one">✦</div>
          <div className="spark spark-two">✧</div>
          <div className="art-caption"><span className="caption-line" /> {language === 'ar' ? 'طريقك للقمة يبدأ هنا' : 'Your climb starts here'}</div>
          <div className="podium-scene">
            <div className="podium-place place-second">
              <div className="podium-person person-second" aria-hidden="true"><span className="person-head" /><span className="person-body" /></div>
              <div className="podium-name">{language === 'ar' ? 'مركز متاح' : 'Open place'}</div>
              <div className="podium-block"><span>2</span></div>
            </div>
            <div className="podium-place place-first">
              <div className="crown" aria-hidden="true">♛</div>
              <div className="first-place-glow" />
              <div className="podium-placeholder"><span className="placeholder-plus">+</span><span>{language === 'ar' ? 'مكانك هنا' : 'Your place'}</span></div>
              <div className="podium-name first-name">{t.firstPlace}</div>
              <div className="podium-block"><span>1</span></div>
            </div>
            <div className="podium-place place-third">
              <div className="podium-person person-third" aria-hidden="true"><span className="person-head" /><span className="person-body" /></div>
              <div className="podium-name">{language === 'ar' ? 'مركز متاح' : 'Open place'}</div>
              <div className="podium-block"><span>3</span></div>
            </div>
          </div>
          <div className="art-stamp"><span>AB</span><small>{language === 'ar' ? <>كن<br />الأفضل</> : <>BE<br />YOUR BEST</>}</small></div>
          <div className="art-baseline">
            <span>{t.firstPlace}</span>
            <b>{language === 'ar' ? 'بانتظار أول بطل' : 'Waiting for the first champion'}</b>
          </div>
        </div>

        {founderName && <div className="founder-card">
          <div className="founder-seal">
            <img className="founder-avatar-image" src="/founder-avatar.jpeg" alt={founderName} />
            <i aria-hidden="true">✦</i>
          </div>
          <div className="founder-copy">
            <span className="founder-label">{t.founderRole}</span>
            <strong>{founderName}</strong>
          </div>
          <span className="founder-crown" aria-hidden="true">♛</span>
        </div>}
        <a className="scroll-cue" href="/play" onClick={(event) => { event.preventDefault(); navigate('/play') }}><span /> {t.scroll}</a>
      </section>

      <section className="modes-section" id="modes">
        <div className="section-heading">
          <div><span className="section-kicker">{t.startHere}</span><h2>{t.modesTitle} <span>{t.modesGold}</span></h2></div>
          <p>{t.modesDescription}</p>
        </div>
        <div className="mode-grid">
          <article className="mode-card mode-featured">
            <div className="mode-icon">⚔</div><span className="mode-tag">{t.available}</span>
            <h3>{t.duel}</h3><p>{t.duelDescription}</p>
            <a className="mode-link" href="/duel" onClick={(event) => { event.preventDefault(); navigate('/duel') }}>{t.duelStatus} <b>←</b></a><div className="card-decoration">01</div>
          </article>
          <article className="mode-card">
            <div className="mode-icon bot-icon">◈</div><span className="mode-tag">{t.training}</span>
            <h3>{t.bot}</h3><p>{t.botDescription}</p>
            <a className="mode-link" href="/play" onClick={(event) => { event.preventDefault(); navigate('/play') }}>{t.botStatus} <b>←</b></a><div className="card-decoration">02</div>
          </article>
        </div>
      </section>

      <section className="pages-overview-section">
        <div className="section-heading">
          <div>
            <span className="section-kicker">{language === 'ar' ? 'اكتشف المنصة' : 'EXPLORE THE PLATFORM'}</span>
            <h2>{language === 'ar' ? 'كل صفحات AGRI BATTLE' : 'Explore AGRI BATTLE'}</h2>
          </div>
          <p>{language === 'ar' ? 'اختر الصفحة التي تناسبك وانتقل مباشرة إلى التدريب أو التعلّم أو متابعة المنافسة.' : 'Choose a page and jump straight into practice, learning, or competition.'}</p>
        </div>
        <div className="page-overview-grid">
          {pageOverview
            .filter((page) => page.path !== '/admin' || (user !== null && user.role !== 'PLAYER'))
            .map((page) => (
              <article className="page-overview-card" key={page.path}>
                <span className="page-overview-icon" aria-hidden="true">{page.icon}</span>
                <h3>{page.title}</h3>
                <p>{page.description}</p>
                <a className="button button-outline page-overview-link" href={page.path} onClick={(event) => { event.preventDefault(); navigate(page.path) }}>
                  {page.action}<span aria-hidden="true">↗</span>
                </a>
              </article>
            ))}
        </div>
      </section>

      <section className="leaderboard-preview" id="leaderboard">
        <div className="leaderboard-intro">
          <span className="section-kicker">{t.road}</span>
          <h2>{t.firstPlace}<br /><span>{t.waiting}</span></h2>
          <p>{t.rankingDescription}</p>
          <span className="leaderboard-lock">◌ <b>{t.rankingLocked}</b></span>
        </div>
        <div className="leaderboard-card">
          <div className="leaderboard-top">
            <div><span className="section-kicker">{t.hall}</span><h3>{t.leaders}</h3></div>
            <span className="lock-icon" aria-label={t.rankingLocked}>◌</span>
          </div>
          <div className="empty-ranking">
            <div className="ranking-emblem">♛</div>
            <strong>{t.noLeaders}</strong>
            <span>{t.firstMatch}</span>
          </div>
          <div className="ranking-footer"><span>{t.officialUpdates}</span><span>{t.afterMatch}</span></div>
        </div>
      </section>

      <SiteFooter language={language} slogan={t.slogan} onNavigate={navigate} user={user} />
      </>
      ) : path === '/profile' ? (
        <>
        <section className="app-page profile-page">
          <header className="page-heading profile-page-heading">
            <span className="page-kicker">{user?.displayName ?? 'AGRI BATTLE'}</span>
            <h1>{t.profile}</h1>
            <p>{t.profileDescription}</p>
            <button className="button button-outline" type="button" onClick={() => navigate('/')}>{t.profileBack}</button>
          </header>
          {!user ? (
            <div className="page-card access-card">
              <h2>{t.authRequired}</h2>
              <button className="button button-primary" type="button" onClick={() => openAccount('login')}>{t.login}</button>
            </div>
          ) : profile ? (
            <div className="profile-page-grid">
              <section className="page-card profile-page-card">
                <div className="profile-page-identity">
                  <button
                    className="profile-avatar profile-avatar-viewer"
                    type="button"
                    onClick={() => {
                      const photo = avatarPreview ?? profile.avatarUrl
                      if (photo) setPhotoViewer({ src: photo, alt: profile.displayName })
                    }}
                    aria-label={language === 'ar' ? 'تكبير الصورة الشخصية' : 'View profile photo'}
                    disabled={!avatarPreview && !profile.avatarUrl}
                  >
                    {avatarPreview || profile.avatarUrl ? (
                      <img
                        src={avatarPreview ?? profile.avatarUrl ?? ''}
                        alt={profile.displayName}
                        onError={() => setProfile((current) => current ? { ...current, avatarUrl: null } : current)}
                      />
                    ) : avatarOptions.find((option) => option.key === profile.avatarKey)?.icon ?? '🌿'}
                  </button>
                  <div>
                    <span className="section-kicker">{roleName(profile.role, language)}</span>
                    <h2>{profile.displayName}</h2>
                    <small>{profile.email}</small>
                  </div>
                </div>
                <div className="avatar-upload">
                  <label>{t.avatar}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={(event) => {
                        const file = event.target.files?.[0] ?? null
                        setAvatarFile(file)
                        setAvatarPreview(file ? URL.createObjectURL(file) : null)
                      }}
                    />
                  </label>
                  <small>{t.profilePhotoHint}</small>
                  <div className="profile-actions">
                    <button className="button button-outline" type="button" disabled={!avatarFile || savingAvatar} onClick={() => void uploadAvatar()}>
                      {savingAvatar ? t.savingProfile : t.uploadPhoto}
                    </button>
                    {profile.avatarUrl && (
                      <button className="button button-quiet" type="button" onClick={() => void removeAvatar()}>{t.removePhoto}</button>
                    )}
                  </div>
                </div>
                <div className="avatar-field">
                  <span>{t.avatar}</span>
                  <div className="avatar-options" role="radiogroup" aria-label={t.avatar}>
                    {avatarOptions.map((option) => (
                      <button
                        key={option.key}
                        aria-checked={profile.avatarKey === option.key}
                        className={profile.avatarKey === option.key ? 'avatar-option selected' : 'avatar-option'}
                        onClick={() => setProfile((current) => current ? { ...current, avatarKey: option.key } : current)}
                        role="radio"
                        type="button"
                        title={t[option.labelKey]}
                      >
                        <span>{option.icon}</span>
                        <small>{t[option.labelKey]}</small>
                      </button>
                    ))}
                  </div>
                </div>
                <form className="account-form profile-form" onSubmit={(event) => void saveProfile(event)}>
                  <label>{t.displayName}
                    <input name="displayName" type="text" defaultValue={profile.displayName} minLength={2} maxLength={24} readOnly={profile.isPrimaryFounder} required />
                  </label>
                  <label>{t.phoneNumber}
                    <input
                      name="phoneNumber"
                      type="tel"
                      autoComplete="tel"
                      inputMode="tel"
                      pattern="\+?(?:[0-9]|\s|\(|\)|-){7,20}"
                      defaultValue={profile.phoneNumber}
                      placeholder="+20 10 1234 5678"
                      title={t.phoneHint}
                      required
                    />
                  </label>
                  <label>{t.profileBio}
                    <textarea name="bio" defaultValue={profile.bio} maxLength={300} rows={3} />
                  </label>
                  <div className="profile-meta">
                    <span>{t.joined}: {new Date(profile.createdAt).toLocaleDateString(language === 'ar' ? 'ar-EG' : 'en-US')}</span>
                    <span className="profile-member-id"><strong>{t.memberId}</strong><code dir="ltr">{profile.id}</code>
                      <button className="button button-outline" type="button" onClick={() => void copyMemberId()}>
                        {memberIdCopied ? t.idCopied : t.copyId}
                      </button>
                    </span>
                  </div>
                  {profileError && <p className="form-error" role="alert">{profileError}</p>}
                  {profileSaved && <p className="profile-feedback" role="status">{t.profileUpdated}</p>}
                  <button className="button button-primary" disabled={savingProfile} type="submit">
                    {savingProfile ? t.savingProfile : t.saveProfile}
                  </button>
                </form>
              </section>
              <form className="page-card profile-page-card profile-password-form" onSubmit={(event) => void changePassword(event)}>
                <span className="section-kicker">{t.profile}</span>
                <h2>{t.passwordChangeTitle}</h2>
                <label>{t.currentPassword}
                  <div className="password-input-row">
                    <input name="currentPassword" type={currentProfilePasswordVisible ? 'text' : 'password'} autoComplete="current-password" maxLength={128} required />
                    <button className="password-visibility" type="button" aria-pressed={currentProfilePasswordVisible} onClick={() => setCurrentProfilePasswordVisible((visible) => !visible)}>
                      {currentProfilePasswordVisible ? t.hidePassword : t.showPassword}
                    </button>
                  </div>
                </label>
                <label>{t.newPassword}
                  <div className="password-input-row">
                    <input name="newPassword" type={newProfilePasswordVisible ? 'text' : 'password'} autoComplete="new-password" minLength={10} maxLength={128} required />
                    <button className="password-visibility" type="button" aria-pressed={newProfilePasswordVisible} onClick={() => setNewProfilePasswordVisible((visible) => !visible)}>
                      {newProfilePasswordVisible ? t.hidePassword : t.showPassword}
                    </button>
                  </div>
                  <small>{t.passwordHint}</small>
                </label>
                {passwordError && <p className="form-error" role="alert">{passwordError}</p>}
                {passwordChanged && <p className="profile-feedback" role="status">{t.passwordChanged}</p>}
                <button className="button button-primary" type="submit" disabled={savingPassword}>
                  {savingPassword ? t.savingProfile : t.changePassword}
                </button>
              </form>
              {profile.isPrimaryFounder ? (
                <section className="page-card profile-page-card profile-password-form profile-delete-form">
                  <h2>{t.deleteAccountTitle}</h2>
                  <p>{t.primaryFounderDeleteBlocked}</p>
                </section>
              ) : (
                <form className="page-card profile-page-card profile-password-form profile-delete-form" onSubmit={(event) => void deleteAccount(event)}>
                  <h2>{t.deleteAccountTitle}</h2>
                  <p>{t.deleteAccountDescription}</p>
                  <label>{t.deleteAccountPassword}
                    <input name="currentPassword" type="password" autoComplete="current-password" maxLength={128} required />
                  </label>
                  {deleteAccountError && <p className="form-error" role="alert">{deleteAccountError}</p>}
                  <button className="button button-outline profile-delete-button" type="submit" disabled={deletingAccount}>
                    {deletingAccount ? t.deleteAccountSaving : t.deleteAccountAction}
                  </button>
                </form>
              )}
            </div>
          ) : profileError ? (
            <p className="form-error" role="alert">{profileError}</p>
          ) : (
            <div className="page-card access-card"><p>{t.signingIn}</p></div>
          )}
        </section>
        <SiteFooter language={language} slogan={t.slogan} onNavigate={navigate} user={user} />
        </>
      ) : path === '/download' ? (
        <>
          <DownloadPage language={language} />
          <SiteFooter language={language} slogan={t.slogan} onNavigate={navigate} user={user} />
        </>
      ) : (
        <>
          <ArenaPage
            path={path}
            language={language}
            chatMode={chatMode}
            user={user}
            onLogin={() => openAccount('login')}
            onNavigate={navigate}
            onStartSiteDesign={() => {
              setSiteDesignError('')
              setSiteDesignNotice('')
              setSiteDesignEditing(true)
            }}
          />
          <SiteFooter language={language} slogan={t.slogan} onNavigate={navigate} user={user} />
        </>
      )}

      {modal && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) closeModal()
        }}>
          <section className="preview-modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
            <button className="modal-close" aria-label={t.close} onClick={closeModal}>×</button>
            {modal === 'welcome' ? (
              <>
                <div className="modal-emblem">🏆</div>
                <span className="section-kicker">AGRI BATTLE</span>
                <h2 id="modal-title">{t.welcomeTitle}</h2>
                <p className="welcome-message">{t.welcomeMessage}</p>
                <button className="button button-primary modal-done" onClick={closeModal}>{t.welcomeContinue}</button>
              </>
            ) : modal === 'guest' ? (
              <>
                <div className="modal-emblem">✓</div>
                <span className="section-kicker">{t.guestMode}</span>
                <h2 id="modal-title">{t.guestTitle}</h2>
                <p>{t.guestDescription}</p>
                <button className="button button-primary modal-done" onClick={closeModal}>{t.continueBrowse}</button>
              </>
            ) : modal === 'forgot-password' ? (
              <>
                <div className="modal-emblem">↻</div>
                <span className="section-kicker">AGRI BATTLE</span>
                <h2 id="modal-title">{t.resetRequestTitle}</h2>
                <p>{t.resetRequestCopy}</p>
                <form className="account-form" onSubmit={(event) => void requestPasswordReset(event)}>
                  <label>{t.email}
                    <input
                      type="email"
                      autoComplete="email"
                      maxLength={254}
                      required
                      value={recoveryEmail}
                      onChange={(event) => setRecoveryEmail(event.target.value)}
                    />
                  </label>
                  {recoveryError && <p className="form-error" role="alert">{recoveryError}</p>}
                  {recoveryMessage && <p className="profile-feedback" role="status">{recoveryMessage}</p>}
                  <button className="button button-primary modal-done" type="submit" disabled={recoverySubmitting || apiState !== 'online'}>
                    {recoverySubmitting ? t.signingIn : t.sendResetLink}
                  </button>
                </form>
                <button className="account-switch" type="button" onClick={() => setModal('account')}>{t.switchToLogin}</button>
              </>
            ) : modal === 'reset-password' ? (
              <>
                <div className="modal-emblem">✦</div>
                <span className="section-kicker">AGRI BATTLE</span>
                <h2 id="modal-title">{t.resetPasswordTitle}</h2>
                <form className="account-form" onSubmit={(event) => void confirmPasswordReset(event)}>
                  <label>{t.newPassword}
                    <div className="password-input-row">
                      <input name="newPassword" type={resetPasswordVisible ? 'text' : 'password'} autoComplete="new-password" minLength={10} maxLength={128} required />
                      <button
                        className="password-visibility"
                        type="button"
                        aria-pressed={resetPasswordVisible}
                        onClick={() => setResetPasswordVisible((visible) => !visible)}
                      >
                        {resetPasswordVisible ? t.hidePassword : t.showPassword}
                      </button>
                    </div>
                    <small>{t.passwordHint}</small>
                  </label>
                  {recoveryError && <p className="form-error" role="alert">{recoveryError}</p>}
                  <button className="button button-primary modal-done" type="submit" disabled={recoverySubmitting || apiState !== 'online'}>
                    {recoverySubmitting ? t.signingIn : t.resetPassword}
                  </button>
                </form>
              </>
            ) : modal === 'account' ? (
              <>
                <div className="modal-emblem">{accountMode === 'login' ? '↗' : '✦'}</div>
                <span className="section-kicker">AGRI BATTLE</span>
                <h2 id="modal-title">{accountMode === 'login' ? t.accountTitleLogin : t.accountTitleRegister}</h2>
                <form className="account-form" onSubmit={(event) => void submitAccount(event)}>
                  {accountMode === 'register' && (
                    <label>{t.displayName}
                      <input name="displayName" type="text" autoComplete="nickname" minLength={2} maxLength={24} required />
                    </label>
                  )}
                  {photoViewer && (
                    <div className="image-viewer-backdrop" role="presentation" onMouseDown={(event) => {
                      if (event.target === event.currentTarget) setPhotoViewer(null)
                    }}>
                      <section className="image-viewer" role="dialog" aria-modal="true" aria-label={photoViewer.alt}>
                        <button className="image-viewer-close" type="button" aria-label={t.close} onClick={() => setPhotoViewer(null)}>×</button>
                        <img src={photoViewer.src} alt={photoViewer.alt} />
                        <strong>{photoViewer.alt}</strong>
                      </section>
                    </div>
                  )}
                  {accountMode === 'register' && (
                    <label>{t.phoneNumber}
                      <input
                        name="phoneNumber"
                        type="tel"
                        autoComplete="tel"
                        inputMode="tel"
                        pattern="\+?(?:[0-9]|\s|\(|\)|-){7,20}"
                        placeholder="+20 10 1234 5678"
                        title={t.phoneHint}
                        required
                      />
                      <small>{t.phoneHint}</small>
                    </label>
                  )}
                  <label>{t.email}
                    <input name="email" type="email" autoComplete="email" maxLength={254} required value={recoveryEmail} onChange={(event) => setRecoveryEmail(event.target.value)} />
                  </label>
                  <label>{t.password}
                    <div className="password-input-row">
                      <input name="password" type={passwordVisible ? 'text' : 'password'} autoComplete={accountMode === 'login' ? 'current-password' : 'new-password'} minLength={accountMode === 'register' ? 10 : 1} maxLength={128} required />
                      <button
                        className="password-visibility"
                        type="button"
                        aria-pressed={passwordVisible}
                        onClick={() => setPasswordVisible((visible) => !visible)}
                      >
                        {passwordVisible ? t.hidePassword : t.showPassword}
                      </button>
                    </div>
                    {accountMode === 'register' && <small>{t.passwordHint}</small>}
                  </label>
                  {accountError && <p className="form-error" role="alert">{accountError}</p>}
                  {recoveryMessage && <p className="profile-feedback" role="status">{recoveryMessage}</p>}
                  <button className="button button-primary modal-done" disabled={submittingAccount || apiState !== 'online'} type="submit">
                    {submittingAccount ? t.signingIn : accountMode === 'login' ? t.submitLogin : t.submitRegister}
                  </button>
                </form>
                <button className="account-switch" onClick={() => {
                  setAccountMode((mode) => mode === 'login' ? 'register' : 'login')
                  setAccountError('')
                  setPasswordVisible(false)
                }}>
                  {accountMode === 'login' ? t.switchToRegister : t.switchToLogin}
                </button>
                {accountMode === 'login' && (
                  <>
                    <button className="account-switch" type="button" disabled={!emailRecoveryAvailable} onClick={() => { setRecoveryError(''); setRecoveryMessage(''); setModal('forgot-password') }}>
                      {t.forgotPassword}
                    </button>
                    {!emailRecoveryAvailable && <p className="account-footnote">{t.recoveryUnavailable}</p>}
                  </>
                )}
                {accountMode === 'register' && <p className="account-footnote">{t.noSms}</p>}
              </>
              ) : null}
          </section>
        </div>
      )}
      {siteDesignEditing && (user?.role === 'FOUNDER' || user?.role === 'FOUNDER_ASSISTANT') && (
        <SiteDesignStudio
          design={siteDesign}
          onChange={setSiteDesign}
          path={path}
          onNavigate={navigate}
          onPublish={() => void publishSiteDesign()}
          onDiscard={discardSiteDesignPreview}
          publishing={publishingSiteDesign}
          error={siteDesignError}
          notice={siteDesignNotice}
          onClose={discardSiteDesignPreview}
          language={language}
        />
      )}

      <aside className={`chat-widget ${chatOpen ? 'chat-widget-open' : ''}`} dir={language === 'ar' ? 'rtl' : 'ltr'}>
        {chatOpen && (
          <section className="chat-panel" aria-label={t.chatTitle}>
            <header className="chat-header">
              <div><strong>{t.chatTitle}</strong><small>{chatMode === 'local' ? t.chatLocalMode : t.chatIntro}</small></div>
              <button className="chat-close" aria-label={t.close} onClick={() => setChatOpen(false)}>×</button>
            </header>
            <div className="chat-body" aria-live="polite">
              {chatMessages.map((message, index) => (
                <p className={`chat-message ${message.role}`} key={`${index}-${message.role}`}>{message.content}</p>
              ))}
              {chatError && <p className="chat-error" role="alert">{chatError}</p>}
              {sendingChat && <p className="chat-thinking">{t.chatSending}</p>}
              <div ref={chatEndRef} />
            </div>
            <form className="chat-form" onSubmit={(event) => void sendChatMessage(event)}>
              <input
                aria-label={t.chatPlaceholder}
                value={chatDraft}
                onChange={(event) => setChatDraft(event.target.value)}
                placeholder={chatAvailable ? t.chatPlaceholder : t.chatUnavailable}
                maxLength={2000}
                disabled={!chatAvailable || sendingChat}
              />
              <button className="button button-primary" type="submit" disabled={!chatAvailable || sendingChat || !chatDraft.trim()}>{t.chatSend}</button>
            </form>
            <p className="chat-disclosure">{chatMode === 'local' ? t.chatLocalDisclosure : t.chatDisclosure}</p>
          </section>
        )}
        <button className="chat-launcher" aria-label={t.chatOpen} onClick={() => setChatOpen((open) => !open)}>
          <span aria-hidden="true">✦</span><b>{t.chatTitle}</b>
        </button>
      </aside>
    </main>
  )
}

export default App
