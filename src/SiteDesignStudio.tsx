import { useEffect, useState } from 'react'
import type { Dispatch, SetStateAction } from 'react'
import { isSiteDesignSelector } from './siteDesign'
import type { SiteDesign } from './siteDesign'

type StudioProps = {
  design: SiteDesign
  onChange: Dispatch<SetStateAction<SiteDesign>>
  path: string
  onNavigate: (path: string) => void
  onPublish: () => void
  onDiscard: () => void
  publishing: boolean
  error: string
  notice: string
  onClose: () => void
  language: 'ar' | 'en'
}

const pageOptions = [
  { path: '/', ar: 'الرئيسية', en: 'Home' },
  { path: '/play', ar: 'التدريب', en: 'Practice' },
  { path: '/duel', ar: 'المواجهة', en: 'Duel' },
  { path: '/leaderboard', ar: 'المتصدرون', en: 'Leaderboard' },
  { path: '/tournaments', ar: 'البطولات', en: 'Tournaments' },
  { path: '/library', ar: 'المكتبة', en: 'Library' },
  { path: '/chat', ar: 'الدردشة', en: 'Chat' },
  { path: '/assistant', ar: 'المعلّم', en: 'Tutor' },
  { path: '/profile', ar: 'الملف الشخصي', en: 'Profile' },
  { path: '/admin', ar: 'الإدارة', en: 'Admin' },
  { path: '/admin/design', ar: 'محرر التصميم', en: 'Design editor' },
]

function getElementSelector(target: HTMLElement, shell: HTMLElement) {
  const parts: string[] = []
  let element: HTMLElement | null = target
  while (element && element !== shell && parts.length < 32) {
    const tagName = element.tagName
    const tag = tagName.toLocaleLowerCase()
    const classes = Array.from(element.classList).filter((name) => /^[a-zA-Z0-9_-]+$/.test(name))
    const classSelector = classes.map((name) => `.${name}`).join('')
    const parentElement: HTMLElement | null = element.parentElement
    if (!parentElement) return ''
    const sameTagSiblings: Element[] = Array.from(parentElement.children).filter((child: Element) => child.tagName === tagName)
    const index = sameTagSiblings.indexOf(element) + 1
    parts.unshift(`${tag}${classSelector}:nth-of-type(${index})`)
    element = parentElement
  }
  const selector = `.site-shell[data-page="${shell.dataset.page ?? '/'}"] > ${parts.join(' > ')}`
  return isSiteDesignSelector(selector) ? selector : ''
}

