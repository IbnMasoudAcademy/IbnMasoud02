export const DEFAULT_PWA_URL = 'https://ibnmasoudacademy.github.io/IbnMasoud02/';
export const DEFAULT_APK_URL = 'https://github.com/IbnMasoudAcademy/IbnMasoud02/releases/latest';
const SENDER_NAME = 'أكاديمية ابن مسعود للعلوم الشرعية';
const EMAIL_TIMEOUT_MS = 10_000;

export interface EmailSendResult {
  sent: boolean;
  reason?: string;
  to?: string;
}

export function normalizeEmail(raw: unknown): string {
  return String(raw ?? '').trim().toLowerCase();
}

export function isValidEmail(raw: unknown): boolean {
  const clean = normalizeEmail(raw);
  if (!clean || clean.length > 254) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean);
}

export function resolveSafePwaUrl(raw?: string | null): string {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return DEFAULT_PWA_URL;
  const lower = trimmed.toLowerCase();
  if (
    lower.includes('localhost') ||
    lower.includes('127.0.0.1') ||
    lower.startsWith('capacitor://') ||
    !/^https?:\/\//i.test(trimmed)
  ) {
    return DEFAULT_PWA_URL;
  }
  return trimmed;
}

/**
 * Builds a pre-filled quick login link (`?seat=` or `?code=`) WITHOUT ever embedding the PIN.
 */
export function buildPreFilledPwaUrl(
  baseUrl: string,
  accountType: 'student' | 'staff',
  code: string
): string {
  const safeBase = resolveSafePwaUrl(baseUrl);
  const cleanCode = String(code ?? '').trim();
  if (!cleanCode) return safeBase;
  const param = accountType === 'staff' ? 'code' : 'seat';
  const sep = safeBase.includes('?') ? '&' : '?';
  return `${safeBase}${sep}${param}=${encodeURIComponent(cleanCode)}`;
}

/**
 * Checks whether Gmail Relay env secrets are configured (never exposes secret values).
 */
export function isEmailRelayConfigured(): boolean {
  const relayUrl = (Deno.env.get('MAIL_RELAY_URL') || '').trim();
  const relaySecret = (Deno.env.get('MAIL_RELAY_SECRET') || '').trim();
  return Boolean(relayUrl && relaySecret);
}

function escapeHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Sends a single email via Google Apps Script Gmail Relay (`MAIL_RELAY_URL` + `MAIL_RELAY_SECRET`).
 * Strictly non-blocking & safe: NEVER throws; returns `{ sent: false, reason }` on any failure.
 */
export async function sendEmail(params: {
  to: string;
  subject: string;
  text: string;
  html: string;
}): Promise<EmailSendResult> {
  const cleanTo = normalizeEmail(params.to);
  if (!cleanTo) {
    return { sent: false, reason: 'no_email' };
  }
  if (!isValidEmail(cleanTo)) {
    return { sent: false, reason: 'invalid_email', to: cleanTo };
  }

  const relayUrl = (Deno.env.get('MAIL_RELAY_URL') || '').trim();
  const relaySecret = (Deno.env.get('MAIL_RELAY_SECRET') || '').trim();
  if (!relayUrl || !relaySecret) {
    return { sent: false, reason: 'relay_not_configured', to: cleanTo };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), EMAIL_TIMEOUT_MS);

  try {
    const res = await fetch(relayUrl, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({
        secret: relaySecret,
        to: cleanTo,
        subject: params.subject,
        text: params.text,
        html: params.html,
        senderName: SENDER_NAME,
      }),
      signal: controller.signal,
    });

    const rawBody = await res.text().catch(() => '');
    if (!res.ok) {
      console.warn(`sendEmail HTTP ${res.status}:`, rawBody.slice(0, 200));
      return { sent: false, reason: `http_${res.status}`, to: cleanTo };
    }

    // Apps Script web apps typically respond with JSON `{ ok: true }` or `{ status: 'ok' }`
    if (rawBody.trim().startsWith('{')) {
      try {
        const parsed = JSON.parse(rawBody) as { ok?: boolean; success?: boolean; error?: string; message?: string };
        if (parsed.ok === false || parsed.success === false) {
          console.warn('sendEmail relay rejected:', parsed.error || parsed.message || 'unknown');
          return { sent: false, reason: String(parsed.error || parsed.message || 'relay_rejected'), to: cleanTo };
        }
      } catch {
        // Non-JSON 200 response from relay — treat as sent
      }
    }

    return { sent: true, to: cleanTo };
  } catch (err) {
    const isAbort = err instanceof DOMException && err.name === 'AbortError';
    console.warn('sendEmail failed:', isAbort ? 'timeout' : err);
    return { sent: false, reason: isAbort ? 'timeout' : 'network_error', to: cleanTo };
  } finally {
    clearTimeout(timer);
  }
}

