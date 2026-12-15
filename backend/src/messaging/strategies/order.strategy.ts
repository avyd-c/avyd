import { CompiledContent, MessageStrategy, OutboundMessage } from '../types';
import { escapeHtml, renderEmailShell } from './email-template';

// The keys this strategy reads out of `OutboundMessage.payload`, which is
// declared as `Record<string, any>`. Narrowing it to a concrete shape keeps
// every read below typed (and `undefined` is what it really can be at runtime).
interface OrderPayload {
  orderNumber?: string;
  customerName?: string;
  total?: number;
  orderType?: string;
  table?: string;
  // Event pushes (status change, stock alert) send an already-translated
  // title/body instead of order-created wording, plus the collapse tag and
  // deep-link data the client needs.
  title?: string;
  body?: string;
  tag?: string;
  data?: Record<string, unknown>;
}

/**
 * Owner-facing Persian labels for the order types the machine can store.
 *
 * A const object rather than a TS `enum` (house rule), and an unknown type
 * falls through to its raw value rather than rendering an empty label.
 */
const ORDER_TYPE_LABELS = {
  dine_in: 'حضوری',
  takeaway: 'بیرون‌بر',
  delivery: 'ارسال',
} as const;

/** Toman are whole units here; a missing or unparsable amount reads as zero. */
function amount(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

export class OrderStrategy implements MessageStrategy {
  readonly kind = 'transactional' as const;

  compile(input: OutboundMessage): CompiledContent {
    const { channel } = input;
    const payload: OrderPayload | undefined = input.payload;
    const orderNumber: string = payload?.orderNumber ?? '';
    const customerName: string = payload?.customerName ?? '';
    const total: number = amount(payload?.total);
    const orderType: string = payload?.orderType ?? '';
    const table: string = (payload?.table ?? '').trim();

    const typeLabel =
      ORDER_TYPE_LABELS[orderType as keyof typeof ORDER_TYPE_LABELS] ??
      orderType;
    // A takeaway or delivery order has no table; an empty "میز: " clause would
    // read to the owner as a bug in the message, not as a missing field.
    const tableClause = table ? ` - میز: ${table}` : '';
    const typeClause = `نوع سفارش: ${typeLabel}${tableClause}`;

    // Fixed SMS wording — the vendor's transactional template is rendered from
    // this body, so it carries no `data` (that is the OTP endpoint's channel)
    // and no link (a URL in a text read on the floor goes stale).
    const smsText = [
      'سفارش جدید ثبت شد',
      `شماره سفارش: ${orderNumber}`,
      `مشتری: ${customerName}`,
      typeClause,
      `مبلغ کل: ${total} تومان`,
    ].join('\n');

    if (channel === 'sms') {
      return { text: smsText };
    }

    if (channel === 'email') {
      const subject = `سفارش جدید: ${orderNumber}`;
      const safeNumber = escapeHtml(orderNumber);
      const safeCustomer = escapeHtml(customerName);
      const safeType = escapeHtml(typeClause);
      const text =
        `آوید — ${subject}\n\n` +
        `سفارش جدیدی ثبت شد.\n\n` +
        `شماره سفارش: ${orderNumber}\n` +
        `مشتری: ${customerName}\n` +
        `${typeClause}\n` +
        `مبلغ کل: ${total} تومان\n\n` +
        `تیم آوید`;
      const html = renderEmailShell({
        subject,
        preheader: `سفارش جدید ${orderNumber} برای ${customerName} ثبت شد.`,
        bodyHtml:
          `<p style="margin:0 0 8px 0;font-size:18px;font-weight:700;color:#0f172a;">سفارش جدیدی ثبت شد.</p>` +
          `<p style="margin:0 0 4px 0;color:#475569;">شماره سفارش: <b dir="ltr" style="color:#0f172a;">${safeNumber}</b></p>` +
          `<p style="margin:0 0 4px 0;color:#475569;">مشتری: <b style="color:#0f172a;">${safeCustomer}</b></p>` +
          `<p style="margin:0 0 4px 0;color:#475569;">${safeType}</p>` +
          `<p style="margin:0;color:#475569;">مبلغ کل: <b style="color:#ea580c;">${total}</b> تومان</p>`,
      });
      return { subject, text, html };
    }

    // push: same Persian wording as SMS, plus subscription data for encryption
    // fcm: the same wording for the native channel, which has no subscription
    // (FCM owns delivery to the device token) and only needs tag/deep-link data.
    if (channel === 'push' || channel === 'fcm') {
      const sub = (
        payload as OrderPayload & {
          subscription?: { endpoint: string; p256dh: string; auth: string };
        }
      ).subscription;
      return {
        text: payload?.body ?? smsText,
        subject: payload?.title ?? 'آوید — سفارش جدید',
        data: {
          ...(channel === 'push' ? { subscription: sub ?? {} } : {}),
          // Absent on the order-created push, which keeps its old shape.
          ...(payload?.tag ? { tag: payload.tag } : {}),
          ...(payload?.data ? { data: payload.data } : {}),
        },
      };
    }

    // any other channel: the same facts, no template of its own.
    return { text: smsText };
  }
}
