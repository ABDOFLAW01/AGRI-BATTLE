import { Injectable, ServiceUnavailableException } from '@nestjs/common'
import nodemailer from 'nodemailer'

@Injectable()
export class EmailService {
  isPasswordResetConfigured() {
    return Boolean(
      process.env.SMTP_HOST
      && process.env.SMTP_USER
      && process.env.SMTP_PASS
      && process.env.EMAIL_FROM
      && (process.env.NODE_ENV !== 'production' || /^https:\/\//i.test(process.env.AGRI_BATTLE_PUBLIC_URL ?? '')),
    )
  }

  async sendPasswordReset(email: string, token: string) {
    if (!this.isPasswordResetConfigured()) {
      throw new ServiceUnavailableException('خدمة استعادة كلمة المرور غير مهيأة على الخادم.')
    }

    const port = Number(process.env.SMTP_PORT ?? '587')
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new ServiceUnavailableException('إعداد منفذ البريد الإلكتروني غير صالح.')
    }

    const appUrl = new URL(process.env.AGRI_BATTLE_PUBLIC_URL ?? 'http://127.0.0.1:5173')
    if (process.env.NODE_ENV === 'production' && appUrl.protocol !== 'https:') {
      throw new ServiceUnavailableException('يجب ضبط عنوان الواجهة على HTTPS لإرسال روابط الاستعادة.')
    }
    appUrl.searchParams.set('password_reset', token)
    const resetUrl = appUrl.toString()
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: process.env.SMTP_SECURE === 'true' || port === 465,
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      },
    })

    await transporter.sendMail({
      from: process.env.EMAIL_FROM,
      to: email,
      subject: 'AGRI BATTLE — استعادة كلمة المرور / Password reset',
      text: [
        'طلبت استعادة كلمة المرور لحساب AGRI BATTLE.',
        `استخدم هذا الرابط خلال ساعة واحدة فقط: ${resetUrl}`,
        'إذا لم تطلب ذلك، فتجاهل هذه الرسالة.',
        '',
        'A password reset was requested for your AGRI BATTLE account.',
        `Use this link within one hour: ${resetUrl}`,
        'If you did not request this, ignore this email.',
      ].join('\n'),
      html: `<p>طلبت استعادة كلمة المرور لحساب AGRI BATTLE. الرابط صالح لمدة ساعة واحدة.</p><p><a href="${resetUrl}">تعيين كلمة مرور جديدة</a></p><p>إذا لم تطلب ذلك، فتجاهل هذه الرسالة.</p><hr><p>A password reset was requested for your AGRI BATTLE account. This link expires in one hour.</p><p><a href="${resetUrl}">Set a new password</a></p><p>If you did not request this, ignore this email.</p>`,
    })
  }
}