export interface CredentialsEmailParams {
  to: string;
  name: string;
  accountType: 'student' | 'staff';
  code: string;
  pin: string;
  isReset?: boolean;
  pwaUrl?: string | null;
  apkUrl?: string | null;
}

/**
 * Builds an elegant Arabic RTL HTML & plain-text email with Academy colors (#0F5132 & #C89B3C)
 * and sends login credentials safely via `sendEmail`.
 */
export async function sendCredentialsEmail(params: CredentialsEmailParams): Promise<EmailSendResult> {
  const cleanTo = normalizeEmail(params.to);
  if (!cleanTo) {
    return { sent: false, reason: 'no_email' };
  }

  const pwaUrl = buildPreFilledPwaUrl(resolveSafePwaUrl(params.pwaUrl), params.accountType, params.code);
  const apkUrl = (params.apkUrl || '').trim() || DEFAULT_APK_URL;
  const isStaff = params.accountType === 'staff';
  const isReset = Boolean(params.isReset);

  const codeLabel = isStaff ? 'كود المعلم / المشرف' : 'رقم الجلوس';
  const roleBadge = isStaff ? 'حساب الكادر التعليمي والإشرافي' : 'حساب الطالب';

  const subject = isReset
    ? `تحديث الرقم السري — ${SENDER_NAME}`
    : isStaff
    ? `بيانات دخولك كمعلم/مشرف — ${SENDER_NAME}`
    : `بيانات دخولك إلى منصة ${SENDER_NAME}`;

  const introLine = isReset
    ? 'تم توليد رقم سري جديد لحسابك في منصة أكاديمية ابن مسعود للعلوم الشرعية. يرجى استخدام البيانات التالية لتسجيل الدخول:'
    : isStaff
    ? 'نرحّب بانضمامك إلى الكادر التعليمي والإشرافي في أكاديمية ابن مسعود للعلوم الشرعية. تم تفعيل حسابك بنجاح، وإليك بيانات الدخول:'
    : 'نرحّب بك في أكاديمية ابن مسعود للعلوم الشرعية، ونسأل الله لك التوفيق والسداد في طلب العلم. تم تفعيل حسابك بنجاح، وإليك بيانات الدخول:';

  const safeName = escapeHtml(params.name);
  const safeCode = escapeHtml(params.code);
  const safePin = escapeHtml(params.pin);
  const safePwaUrl = escapeHtml(pwaUrl);
  const safeApkUrl = escapeHtml(apkUrl);

  const text = [
    `السلام عليكم ورحمة الله وبركاته،`,
    `الأخ الكريم / الأخت الكريمة: ${params.name}`,
    '',
    introLine,
    '',
    `${codeLabel}: ${params.code}`,
    `الرقم السري: ${params.pin}`,
    '',
    `رابط تطبيق الويب (PWA):`,
    pwaUrl,
    '',
    `رابط تحميل تطبيق الأندرويد (APK):`,
    apkUrl,
    '',
    `تنبيه: يرجى الاحتفاظ بالرقم السري وعدم مشاركته مع أحد.`,
    `مع تحيات إدارة ${SENDER_NAME}`,
  ].join('\n');

  const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#F4F6F4;font-family:'Segoe UI',Tahoma,Arial,sans-serif;direction:rtl;text-align:right;color:#1A2421;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#F4F6F4;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:560px;background-color:#FFFFFF;border-radius:16px;overflow:hidden;border:1px solid #E2E8E4;box-shadow:0 6px 20px rgba(15,81,50,0.08);">
          <!-- Header -->
          <tr>
            <td style="background-color:#0F5132;padding:26px 24px;text-align:center;border-bottom:4px solid #C89B3C;">
              <div style="display:inline-block;background-color:rgba(200,155,60,0.18);color:#F6DDA1;font-size:12px;font-weight:700;padding:5px 14px;border-radius:999px;margin-bottom:10px;border:1px solid rgba(200,155,60,0.45);">
                ${escapeHtml(roleBadge)}
              </div>
              <h1 style="margin:0;color:#FFFFFF;font-size:21px;line-height:1.5;font-weight:700;">
                ${SENDER_NAME}
              </h1>
            </td>
          </tr>

          <!-- Body -->
          <tr>
            <td style="padding:26px 24px 20px 24px;">
              <p style="margin:0 0 8px 0;font-size:16px;font-weight:700;color:#0F5132;">
                السلام عليكم ورحمة الله وبركاته،
              </p>
              <p style="margin:0 0 14px 0;font-size:16px;font-weight:700;color:#1A2421;">
                مرحباً بك يا ${safeName}
              </p>
              <p style="margin:0 0 22px 0;font-size:15px;line-height:1.8;color:#3A4A44;">
                ${escapeHtml(introLine)}
              </p>

              <!-- Credentials Box (LTR isolated) -->
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#F7FAF8;border:2px solid #0F5132;border-radius:14px;margin-bottom:22px;">
                <tr>
                  <td width="50%" style="padding:18px 12px;text-align:center;border-left:1px solid #DCE7E1;">
                    <div style="font-size:13px;font-weight:700;color:#4E635A;margin-bottom:6px;">
                      ${escapeHtml(codeLabel)}
                    </div>
                    <div dir="ltr" style="font-size:26px;font-weight:800;color:#0F5132;letter-spacing:1.5px;font-family:'Courier New',Consolas,monospace;">
                      ${safeCode}
                    </div>
                  </td>
                  <td width="50%" style="padding:18px 12px;text-align:center;background-color:#FCF9F1;border-radius:12px 0 0 12px;">
                    <div style="font-size:13px;font-weight:700;color:#7A5600;margin-bottom:6px;">
                      الرقم السري
                    </div>
                    <div dir="ltr" style="font-size:26px;font-weight:800;color:#8A6200;letter-spacing:2px;font-family:'Courier New',Consolas,monospace;">
                      ${safePin}
                    </div>
                  </td>
                </tr>
              </table>

              <!-- Action Buttons -->
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin-bottom:18px;">
                <tr>
                  <td align="center" style="padding-bottom:10px;">
                    <a href="${safePwaUrl}" target="_blank" rel="noopener noreferrer" style="display:block;background-color:#0F5132;color:#FFFFFF;text-decoration:none;font-size:15px;font-weight:700;padding:13px 20px;border-radius:12px;text-align:center;">
                      فتح تطبيق الويب (PWA)
                    </a>
                  </td>
                </tr>
                <tr>
                  <td align="center">
                    <a href="${safeApkUrl}" target="_blank" rel="noopener noreferrer" style="display:block;background-color:#C89B3C;color:#1D1500;text-decoration:none;font-size:15px;font-weight:700;padding:13px 20px;border-radius:12px;text-align:center;">
                      تحميل تطبيق الأندرويد (APK)
                    </a>
                  </td>
                </tr>
              </table>

              <!-- Security Tip -->
              <div style="background-color:#FFFDF7;border:1px solid #EAD7A4;border-radius:10px;padding:12px 14px;font-size:13px;line-height:1.7;color:#6E5108;">
                <strong>تنبيه أمني:</strong> يرجى الاحتفاظ برقمك السري وعدم مشاركته مع أي شخص. إذا واجهت أي صعوبة في الدخول يمكنك التواصل مع إدارة الأكاديمية.
              </div>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background-color:#F8FAF9;padding:16px 24px;text-align:center;border-top:1px solid #E8EFEA;font-size:12px;color:#64746D;line-height:1.7;">
              هذه رسالة آلية من منصة <strong>${SENDER_NAME}</strong><br />
              نسأل الله لنا ولكم العلم النافع والعمل الصالح.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return sendEmail({ to: cleanTo, subject, text, html });
}

