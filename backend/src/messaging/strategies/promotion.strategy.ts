import { CompiledContent, MessageStrategy, OutboundMessage } from '../types';
import { escapeHtml, renderEmailShell } from './email-template';

// The keys this strategy reads out of `OutboundMessage.payload`, which is
// declared as `Record<string, any>`. Narrowing it to a concrete shape keeps
// every read below typed (and `undefined` is what it really can be at runtime).
interface PromotionPayload {
  title?: string;
  body?: string;
  url?: string;
  /**
   * Web Push only: the subscription the adapter encrypts the payload to.
   * It has to travel in `data` because that is where `WebPushAdapter` reads
   * it; without it every push send fails as an invalid subscription.
   */
  subscription?: { endpoint: string; p256dh: string; auth: string };
}

export class PromotionStrategy implements MessageStrategy {
  readonly kind = 'promotion' as const;

  compile(input: OutboundMessage): CompiledContent {
    const { channel } = input;
    const payload: PromotionPayload | undefined = input.payload;
    const title: string = payload?.title ?? 'پیشنهاد ویژه';
    const body: string = payload?.body ?? '';
    const url: string | undefined = payload?.url;

    const smsText = url ? `${title}\n${body}\n${url}` : `${title}\n${body}`;

    if (channel === 'sms') {
      return { text: smsText };
    }

    if (channel === 'email') {
      const safeTitle = escapeHtml(title);
      const safeBody = escapeHtml(body);
      const safeUrl = url ? escapeHtml(url) : undefined;
      const emailText = safeUrl
        ? `${title}\n\n${body}\n\nمشاهده: ${url}\n\nتیم آوید`
        : `${title}\n\n${body}\n\nتیم آوید`;
      const html = renderEmailShell({
        subject: title,
        preheader: body.slice(0, 90) || title,
        bodyHtml:
          `<p style="margin:0 0 8px 0;font-size:18px;font-weight:700;color:#0f172a;">${safeTitle}</p>` +
          (body
            ? `<p style="margin:0 0 16px 0;color:#475569;">${safeBody}</p>`
            : '') +
          (safeUrl
            ? `<div style="text-align:center;margin:20px 0;">` +
              `<a href="${safeUrl}" style="display:inline-block;background:linear-gradient(135deg,#f97316 0%,#ea580c 100%);background-color:#ea580c;color:#ffffff;text-decoration:none;font-weight:700;font-size:15px;padding:12px 40px;border-radius:999px;">مشاهده</a>` +
              `</div>`
            : ''),
      });
      return { subject: title, text: emailText, html };
    }

    // push / fcm: the adapters render a notification from `subject` + text
    // (an unset subject becomes the generic app name), and Web Push reads the
    // subscription it encrypts to out of `data`. Forward both, or a promotion
    // push is undeliverable.
    return {
      subject: title,
      text: smsText,
      data: {
        title,
        body,
        url,
        ...(payload?.subscription
          ? { subscription: payload.subscription }
          : {}),
      },
    };
  }
}
