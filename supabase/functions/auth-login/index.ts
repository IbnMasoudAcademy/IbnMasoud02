import { createClient } from 'jsr:@supabase/supabase-js@2';
import {
  isValidEmail,
  normalizeEmail,
  resolveSafePwaUrl,
  sendCredentialsEmail,
} from '../_shared/sendEmail.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function nd(s: unknown): string {
  return String(s ?? '')
    .trim()
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
}

function normalizePhone(raw: unknown): string {
  const ascii = nd(raw);
  if (!ascii) return '';
  const stripped = ascii.replace(/[\s\-().\u200E\u200F\u202A-\u202E]/g, '');
  const hasPlus = stripped.startsWith('+');
  const has00 = !hasPlus && stripped.startsWith('00');
  const digits = stripped.replace(/\D/g, '');
  if (!digits) return '';

  if (/^01[0125]\d{8}$/.test(digits)) return digits;
  if (/^1[0125]\d{8}$/.test(digits)) return '0' + digits;
  if (/^201[0125]\d{8}$/.test(digits)) return '0' + digits.slice(2);
  if (/^00201[0125]\d{8}$/.test(digits)) return '0' + digits.slice(4);
  if (/^2001[0125]\d{8}$/.test(digits)) return digits.slice(2);
  if (/^002001[0125]\d{8}$/.test(digits)) return digits.slice(4);

  if (hasPlus || has00) {
    const e164 = has00 ? digits.slice(2) : digits;
    if (/^[1-9]\d{7,14}$/.test(e164)) {
      return '+' + e164;
    }
  }
  return digits;
}

function isValidPhone(raw: unknown): boolean {
  const norm = normalizePhone(raw);
  return /^01[0125]\d{8}$/.test(norm) || /^\+[1-9]\d{7,14}$/.test(norm);
}

function toHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function hashPin(pin: string, salt: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: 100000 },
    key,
    256
  );
  return toHex(bits);
}

function randomSalt(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return toHex(bytes.buffer);
}

function generatePin(len = 4): string {
  const lo = 10 ** (len - 1);
  for (let k = 0; k < 500; k++) {
    const p = String(lo + Math.floor(Math.random() * 9 * lo));
    if (!/^(\d)\1+$/.test(p) && !'0123456789'.includes(p) && !'9876543210'.includes(p)) {
      return p;
    }
  }
  return String(lo + 2749).slice(0, len);
}

async function nextSeat(admin: ReturnType<typeof createClient>): Promise<number> {
  const { data: setRow } = await admin.from('app_settings').select('value').eq('key', 'first_seat').maybeSingle();
  const firstSeat = Math.max(100, Number(setRow?.value || 1001));
  const { data: top } = await admin
    .from('students')
    .select('seat')
    .order('seat', { ascending: false })
    .limit(1)
    .maybeSingle();
  return top?.seat ? Math.max(firstSeat, top.seat + 1) : firstSeat;
}

async function deriveAuthPassword(secret: string, email: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode('ims-v4-auth:' + email));
  return 'IMS_' + toHex(sig).slice(0, 40) + '!9';
}

const MAX_ATTEMPTS = 5;
const LOCK_MINUTES = 15;

async function checkLockout(admin: ReturnType<typeof createClient>, identifier: string): Promise<string | null> {
  const { data } = await admin
    .from('login_attempts')
    .select('failed_count, first_failed_at, locked_until')
    .eq('identifier', identifier)
    .maybeSingle();
  if (!data) return null;
  if (data.locked_until && new Date(data.locked_until).getTime() > Date.now()) {
    const minsLeft = Math.max(1, Math.ceil((new Date(data.locked_until).getTime() - Date.now()) / 60000));
    return `محاولات خاطئة كثيرة، حاول بعد ${minsLeft} دقيقة`;
  }
  return null;
}

async function recordFailure(admin: ReturnType<typeof createClient>, identifier: string): Promise<string | null> {
  const now = new Date();
  const { data } = await admin
    .from('login_attempts')
    .select('failed_count, first_failed_at')
    .eq('identifier', identifier)
    .maybeSingle();

  let count = 1;
  let firstAt = now.toISOString();
  if (data) {
    const elapsedMs = now.getTime() - new Date(data.first_failed_at).getTime();
    if (elapsedMs <= LOCK_MINUTES * 60 * 1000) {
      count = (data.failed_count || 0) + 1;
      firstAt = data.first_failed_at;
    }
  }
  const lockedUntil =
    count >= MAX_ATTEMPTS ? new Date(now.getTime() + LOCK_MINUTES * 60 * 1000).toISOString() : null;

  await admin.from('login_attempts').upsert({
    identifier,
    failed_count: count,
    first_failed_at: firstAt,
    locked_until: lockedUntil,
    updated_at: now.toISOString(),
  });

  if (lockedUntil) {
    return 'محاولات خاطئة كثيرة، تم قفل الحساب لمدة 15 دقيقة';
  }
  return null;
}