export interface OtpEmailParams {
  to: string;
  name: string;
  otp: string;
  accountLabel: string;
  expiresMinutes?: number;
}

/**
 * Sends a temporary 6-digit OTP email for self-service PIN reset (valid 15 minutes).
 */
export async function sendOtpEmail(params: OtpEmailParams): Promise<EmailSendResult> {
  const cleanTo = normalizeEmail(params.to);
  if (!cleanTo) return { sent: false, reason: 'no_email' };

  const expires = params.expiresMinutes ?? 15;
  const subject = `رمز التحقق لاستعادة الرقم السري — ${SENDER_NAME}`;
  const safeName = escapeHtml(params.name);
  const safeOtp = escapeHtml(params.otp);
  const safeLabel = escapeHtml(params.accountLabel);

  const text = [
    `السلام عليكم ورحمة الله وبركاته،`,
    `مرحباً يا ${params.name}،`,
    '',
    `تلقّينا طلباً لاستعادة الرقم السري لحسابك (${params.accountLabel}) في ${SENDER_NAME}.`,
    `رمز التحقق المؤقت (صالح لمدة ${expires} دقيقة):`,
    params.otp,
    '',
    `ملاحظة: لا يتغير رقمك السري الحالي إلا بعد إدخال هذا الرمز داخل التطبيق.`,
    `إذا لم تطلب هذا الرمز فتجاهل هذه الرسالة ولا تشاركه مع أحد.`,
    `مع تحيات إدارة ${SENDER_NAME}`,
  ].join('\n');

  const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#F6F3EC;font-family:'Segoe UI',Tahoma,Arial,sans-serif;direction:rtl;text-align:right;color:#1F1B14;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#F6F3EC;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:540px;background-color:#FFFDF8;border-radius:16px;overflow:hidden;border:1px solid #E2DCCD;">
          <tr>
            <td style="background-color:#0F6B5C;padding:22px 20px;text-align:center;border-bottom:4px solid #B07A1E;">
              <h1 style="margin:0;color:#FFFFFF;font-size:20px;font-weight:700;">${SENDER_NAME}</h1>
            </td>
          </tr>
          <tr>
            <td style="padding:24px;">
              <p style="margin:0 0 10px 0;font-size:16px;font-weight:700;color:#0F6B5C;">السلام عليكم ورحمة الله وبركاته،</p>
              <p style="margin:0 0 14px 0;font-size:15px;line-height:1.8;">
                مرحباً يا <strong>${safeName}</strong>، إليك رمز التحقق المؤقت لاستعادة الرقم السري لحسابك (<strong>${safeLabel}</strong>):
              </p>
              <div style="background-color:#F8EED8;border:2px solid #B07A1E;border-radius:14px;padding:18px;text-align:center;margin:18px 0;">
                <div style="font-size:12px;font-weight:700;color:#80550D;margin-bottom:6px;">رمز التحقق المؤقت (صالح لمدة ${expires} دقيقة)</div>
                <div dir="ltr" style="font-size:32px;font-weight:800;letter-spacing:6px;color:#0F6B5C;font-family:'Courier New',Consolas,monospace;">
                  ${safeOtp}
                </div>
              </div>
              <p style="margin:0;font-size:13px;line-height:1.7;color:#5A5143;">
                <strong>تنبيه أمني:</strong> لا يتغير رقمك السري إلا بعد إدخال هذا الرمز في التطبيق. إذا لم تطلب هذا الإجراء فيمكنك تجاهل الرسالة بأمان، ولا تشارك الرمز مع أي شخص.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return sendEmail({ to: cleanTo, subject, text, html });
}
