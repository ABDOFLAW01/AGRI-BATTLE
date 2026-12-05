export type SiteDesign = {
  accent: string | null
  pageBackground: string | null
  surface: string | null
  text: string | null
  buttonBackground: string | null
  buttonText: string | null
  buttonRadius: number | null
  positions: Record<string, { x: number; y: number }>
  elements: Record<string, SiteElementStyle>
}

export type SiteElementStyle = {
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
  elements: {},
}

export const DEFAULT_SITE_ELEMENT_STYLE: SiteElementStyle = {
  color: null,
  backgroundColor: null,
  borderColor: null,
  fontSize: null,
  fontWeight: null,
  textAlign: null,
  borderRadius: null,
  borderWidth: null,
  padding: null,
  margin: null,
  width: null,
  opacity: null,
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
  const positions = Object.entries(design.positions as Record<string, unknown>)
  if (positions.length > 200 || !positions.every(([selector, position]) => {
    if (!isSiteDesignSelector(selector) || typeof position !== 'object' || position === null || Array.isArray(position)) return false
    const item = position as Record<string, unknown>
    return typeof item.x === 'number' && Number.isFinite(item.x) && Math.abs(item.x) <= 800
      && typeof item.y === 'number' && Number.isFinite(item.y) && Math.abs(item.y) <= 800
  })) return false
  if (typeof design.elements !== 'object' || design.elements === null || Array.isArray(design.elements)) return false
  const elements = Object.entries(design.elements as Record<string, unknown>)
  return elements.length <= 200 && elements.every(([selector, style]) => {
    if (!isSiteDesignSelector(selector) || typeof style !== 'object' || style === null || Array.isArray(style)) return false
    const item = style as Record<string, unknown>
    const styleColors = ['color', 'backgroundColor', 'borderColor']
    if (styleColors.some((key) => item[key] !== null
      && (typeof item[key] !== 'string' || !/^#[\da-fA-F]{6}$/.test(item[key] as string)))) return false
    const numberRanges: Record<string, [number, number]> = {
      fontSize: [8, 80],
      borderRadius: [0, 40],
      borderWidth: [0, 10],
      padding: [0, 80],
      margin: [0, 80],
      width: [10, 100],
      opacity: [0, 100],
    }
    if (Object.entries(numberRanges).some(([key, [min, max]]) => item[key] !== null
      && (typeof item[key] !== 'number' || !Number.isFinite(item[key] as number)
        || (item[key] as number) < min || (item[key] as number) > max))) return false
    if (item.fontWeight !== null && !['400', '500', '600', '700', '800'].includes(String(item.fontWeight))) return false
    return item.textAlign === null || ['start', 'center', 'end'].includes(String(item.textAlign))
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
  const elements = Object.entries(design.elements ?? {})
    .filter(([selector]) => isSiteDesignSelector(selector))
    .map(([selector, style]) => {
      const declarations = [
        style.color && `color:${style.color}`,
        style.backgroundColor && `background-color:${style.backgroundColor}`,
        style.borderColor && `border-color:${style.borderColor}`,
        style.fontSize !== null && `font-size:${style.fontSize}px`,
        style.fontWeight && `font-weight:${style.fontWeight}`,
        style.textAlign && `text-align:${style.textAlign}`,
        style.borderRadius !== null && `border-radius:${style.borderRadius}px`,
        style.borderWidth !== null && `border-width:${style.borderWidth}px`,
        style.padding !== null && `padding:${style.padding}px`,
        style.margin !== null && `margin:${style.margin}px`,
        style.width !== null && `width:${style.width}%`,
        style.opacity !== null && `opacity:${style.opacity / 100}`,
      ].filter(Boolean).join(';')
      return declarations ? `${selector}{${declarations}}` : ''
    })
    .filter(Boolean)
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
    ${positions}
    ${elements}`
}
