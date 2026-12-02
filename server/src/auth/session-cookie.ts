import type { Response } from 'express'

export const SESSION_COOKIE_NAME = 'agri_session'

export function clearSessionCookie(response: Response) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : ''
  response.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure}`,
  )
}

export function getSessionToken(cookieHeader?: string) {
  const pair = cookieHeader?.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${SESSION_COOKIE_NAME}=`))
  return pair ? pair.slice(SESSION_COOKIE_NAME.length + 1) : null
}
