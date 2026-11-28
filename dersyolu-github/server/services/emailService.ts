import nodemailer from 'nodemailer';
import type { EmailDeliveryStatus } from '../../src/types/domain.ts';

export interface SendEmailInput {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface SendEmailResult {
  ok: boolean;
  status: EmailDeliveryStatus;
  error: string;
}

export function getEmailServiceStatus() {
  const provider = (process.env.EMAIL_PROVIDER || 'console').trim().toLowerCase();
  const from = (process.env.EMAIL_FROM || '').trim();

  if (provider === 'resend') {
    const hasKey = Boolean(process.env.RESEND_API_KEY?.trim());
    return {
      provider: 'resend',
      configured: hasKey && Boolean(from),
      fromConfigured: Boolean(from),
      detail: hasKey
        ? 'Resend API açarı serverdə konfiqurasiya edilib.'
        : 'RESEND_API_KEY mühit dəyişəni təyin edilməyib.',
    };
  }

  if (provider === 'smtp') {
    const hasHost = Boolean(process.env.SMTP_HOST?.trim());
    const hasUser = Boolean(process.env.SMTP_USER?.trim());
    const hasPass = Boolean(process.env.SMTP_PASS?.trim());
    return {
      provider: 'smtp',
      configured: hasHost && hasUser && hasPass,
      fromConfigured: Boolean(from || hasUser),
      detail:
        hasHost && hasUser && hasPass
          ? 'SMTP poçt serveri konfiqurasiya edilib.'
          : 'SMTP_HOST, SMTP_USER və ya SMTP_PASS mühit dəyişənləri tam deyil.',
    };
  }

  return {
    provider: 'console',
    configured: false,
    fromConfigured: Boolean(from),
    detail:
      'Hazırda test rejimi aktivdir (EMAIL_PROVIDER=console). Real e-poçt göndərmək üçün SMTP və ya Resend mühit dəyişənlərini qoşun.',
  };
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export async function sendEmail(input: SendEmailInput): Promise<SendEmailResult> {
  const recipient = input.to.trim();
  if (!recipient || !isValidEmail(recipient)) {
    return {
      ok: false,
      status: 'failed',
      error: 'Alıcının e-poçt ünvanı düzgün deyil və ya boşdur.',
    };
  }

  const provider = (process.env.EMAIL_PROVIDER || 'console').trim().toLowerCase();
  const fromAddress = (process.env.EMAIL_FROM || 'DersYolu <no-reply@dersyolu.local>').trim();

  if (provider === 'resend') {
    const apiKey = process.env.RESEND_API_KEY?.trim();
    if (!apiKey) {
      return {
        ok: false,
        status: 'not_configured',
        error: 'E-poçt xidməti qoşulmayıb: RESEND_API_KEY mühit dəyişəni təyin edilməyib.',
      };
    }

    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromAddress,
          to: [recipient],
          subject: input.subject,
          text: input.text,
          html: input.html,
        }),
      });

      if (!response.ok) {
        const errBody = await response.text();
        return {
          ok: false,
          status: 'failed',
          error: `Resend xətası (${response.status}): ${errBody.slice(0, 180)}`,
        };
      }

      return { ok: true, status: 'sent', error: '' };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Naməlum şəbəkə xətası';
      return {
        ok: false,
        status: 'failed',
        error: `E-poçt göndərilərkən xəta baş verdi: ${message}`,
      };
    }
  }

  if (provider === 'smtp') {
    const host = process.env.SMTP_HOST?.trim();
    const port = Number(process.env.SMTP_PORT || '587');
    const secure = process.env.SMTP_SECURE === 'true';
    const user = process.env.SMTP_USER?.trim();
    const pass = process.env.SMTP_PASS?.trim();

    if (!host || !user || !pass) {
      return {
        ok: false,
        status: 'not_configured',
        error: 'SMTP xidməti tam konfiqurasiya edilməyib (SMTP_HOST, SMTP_USER, SMTP_PASS tələb olunur).',
      };
    }

    try {
      const transporter = nodemailer.createTransport({
        host,
        port: Number.isFinite(port) ? port : 587,
        secure,
        auth: { user, pass },
      });

      await transporter.sendMail({
        from: fromAddress,
        to: recipient,
        subject: input.subject,
        text: input.text,
        html: input.html,
      });

      return { ok: true, status: 'sent', error: '' };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'SMTP bağlantı xətası';
      return {
        ok: false,
        status: 'failed',
        error: `SMTP göndərmə xətası: ${message}`,
      };
    }
  }

  // Console/unconfigured fallback: records notification in app and explicitly reports not_configured
  return {
    ok: false,
    status: 'not_configured',
    error:
      'Saytdaxili bildiriş yaradıldı, lakin xarici e-poçt xidməti (SMTP/Resend) konfiqurasiya edilmədiyi üçün e-poçt göndərilmədi.',
  };
}
