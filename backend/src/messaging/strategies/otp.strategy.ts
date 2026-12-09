import { CompiledContent, MessageStrategy, OutboundMessage } from '../types';
import { escapeHtml, renderEmailShell } from './email-template';

// The keys this strategy reads out of `OutboundMessage.payload`, which is
// declared as `Record<string, any>`. Narrowing it to a concrete shape keeps
// every read below typed (and `undefined` is what it really can be at runtime).
interface OtpPayload {
  code?: string;
  ttlMin?: number;
}

export class OtpStrategy implements MessageStrategy {
  readonly kind = 'otp' as const;

  compile(input: OutboundMessage): CompiledContent {
    const { channel } = input;
    const payload: OtpPayload | undefined = input.payload;
    const code: string = payload?.code ?? '000000';
    const ttlMin: number = payload?.ttlMin ?? 5;

    // SMS goes through the vendor's OTP pattern endpoint, so this exact shape
    // is contractual — do not reword it.
    const smsText = `کد تایید شما: ${code}\nاعتبار تا ${ttlMin} دقیقه`;

    if (channel === 'sms') {
      // `data.code` is what lets an SMS vendor route through its OTP endpoint,
      // which renders the message itself and takes the bare code — without it
      // the adapter would have to scrape the code back out of `text`.
      return { text: smsText, data: { code, ttlMin } };
    }

    if (channel === 'email') {
      const subject = 'کد تأیید ورود به آوید';
      const safeCode = escapeHtml(code);
      const text =
        `آوید — ${subject}\n\n` +
        `سلام!\n` +
        `کد تأیید شما: ${code}\n` +
        `این کد تا ${ttlMin} دقیقه دیگر معتبر است.\n\n` +
        `اگر شما این درخواست را ثبت نکرده‌اید، این پیام را نادیده بگیرید.\n\n` +
        `تیم آوید`;
      const html = renderEmailShell({
        subject,
        preheader: `کد تأیید شما ${code} است و تا ${ttlMin} دقیقه دیگر معتبر است.`,
        bodyHtml:
          `<p style="margin:0 0 8px 0;font-size:18px;font-weight:700;color:#0f172a;">سلام!</p>` +
          `<p style="margin:0 0 16px 0;color:#475569;">برای ادامه ورود، کد تأیید زیر را وارد کنید:</p>` +
          `<div dir="ltr" style="text-align:center;margin:20px 0;">` +
          `<span style="display:inline-block;background-color:#fff7ed;border:2px dashed #f97316;border-radius:12px;padding:12px 36px;font-size:32px;font-weight:800;letter-spacing:8px;color:#0f172a;">${safeCode}</span>` +
          `</div>` +
          `<p style="margin:0 0 8px 0;text-align:center;color:#475569;">این کد تا <b style="color:#ea580c;">${ttlMin} دقیقه</b> دیگر معتبر است.</p>` +
          `<p style="margin:16px 0 0 0;font-size:13px;color:#94a3b8;text-align:center;">اگر شما این درخواست را ثبت نکرده‌اید، این ایمیل را نادیده بگیرید.</p>`,
      });
      return { subject, text, html };
    }

    // push or others
    return { text: smsText, data: { code, ttlMin } };
  }
}
