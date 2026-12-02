import {
  Body,
  Controller,
  Get,
  Headers,
  Inject,
  Ip,
  Post,
  Query,
  Res,
  ServiceUnavailableException,
  ValidationPipe,
} from '@nestjs/common'
import type { Response } from 'express'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { AuthService } from './auth.service.js'
import { EmailService } from './email.service.js'
import {
  CompleteGoogleRegistrationDto,
  FounderBootstrapDto,
  LoginDto,
  RegisterDto,
  RequestPasswordResetDto,
  ResetPasswordDto,
} from './auth.dto.js'
import { clearSessionCookie, getSessionToken, SESSION_COOKIE_NAME } from './session-cookie.js'

const COOKIE_MAX_AGE_SECONDS = 7 * 24 * 60 * 60
const GOOGLE_STATE_COOKIE = 'agri_google_state'
const GOOGLE_VERIFIER_COOKIE = 'agri_google_verifier'
const GOOGLE_COOKIE_PATH = '/api/auth/google/callback'

function setSessionCookie(response: Response, token: string) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : ''
  response.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${COOKIE_MAX_AGE_SECONDS}${secure}`,
  )
}

function getCookie(cookieHeader: string | undefined, cookieName: string) {
  const prefix = `${cookieName}=`
  const cookie = cookieHeader?.split(';').map((part) => part.trim()).find((part) => part.startsWith(prefix))
  return cookie ? decodeURIComponent(cookie.slice(prefix.length)) : null
}

function safeEqual(left: string, right: string) {
  const leftBuffer = Buffer.from(left)
  const rightBuffer = Buffer.from(right)
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer)
}

function publicAppUrl() {
  const appUrl = new URL(process.env.AGRI_BATTLE_PUBLIC_URL ?? 'http://127.0.0.1:5173')
  if (process.env.NODE_ENV === 'production' && appUrl.protocol !== 'https:') {
    throw new ServiceUnavailableException('يجب ضبط عنوان الواجهة على HTTPS.')
  }
  return appUrl
}

function clearGoogleCookies(response: Response) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : ''
  response.append('Set-Cookie', `${GOOGLE_STATE_COOKIE}=; HttpOnly; SameSite=Lax; Path=${GOOGLE_COOKIE_PATH}; Max-Age=0${secure}`)
  response.append('Set-Cookie', `${GOOGLE_VERIFIER_COOKIE}=; HttpOnly; SameSite=Lax; Path=${GOOGLE_COOKIE_PATH}; Max-Age=0${secure}`)
}

@Controller('api/auth')
export class AuthController {
  constructor(
    @Inject(AuthService)
    private readonly authService: AuthService,
    @Inject(EmailService)
    private readonly emailService: EmailService,
  ) {}

  @Post('register')
  async register(
    @Body(new ValidationPipe({
      expectedType: RegisterDto,
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    })) body: RegisterDto,
    @Ip() clientIp: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.authService.register(body, clientIp)
    setSessionCookie(response, result.token)
    return { user: result.user }
  }

  @Post('login')
  async login(
    @Body(new ValidationPipe({
      expectedType: LoginDto,
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    })) body: LoginDto,
    @Ip() clientIp: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.authService.login(body.email, body.password, clientIp)
    setSessionCookie(response, result.token)
    return { user: result.user }
  }

  @Post('password-reset/request')
  async requestPasswordReset(
    @Body(new ValidationPipe({
      expectedType: RequestPasswordResetDto,
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    })) body: RequestPasswordResetDto,
    @Ip() clientIp: string,
  ) {
    if (!this.emailService.isPasswordResetConfigured()) {
      throw new ServiceUnavailableException('استعادة كلمة المرور غير متاحة حتى يتم إعداد البريد الإلكتروني على الخادم.')
    }
    const reset = await this.authService.createPasswordResetToken(body.email, clientIp)
    if (reset) {
      try {
        await this.emailService.sendPasswordReset(reset.email, reset.token)
      } catch (error) {
        await this.authService.discardPasswordResetToken(reset.token)
        throw error
      }
    }
    return { success: true, message: 'إذا كان البريد مرتبطًا بحساب نشط، فستصلك رسالة تحتوي على رابط الاستعادة.' }
  }

  @Post('password-reset/confirm')
  confirmPasswordReset(
    @Body(new ValidationPipe({
      expectedType: ResetPasswordDto,
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    })) body: ResetPasswordDto,
    @Ip() clientIp: string,
  ) {
    return this.authService.resetPassword(body.token, body.newPassword, clientIp)
  }

  @Get('google')
  startGoogleLogin(
    @Ip() clientIp: string,
    @Res() response: Response,
  ) {
    this.authService.enforceGoogleLoginRateLimit(clientIp, 'start')
    const clientId = process.env.GOOGLE_CLIENT_ID
    const redirectUri = process.env.GOOGLE_REDIRECT_URI
    if (
      !clientId
      || !process.env.GOOGLE_CLIENT_SECRET
      || !redirectUri
      || (process.env.NODE_ENV === 'production' && !process.env.AGRI_BATTLE_PUBLIC_URL)
    ) {
      throw new ServiceUnavailableException('تسجيل الدخول باستخدام Google غير مهيأ على الخادم.')
    }
    const callbackUrl = new URL(redirectUri)
    if (process.env.NODE_ENV === 'production' && callbackUrl.protocol !== 'https:') {
      throw new ServiceUnavailableException('يجب ضبط إعادة توجيه Google على HTTPS.')
    }

    const state = randomBytes(32).toString('base64url')
    const verifier = randomBytes(32).toString('base64url')
    const challenge = createHash('sha256').update(verifier).digest('base64url')
    const secure = process.env.NODE_ENV === 'production' ? '; Secure' : ''
    response.append('Set-Cookie', `${GOOGLE_STATE_COOKIE}=${state}; HttpOnly; SameSite=Lax; Path=${GOOGLE_COOKIE_PATH}; Max-Age=600${secure}`)
    response.append('Set-Cookie', `${GOOGLE_VERIFIER_COOKIE}=${verifier}; HttpOnly; SameSite=Lax; Path=${GOOGLE_COOKIE_PATH}; Max-Age=600${secure}`)

    const authorizationUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth')
    authorizationUrl.searchParams.set('client_id', clientId)
    authorizationUrl.searchParams.set('redirect_uri', redirectUri)
    authorizationUrl.searchParams.set('response_type', 'code')
    authorizationUrl.searchParams.set('scope', 'openid email profile')
    authorizationUrl.searchParams.set('state', state)
    authorizationUrl.searchParams.set('code_challenge', challenge)
    authorizationUrl.searchParams.set('code_challenge_method', 'S256')
    authorizationUrl.searchParams.set('prompt', 'select_account')
    response.redirect(authorizationUrl.toString())
  }

  @Get('google/callback')
  async finishGoogleLogin(
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Query('error') providerError: string | undefined,
    @Headers('cookie') cookieHeader: string | undefined,
    @Ip() clientIp: string,
    @Res() response: Response,
  ) {
    const appUrl = publicAppUrl()
    if (providerError || !code || !state) {
      appUrl.searchParams.set('google_error', 'cancelled')
      clearGoogleCookies(response)
      response.redirect(appUrl.toString())
      return
    }

    const savedState = getCookie(cookieHeader, GOOGLE_STATE_COOKIE)
    const verifier = getCookie(cookieHeader, GOOGLE_VERIFIER_COOKIE)
    if (!savedState || !verifier || !safeEqual(savedState, state)) {
      appUrl.searchParams.set('google_error', 'state')
      clearGoogleCookies(response)
      response.redirect(appUrl.toString())
      return
    }
    clearGoogleCookies(response)

    const redirectUri = process.env.GOOGLE_REDIRECT_URI
    const clientId = process.env.GOOGLE_CLIENT_ID
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET
    if (!redirectUri || !clientId || !clientSecret) {
      throw new ServiceUnavailableException('تسجيل الدخول باستخدام Google غير مهيأ على الخادم.')
    }

    const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
        code_verifier: verifier,
      }),
    })
    const tokenBody = await tokenResponse.json() as { access_token?: string }
    if (!tokenResponse.ok || !tokenBody.access_token) {
      appUrl.searchParams.set('google_error', 'exchange')
      response.redirect(appUrl.toString())
      return
    }

    const profileResponse = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: `Bearer ${tokenBody.access_token}` },
    })
    const googleProfile = await profileResponse.json() as {
      sub?: string
      email?: string
      email_verified?: boolean
      name?: string
    }
    if (!profileResponse.ok || !googleProfile.sub || !googleProfile.email || googleProfile.email_verified !== true) {
      appUrl.searchParams.set('google_error', 'identity')
      response.redirect(appUrl.toString())
      return
    }

    const verifiedEmail = googleProfile.email
    const result = await this.authService.loginWithGoogle(
      verifiedEmail,
      googleProfile.name ?? verifiedEmail.split('@')[0] ?? 'Google member',
      clientIp,
    )
    if (typeof result.registrationToken === 'string') {
      appUrl.searchParams.set('google_registration', result.registrationToken)
      response.redirect(appUrl.toString())
      return
    }
    setSessionCookie(response, result.token)
    clearGoogleCookies(response)
    response.redirect(appUrl.toString())
  }

  @Post('google/complete')
  async completeGoogleRegistration(
    @Body(new ValidationPipe({
      expectedType: CompleteGoogleRegistrationDto,
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    })) body: CompleteGoogleRegistrationDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.authService.completeGoogleRegistration(body.token, body.phoneNumber)
    setSessionCookie(response, result.token)
    return { user: result.user }
  }

  @Post('logout')
  async logout(
    @Headers('cookie') cookieHeader: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    await this.authService.logout(getSessionToken(cookieHeader))
    clearSessionCookie(response)
    return { success: true }
  }

  @Get('me')
  async getCurrentUser(@Headers('cookie') cookieHeader: string | undefined) {
    return {
      user: await this.authService.getUserForSession(getSessionToken(cookieHeader)),
    }
  }

  @Post('founder/bootstrap')
  async bootstrapFounder(
    @Body(new ValidationPipe({
      expectedType: FounderBootstrapDto,
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    })) body: FounderBootstrapDto,
    @Headers('x-founder-setup-secret') setupSecret: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.authService.bootstrapFounder(body, setupSecret)
    setSessionCookie(response, result.token)
    return { user: result.user }
  }
}
