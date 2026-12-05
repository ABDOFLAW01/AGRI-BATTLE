export type SiteDesign = {
  accent: string | null
  pageBackground: string | null
  surface: string | null
  text: string | null
  buttonBackground: string | null
  buttonText: string | null
  buttonRadius: number | null
  positions: Record<string, { x: number; y: number }>
}

export const DEFAULT_SITE_DESIGN: SiteDesign = {
  accent: null,
  pageBackground: null,
  surface: null,
  text: null,
  buttonBackground: null,
  buttonText: null,
  buttonRadius: null,
  positions: {},
}

export function isSiteDesign(value: unknown): value is SiteDesign {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const design = value as Record<string, unknown>
  const colors = ['accent', 'pageBackground', 'surface', 'text', 'buttonBackground', 'buttonText']
  if (colors.some((key) => design[key] !== null
    && (typeof design[key] !== 'string' || !/^#[\da-fA-F]{6}$/.test(design[key] as string)))) return false
  if (design.buttonRadius !== null && (typeof design.buttonRadius !== 'number' || !Number.isFinite(design.buttonRadius)
    || design.buttonRadius < 0 || design.buttonRadius > 40)) return false
  if (typeof design.positions !== 'object' || design.positions === null || Array.isArray(design.positions)) return false
  const entries = Object.entries(design.positions as Record<string, unknown>)
  if (entries.length > 200) return false
  return entries.every(([selector, position]) => {
    if (!isSiteDesignSelector(selector) || typeof position !== 'object' || position === null || Array.isArray(position)) return false
    const item = position as Record<string, unknown>
    return typeof item.x === 'number' && Number.isFinite(item.x) && Math.abs(item.x) <= 800
      && typeof item.y === 'number' && Number.isFinite(item.y) && Math.abs(item.y) <= 800
  })
}

export function isSiteDesignSelector(selector: string) {
  return selector.length <= 2048
    && /^\.site-shell\[data-page="\/[a-zA-Z0-9/_-]*"\](?: > [a-z][a-z0-9-]*(?:\.[a-zA-Z0-9_-]+)*(?::nth-of-type\([1-9]\d*\))?){1,32}$/.test(selector)
}

export function siteDesignCss(design: SiteDesign) {
  const positions = Object.entries(design.positions)
    .filter(([selector, position]) => isSiteDesignSelector(selector)
      && Number.isFinite(position.x) && Math.abs(position.x) <= 800
      && Number.isFinite(position.y) && Math.abs(position.y) <= 800)
    .map(([selector, position]) => `${selector}{translate:${position.x}px ${position.y}px}`)
    .join('\n')
  const declarations = [
    design.pageBackground && `--bg:${design.pageBackground}`,
    design.surface && `--surface:${design.surface}`,
    design.text && `--white:${design.text}`,
    design.accent && `--brand-purple:${design.accent};--gold:${design.accent}`,
  ].filter(Boolean).join(';')
  const buttonDeclarations = [
    design.buttonBackground && `background:${design.buttonBackground}!important`,
    design.buttonText && `color:${design.buttonText}!important`,
    design.buttonRadius !== null && `border-radius:${design.buttonRadius}px!important`,
  ].filter(Boolean).join(';')
  return `${declarations ? `.site-shell{${declarations}}` : ''}
    ${buttonDeclarations ? `.site-shell button,.site-shell .button{${buttonDeclarations}}` : ''}
    ${positions}`
}