async function clearFailures(admin: ReturnType<typeof createClient>, identifier: string) {
  await admin.from('login_attempts').delete().eq('identifier', identifier);
}

async function mintSupabaseSession(
  admin: ReturnType<typeof createClient>,
  anonClient: ReturnType<typeof createClient>,
  serviceSecret: string,
  email: string,
  existingAuthId: string | null,
  appMetadata: Record<string, string>
) {
  const password = await deriveAuthPassword(serviceSecret, email);
  let userId = existingAuthId;

  if (userId) {
    const { error: updErr } = await admin.auth.admin.updateUserById(userId, {
      email,
      password,
      email_confirm: true,
      app_metadata: appMetadata,
    });
    if (updErr) {
      userId = null;
    }
  }

  if (!userId) {
    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      app_metadata: appMetadata,
    });
    if (createErr) {
      // User email might already exist in auth.users
      const { data: list } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
      const found = list?.users?.find((u) => u.email?.toLowerCase() === email.toLowerCase());
      if (!found) throw new Error(createErr.message);
      userId = found.id;
      await admin.auth.admin.updateUserById(userId, {
        password,
        email_confirm: true,
        app_metadata: appMetadata,
      });
    } else {
      userId = created.user.id;
    }
  }

  const { data: signInData, error: signInErr } = await anonClient.auth.signInWithPassword({
    email,
    password,
  });
  if (signInErr || !signInData.session) {
    throw new Error(signInErr?.message || 'فشل إنشاء جلسة الدخول');
  }
  return { userId, session: signInData.session };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const anonClient = createClient(supabaseUrl, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const body = await req.json().catch(() => ({}));
    const action = String(body.action || '');

    // Keepalive ping for GitHub Actions cron
    if (action === 'health_ping') {
      const { count } = await admin.from('classes').select('*', { count: 'exact', head: true });
      return json({ ok: true, status: 'healthy', classes: count ?? 0, ts: new Date().toISOString() });
    }

    // Student Login (seat + PIN)
    if (action === 'student_login') {
      const seatStr = nd(body.seat).replace(/\D/g, '');
      const pin = nd(body.pin).replace(/\D/g, '');
      if (!/^\d{1,8}$/.test(seatStr) || !/^\d{4,8}$/.test(pin)) {
        return json({ ok: false, msg: 'اكتب رقم الجلوس والرقم السري بالأرقام (4 إلى 8 أرقام)' });
      }
      const seat = Number(seatStr);
      const lockKey = `student:${seat}`;
      const lockedMsg = await checkLockout(admin, lockKey);
      if (lockedMsg) return json({ ok: false, msg: lockedMsg });

      const { data: student } = await admin
        .from('students')
        .select('seat, auth_user_id, name, class_id, is_active, is_coordinator, login_count')
        .eq('seat', seat)
        .maybeSingle();

      const { data: cred } = await admin
        .from('auth_credentials')
        .select('pin_hash, pin_salt')
        .eq('account_type', 'student')
        .eq('account_key', String(seat))
        .maybeSingle();

      if (!student || !cred) {
        const lockAfter = await recordFailure(admin, lockKey);
        return json({ ok: false, msg: lockAfter || 'رقم الجلوس أو الرقم السري غير صحيح' });
      }

      if (!student.is_active) {
        return json({ ok: false, msg: 'هذا الحساب موقوف حالياً، تواصل مع إدارة الأكاديمية' });
      }

      const computed = await hashPin(pin, cred.pin_salt);
      if (!timingSafeEqual(computed, cred.pin_hash)) {
        const lockAfter = await recordFailure(admin, lockKey);
        return json({ ok: false, msg: lockAfter || 'رقم الجلوس أو الرقم السري غير صحيح' });
      }

      await clearFailures(admin, lockKey);

      const email = `student_${seat}@ims.academy.local`;
      const { userId, session } = await mintSupabaseSession(
        admin,
        anonClient,
        serviceRoleKey,
        email,
        student.auth_user_id,
        {
          role: 'student',
          seat: String(seat),
          class_id: student.class_id,
          name: student.name,
          is_coordinator: String(Boolean(student.is_coordinator)),
        }
      );

      await admin
        .from('students')
        .update({
          auth_user_id: userId,
          last_login_at: new Date().toISOString(),
          login_count: (student.login_count || 0) + 1,
        })
        .eq('seat', seat);

      return json({
        ok: true,
        session: {
          access_token: session.access_token,
          refresh_token: session.refresh_token,
          expires_at: session.expires_at,
        },
        profile: {
          role: 'student',
          seat: student.seat,
          name: student.name,
          class_id: student.class_id,
          is_coordinator: Boolean(student.is_coordinator),
        },
      });
    }

    // Staff Login (teacher_id OR Egyptian phone + PIN/password)
    if (action === 'staff_login') {
      const rawId = nd(body.identifier).trim();
      const pin = nd(body.pin).trim();
      if (!rawId || pin.length < 4 || pin.length > 32) {
        return json({ ok: false, msg: 'أدخل كود المعلم أو رقم الهاتف وكلمة المرور الصحيحة' });
      }

      const normPhone = normalizePhone(rawId);
      let staff = null;
      if (isValidPhone(rawId)) {
        const { data } = await admin
          .from('staff_users')
          .select('teacher_id, auth_user_id, name, phone, role, is_active, login_count')
          .eq('phone', normPhone)
          .maybeSingle();
        staff = data;
      }
      if (!staff) {
        const { data } = await admin
          .from('staff_users')
          .select('teacher_id, auth_user_id, name, phone, role, is_active, login_count')
          .ilike('teacher_id', rawId)
          .maybeSingle();
        staff = data;
      }

      const lockKey = `staff:${staff ? staff.teacher_id.toUpperCase() : rawId.toUpperCase()}`;
      const lockedMsg = await checkLockout(admin, lockKey);
      if (lockedMsg) return json({ ok: false, msg: lockedMsg });

      if (!staff) {
        const lockAfter = await recordFailure(admin, lockKey);
        return json({ ok: false, msg: lockAfter || 'بيانات دخول المعلم/المشرف غير صحيحة' });
      }

      if (!staff.is_active) {
        return json({ ok: false, msg: 'تم إيقاف هذا الحساب من قبل إدارة الأكاديمية' });
      }

      const { data: cred } = await admin
        .from('auth_credentials')
        .select('pin_hash, pin_salt')
        .eq('account_type', 'staff')
        .eq('account_key', staff.teacher_id)
        .maybeSingle();

      if (!cred) {
        const lockAfter = await recordFailure(admin, lockKey);
        return json({ ok: false, msg: lockAfter || 'بيانات دخول المعلم/المشرف غير صحيحة' });
      }

      const computed = await hashPin(pin, cred.pin_salt);
      let matched = timingSafeEqual(computed, cred.pin_hash);
      if (!matched && pin.toLowerCase() !== pin) {
        const computedLower = await hashPin(pin.toLowerCase(), cred.pin_salt);
        matched = timingSafeEqual(computedLower, cred.pin_hash);
      }
      if (!matched) {
        const lockAfter = await recordFailure(admin, lockKey);
        return json({ ok: false, msg: lockAfter || 'بيانات دخول المعلم/المشرف غير صحيحة' });
      }

      await clearFailures(admin, lockKey);

      const email = `staff_${staff.teacher_id.toLowerCase()}@ims.academy.local`;
      const { userId, session } = await mintSupabaseSession(
        admin,
        anonClient,
        serviceRoleKey,
        email,
        staff.auth_user_id,
        {
          role: staff.role,
          teacher_id: staff.teacher_id,
          name: staff.name,
        }
      );

      await admin
        .from('staff_users')
        .update({
          auth_user_id: userId,
          last_login_at: new Date().toISOString(),
          login_count: (staff.login_count || 0) + 1,
        })
        .eq('teacher_id', staff.teacher_id);

      const { data: assignments } = await admin
        .from('staff_assignments')
        .select('class_id, subject_id, role')
        .eq('teacher_id', staff.teacher_id);

      return json({
        ok: true,
        session: {
          access_token: session.access_token,
          refresh_token: session.refresh_token,
          expires_at: session.expires_at,
        },
        profile: {
          role: staff.role,
          teacher_id: staff.teacher_id,
          name: staff.name,
        },
        assignments: assignments || [],
      });
    }

    // Public Self-Registration Request (Student or Teacher)
    if (action === 'submit_registration') {
      const reqType = body.request_type === 'teacher' ? 'teacher' : 'student';
      const name = String(body.name || '').trim().replace(/\s+/g, ' ');
      const phone = normalizePhone(body.phone);
      const email = normalizeEmail(body.email);
      const classId = body.class_id ? String(body.class_id).trim() : null;
      const subjectNote = String(body.subject_note || '').trim().slice(0, 200);
      const notes = String(body.notes || '').trim().slice(0, 500);

      if (name.split(' ').length < 2 || name.length < 4) {
        return json({ ok: false, msg: 'يرجى كتابة الاسم ثنائياً على الأقل' });
      }
      if (!isValidPhone(body.phone)) {
        return json({ ok: false, msg: 'يرجى إدخال رقم هاتف مصري صحيح (010... / +20...) أو رقم دولي يبدأ بـ + أو 00' });
      }
      if (email && !isValidEmail(email)) {
        return json({ ok: false, msg: 'يرجى إدخال بريد إلكتروني صحيح أو تركه فارغاً' });
      }
      if (reqType === 'student' && !classId) {
        return json({ ok: false, msg: 'يرجى اختيار الفرقة الدراسية' });
      }

      // Check existing pending request
      const { data: existing } = await admin
        .from('registration_requests')
        .select('id')
        .eq('phone', phone)
        .eq('status', 'pending')
        .maybeSingle();

      if (existing) {
        return json({ ok: false, msg: 'يوجد طلب تسجيل سابق قيد المراجعة بنفس رقم الهاتف' });
      }

      if (reqType === 'student') {
        const { data: existingStudent } = await admin
          .from('students')
          .select('seat')
          .eq('phone', phone)
          .maybeSingle();
        if (existingStudent) {
          return json({ ok: false, msg: 'رقم الهاتف مسجل مسبقاً لطالب في الأكاديمية، تواصل مع الإدارة لاستعادة بياناتك' });
        }

        // Check optional setting `auto_approve_students` (defaults to 'لا' — only auto-approves when explicitly 'نعم')
        const { data: settingsRows } = await admin
          .from('app_settings')
          .select('key, value')
          .in('key', ['auto_approve_students', 'app_url']);
        const autoApproveVal = settingsRows?.find((r) => r.key === 'auto_approve_students')?.value || '';
        const pwaUrl = resolveSafePwaUrl(settingsRows?.find((r) => r.key === 'app_url')?.value);

        if (autoApproveVal.trim() === 'نعم') {
          const seat = await nextSeat(admin);
          const plainPin = generatePin(4);
          const salt = randomSalt();
          const pinHash = await hashPin(plainPin, salt);

          const { error: stErr } = await admin.from('students').insert({
            seat,
            name,
            phone,
            email,
            class_id: classId,
            is_active: true,
            added_by: 'تسجيل ذاتي تلقائي',
          });
          if (stErr) throw stErr;

          const { error: credErr } = await admin.from('auth_credentials').upsert({
            account_type: 'student',
            account_key: String(seat),
            pin_hash: pinHash,
            pin_salt: salt,
            updated_at: new Date().toISOString(),
          });
          if (credErr) throw credErr;

          await admin.from('registration_requests').insert({
            request_type: 'student',
            name,
            phone,
            email,
            class_id: classId,
            subject_note: subjectNote,
            notes,
            status: 'approved',
            reviewed_by: 'AUTO',
            reviewed_at: new Date().toISOString(),
            assigned_seat: seat,
          });

          await admin.from('notifications').insert({
            recipient_type: 'staff',
            recipient_id: 'admins',
            class_id: classId,
            kind: 'registration',
            title: 'تسجيل طالب جديد (تفعيل تلقائي)',
            body: `${name} — جلوس #${seat} (${phone})`,
            target_tab: 'admin-requests',
          });

          const emailRes = await sendCredentialsEmail({
            to: email,
            name,
            accountType: 'student',
            code: String(seat),
            pin: plainPin,
            isReset: false,
            pwaUrl,
          });

          return json({
            ok: true,
            auto_approved: true,
            seat,
            plain_pin: plainPin,
            name,
            phone,
            email,
            email_sent: emailRes.sent,
            email_address: email || null,
            email_reason: emailRes.reason || null,
            class_id: classId,
            msg: 'تم إنشاء حسابك وتفعيله فوراً! احتفظ برقم الجلوس والرقم السري الآن.',
          });
        }
      }

      const { data: inserted, error: insErr } = await admin
        .from('registration_requests')
        .insert({
          request_type: reqType,
          name,
          phone,
          email,
          class_id: reqType === 'student' ? classId : null,
          subject_note: subjectNote,
          notes,
          status: 'pending',
        })
        .select('id')
        .single();

      if (insErr) throw insErr;

      // Notify admins via Realtime notifications
      await admin.from('notifications').insert({
        recipient_type: 'staff',
        recipient_id: 'admins',
        class_id: classId,
        kind: 'registration',
        title: reqType === 'student' ? 'طلب تسجيل طالب جديد' : 'طلب انضمام معلم جديد',
        body: `${name} (${phone})`,
        target_tab: 'admin-requests',
      });

      return json({
        ok: true,
        auto_approved: false,
        id: inserted.id,
        name,
        phone,
        email,
        msg: 'تم استلام طلبك بنجاح، ستقوم إدارة الأكاديمية بمراجعته وإرسال بيانات الدخول إليك',
      });
    }

    return json({ ok: false, msg: 'طلب غير معروف' }, 400);
  } catch (err) {
    console.error('auth-login error:', err);
    return json({ ok: false, msg: 'حدث خطأ في الخادم، حاول مرة أخرى' }, 500);
  }
});