export function SiteDesignStudio({
  design,
  onChange,
  path,
  onNavigate,
  onPublish,
  onDiscard,
  publishing,
  error,
  notice,
  onClose,
  language,
}: StudioProps) {
  const ar = language === 'ar'
  const [selectedSelector, setSelectedSelector] = useState('')
  const [positionMode, setPositionMode] = useState(false)
  const selectedPagePrefix = `.site-shell[data-page="${path}"] > `
  const activeSelectedSelector = selectedSelector.startsWith(selectedPagePrefix) ? selectedSelector : ''
  const selectedPosition = design.positions[activeSelectedSelector] ?? { x: 0, y: 0 }

  useEffect(() => {
    const shell = document.querySelector<HTMLElement>('.site-shell')
    if (!shell) return
    const handleClick = (event: MouseEvent) => {
      const target = event.target
      if (!(target instanceof HTMLElement) || target.closest('[data-site-design-toolbar]')) return
      const selector = getElementSelector(target, shell)
      if (!selector) return
      event.preventDefault()
      event.stopImmediatePropagation()
      setSelectedSelector(selector)
    }
    shell.addEventListener('click', handleClick, true)
    return () => shell.removeEventListener('click', handleClick, true)
  }, [path])

  useEffect(() => {
    const shell = document.querySelector<HTMLElement>('.site-shell')
    if (!shell || !selectedSelector.startsWith(selectedPagePrefix)) return
    const selected = document.querySelector<HTMLElement>(selectedSelector)
    if (!selected || !shell.contains(selected)) return
    const originalOutline = selected.style.outline
    selected.style.outline = '2px dashed #f0bf56'
    return () => { selected.style.outline = originalOutline }
  }, [path, selectedPagePrefix, selectedSelector])

  useEffect(() => {
    const shell = document.querySelector<HTMLElement>('.site-shell')
    if (!shell || !positionMode || !selectedSelector.startsWith(selectedPagePrefix)) return
    const selected = document.querySelector<HTMLElement>(selectedSelector)
    if (!selected || !shell.contains(selected)) return
    const move = (event: PointerEvent) => {
      const target = event.target
      if (!(target instanceof Node) || !selected.contains(target)) return
      event.preventDefault()
      event.stopPropagation()
      const startX = event.clientX
      const startY = event.clientY
      const initialPosition = design.positions[selectedSelector] ?? { x: 0, y: 0 }
      const onMove = (moveEvent: PointerEvent) => {
        onChange((current) => ({
          ...current,
          positions: {
            ...current.positions,
            [selectedSelector]: {
              x: Math.max(-800, Math.min(800, initialPosition.x + moveEvent.clientX - startX)),
              y: Math.max(-800, Math.min(800, initialPosition.y + moveEvent.clientY - startY)),
            },
          },
        }))
      }
      const onUp = () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
      }
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp, { once: true })
    }
    selected.addEventListener('pointerdown', move)
    return () => { selected.removeEventListener('pointerdown', move) }
  }, [design.positions, onChange, path, positionMode, selectedPagePrefix, selectedSelector])

  const updateColor = (key: 'accent' | 'pageBackground' | 'surface' | 'text' | 'buttonBackground' | 'buttonText', value: string) => {
    onChange((current) => ({ ...current, [key]: value }))
  }

  const colors: Array<{ key: 'accent' | 'pageBackground' | 'surface' | 'text' | 'buttonBackground' | 'buttonText'; ar: string; en: string; fallback: string }> = [
    { key: 'accent', ar: 'اللون الرئيسي', en: 'Accent color', fallback: '#8757f2' },
    { key: 'pageBackground', ar: 'خلفية الموقع', en: 'Page background', fallback: '#111322' },
    { key: 'surface', ar: 'خلفية البطاقات', en: 'Card background', fallback: '#191b2e' },
    { key: 'text', ar: 'لون النص', en: 'Text color', fallback: '#f2f1ff' },
    { key: 'buttonBackground', ar: 'خلفية الأزرار', en: 'Button background', fallback: '#8757f2' },
    { key: 'buttonText', ar: 'نص الأزرار', en: 'Button text', fallback: '#ffffff' },
  ]

  return (
    <aside className="site-design-toolbar" data-site-design-toolbar dir={ar ? 'rtl' : 'ltr'}>
      <header className="site-design-toolbar-heading">
        <div>
          <strong>{ar ? 'محرر تصميم الموقع' : 'Site design editor'}</strong>
          <small>{ar ? 'معاينة مباشرة — التغييرات غير منشورة بعد' : 'Live preview — changes are not published yet'}</small>
        </div>
        <button type="button" className="site-design-close" onClick={onClose} aria-label={ar ? 'إغلاق المحرر' : 'Close editor'}>×</button>
      </header>
      <label className="site-design-field">
        {ar ? 'الصفحة المراد معاينتها وتعديلها' : 'Page to preview and edit'}
        <select value={path} onChange={(event) => {
          setSelectedSelector('')
          setPositionMode(false)
          onNavigate(event.target.value)
        }}>
          {pageOptions.map((page) => <option key={page.path} value={page.path}>{ar ? page.ar : page.en}</option>)}
        </select>
      </label>
      <div className="site-design-colors">
        {colors.map((color) => (
          <label className="site-design-color" key={color.key}>
            <span>{ar ? color.ar : color.en}</span>
            <input type="color" value={design[color.key] ?? color.fallback} onChange={(event) => updateColor(color.key, event.target.value)} />
          </label>
        ))}
      </div>
      <label className="site-design-field">
        {ar ? `استدارة الأزرار: ${design.buttonRadius ?? 3}px` : `Button radius: ${design.buttonRadius ?? 3}px`}
        <input
          type="range"
          min="0"
          max="40"
          value={design.buttonRadius ?? 3}
          onChange={(event) => onChange((current) => ({ ...current, buttonRadius: Number(event.target.value) }))}
        />
      </label>
      <div className="site-design-select-help">
        {ar ? 'اضغط على أي عنصر في الصفحة لاختياره. فعّل التحريك لسحبه إلى المكان المطلوب.' : 'Click any page element to select it. Enable moving to drag it into position.'}
      </div>
      <div className="site-design-element-controls">
        <button
          type="button"
          className={positionMode ? 'button button-primary' : 'button button-outline'}
          onClick={() => setPositionMode((current) => !current)}
          disabled={!activeSelectedSelector}
        >
          {positionMode ? (ar ? 'إيقاف التحريك' : 'Stop moving') : (ar ? 'تحريك العنصر المحدد' : 'Move selected element')}
        </button>
        {activeSelectedSelector && (
          <>
            <label>{ar ? 'الإزاحة الأفقية' : 'Horizontal offset'}
              <input type="number" min="-800" max="800" value={selectedPosition.x} onChange={(event) => onChange((current) => ({
                ...current,
                positions: { ...current.positions, [activeSelectedSelector]: { ...selectedPosition, x: Number(event.target.value) } },
              }))} />
            </label>
            <label>{ar ? 'الإزاحة الرأسية' : 'Vertical offset'}
              <input type="number" min="-800" max="800" value={selectedPosition.y} onChange={(event) => onChange((current) => ({
                ...current,
                positions: { ...current.positions, [activeSelectedSelector]: { ...selectedPosition, y: Number(event.target.value) } },
              }))} />
            </label>
            <button type="button" className="site-design-reset-position" onClick={() => onChange((current) => {
              const positions = { ...current.positions }
              delete positions[activeSelectedSelector]
              return { ...current, positions }
            })}>
              {ar ? 'إعادة العنصر لمكانه' : 'Reset element position'}
            </button>
          </>
        )}
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="quiz-feedback" role="status">{notice}</p>}
      <footer className="site-design-actions">
        <button type="button" className="button button-outline" disabled={publishing} onClick={onDiscard}>{ar ? 'إلغاء المعاينة' : 'Discard preview'}</button>
        <button type="button" className="button button-primary" disabled={publishing} onClick={onPublish}>
          {publishing ? (ar ? 'جارٍ النشر...' : 'Publishing...') : (ar ? 'نشر للجميع' : 'Publish for everyone')}
        </button>
      </footer>
    </aside>
  )
}
