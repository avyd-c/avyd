/**
 * Shared HTML shell for all Persian transactional emails.
 *
 * Every email is RTL (`dir="rtl"`, `lang="fa"`), uses only inline styles and
 * table layout so it renders in Gmail/Outlook, and carries the orange brand
 * header. Strategies pass the inner body; this file owns the wrapper.
 */

/** Escape user-controlled strings before inlining them into HTML. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface EmailShellOptions {
  /** Shown in `<title>` and as the hidden preheader line. */
  subject: string;
  /** One-line preview shown by mail clients next to the subject. */
  preheader: string;
  /** Inner body HTML (already escaped by the caller). */
  bodyHtml: string;
}

const FONT_STACK = "Vazirmatn, Tahoma, 'Segoe UI', Arial, sans-serif";

export function renderEmailShell({
  subject,
  preheader,
  bodyHtml,
}: EmailShellOptions): string {
  const safeSubject = escapeHtml(subject);
  const safePreheader = escapeHtml(preheader);
  return (
    `<!doctype html>` +
    `<html dir="rtl" lang="fa"><head>` +
    `<meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width, initial-scale=1.0">` +
    `<title>${safeSubject}</title>` +
    `</head>` +
    `<body style="margin:0;padding:0;background-color:#f1f5f9;font-family:${FONT_STACK};">` +
    // Preheader: visible in the inbox preview, invisible in the body.
    `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${safePreheader}</div>` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f1f5f9;padding:24px 12px;">` +
    `<tr><td align="center">` +
    `<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden;">` +
    // Brand header.
    `<tr><td style="background:linear-gradient(135deg,#f97316 0%,#ea580c 100%);background-color:#ea580c;padding:24px 32px;text-align:center;">` +
    `<div style="color:#ffffff;font-size:22px;font-weight:800;">آوید</div>` +
    `<div style="color:#ffedd5;font-size:13px;margin-top:4px;">${safeSubject}</div>` +
    `</td></tr>` +
    // Body.
    `<tr><td style="padding:32px 32px 8px 32px;color:#1e293b;font-size:15px;line-height:2;">${bodyHtml}</td></tr>` +
    // Footer.
    `<tr><td style="padding:16px 32px 28px 32px;">` +
    `<div style="border-top:1px solid #e2e8f0;padding-top:16px;color:#94a3b8;font-size:12px;line-height:2;text-align:center;">` +
    `این ایمیل به‌صورت خودکار ارسال شده است؛ لطفاً به آن پاسخ ندهید.<br>تیم آوید` +
    `</div>` +
    `</td></tr>` +
    `</table>` +
    `</td></tr></table>` +
    `</body></html>`
  );
}
