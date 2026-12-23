import { createClient } from 'jsr:@supabase/supabase-js@2';
import {
  isValidEmail,
  normalizeEmail,
  resolveSafePwaUrl,
  sendCredentialsEmail,
  sendOtpEmail,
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

function generateOtp6(): string {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return String(100000 + (arr[0] % 900000));
}

async function checkAndBumpRateLimit(
  admin: ReturnType<typeof createClient>,
  identifier: string,
  maxRequests: number,
  windowMinutes: number
): Promise<{ allowed: boolean; minsLeft: number }> {
  const now = new Date();
  const { data } = await admin
    .from('login_attempts')
    .select('failed_count, first_failed_at, locked_until')
    .eq('identifier', identifier)
    .maybeSingle();

  if (data?.locked_until && new Date(data.locked_until).getTime() > now.getTime()) {
    const minsLeft = Math.max(1, Math.ceil((new Date(data.locked_until).getTime() - now.getTime()) / 60000));
    return { allowed: false, minsLeft };
  }

  let count = 1;
  let firstAt = now.toISOString();
  if (data?.first_failed_at) {
    const elapsedMs = now.getTime() - new Date(data.first_failed_at).getTime();
    if (elapsedMs <= windowMinutes * 60 * 1000) {
      count = (data.failed_count || 0) + 1;
      firstAt = data.first_failed_at;
    }
  }

  if (count > maxRequests) {
    const lockedUntil = new Date(new Date(firstAt).getTime() + windowMinutes * 60 * 1000).toISOString();
    await admin.from('login_attempts').upsert({
      identifier,
      failed_count: count,
      first_failed_at: firstAt,
      locked_until: lockedUntil,
      updated_at: now.toISOString(),
    });
    const minsLeft = Math.max(1, Math.ceil((new Date(lockedUntil).getTime() - now.getTime()) / 60000));
    return { allowed: false, minsLeft };
  }

  await admin.from('login_attempts').upsert({
    identifier,
    failed_count: count,
    first_failed_at: firstAt,
    locked_until: null,
    updated_at: now.toISOString(),
  });
  return { allowed: true, minsLeft: 0 };
}

const NEUTRAL_OTP_RESET_MSG =
  'إذا كان هذا البريد مسجّلاً على حساب نشط، فسيصلك رمز تحقق صالح لمدة 15 دقيقة.';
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

    // Student Login (seat OR phone + PIN)
    // SECURITY EDGE CASE: If phone matches > 1 active student (siblings sharing parent's phone),
    // explicitly reject and instruct user to log in by seat number (NEVER auto-login first match).
    if (action === 'student_login') {
      const rawInput = nd(body.seat ?? body.identifier).trim();
      const pin = nd(body.pin).replace(/\D/g, '');
      if (!rawInput || !/^\d{4,8}$/.test(pin)) {
        return json({ ok: false, msg: 'اكتب رقم الجلوس (أو الهاتف المسجّل) والرقم السري بالأرقام (4 إلى 8 أرقام)' });
      }

      type StudentLoginRow = {
        seat: number;
        auth_user_id: string | null;
        name: string;
        class_id: string;
        is_active: boolean;
        is_coordinator: boolean;
        login_count: number;
      };

      let student: StudentLoginRow | null = null;
      let lockKey = '';

      if (isValidPhone(rawInput)) {
        const normPhone = normalizePhone(rawInput);
        lockKey = `student_phone:${normPhone}`;
        const lockedMsg = await checkLockout(admin, lockKey);
        if (lockedMsg) return json({ ok: false, msg: lockedMsg });

        const { data: matches } = await admin
          .from('students')
          .select('seat, auth_user_id, name, class_id, is_active, is_coordinator, login_count')
          .eq('phone', normPhone)
          .limit(5);

        const rows = (matches || []) as StudentLoginRow[];
        const activeRows = rows.filter((r) => r.is_active);

        if (activeRows.length > 1 || (activeRows.length === 0 && rows.length > 1)) {
          return json({
            ok: false,
            code: 'ambiguous_phone',
            msg: 'هذا الرقم مسجّل لأكثر من طالب، يُرجى الدخول برقم الجلوس',
          });
        }

        if (activeRows.length === 1) {
          student = activeRows[0];
          lockKey = `student:${student.seat}`;
          const seatLocked = await checkLockout(admin, lockKey);
          if (seatLocked) return json({ ok: false, msg: seatLocked });
        } else if (rows.length === 1 && !rows[0].is_active) {
          return json(
            {
              ok: false,
              auth: true,
              code: 'account_disabled',
              msg: 'هذا الحساب موقوف حالياً، تواصل مع إدارة الأكاديمية',
            },
            403
          );
        }
      } else {
        const seatStr = rawInput.replace(/\D/g, '');
        if (!/^\d{1,8}$/.test(seatStr)) {
          return json({ ok: false, msg: 'اكتب رقم جلوس صحيح بالأرقام أو رقم الهاتف المسجّل' });
        }
        const seat = Number(seatStr);
        lockKey = `student:${seat}`;
        const lockedMsg = await checkLockout(admin, lockKey);
        if (lockedMsg) return json({ ok: false, msg: lockedMsg });

        const { data } = await admin
          .from('students')
          .select('seat, auth_user_id, name, class_id, is_active, is_coordinator, login_count')
          .eq('seat', seat)
          .maybeSingle();
        student = (data as StudentLoginRow | null) || null;
      }

      if (!student) {
        const lockAfter = await recordFailure(admin, lockKey);
        return json({ ok: false, msg: lockAfter || 'رقم الجلوس أو الرقم السري غير صحيح' });
      }

      if (!student.is_active) {
        return json(
          {
            ok: false,
            auth: true,
            code: 'account_disabled',
            msg: 'هذا الحساب موقوف حالياً، تواصل مع إدارة الأكاديمية',
          },
          403
        );
      }

      const seat = student.seat;
      const { data: cred } = await admin
        .from('auth_credentials')
        .select('pin_hash, pin_salt')
        .eq('account_type', 'student')
        .eq('account_key', String(seat))
        .maybeSingle();

      if (!cred) {
        const lockAfter = await recordFailure(admin, lockKey);
        return json({ ok: false, msg: lockAfter || 'رقم الجلوس أو الرقم السري غير صحيح' });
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
          .limit(3);
        if (Array.isArray(data) && data.length > 1) {
          return json({
            ok: false,
            code: 'ambiguous_phone',
            msg: 'هذا الرقم مسجّل لأكثر من حساب كادر، يُرجى الدخول بكود المعلم/المشرف',
          });
        }
        staff = Array.isArray(data) ? data[0] || null : null;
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
        return json(
          {
            ok: false,
            auth: true,
            code: 'account_disabled',
            msg: 'تم إيقاف هذا الحساب من قبل إدارة الأكاديمية',
          },
          403
        );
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

    // Public Self-Registration Request (STRICTLY Student or Teacher ONLY — Supervisor roles rejected)
    if (action === 'submit_registration') {
      const rawReqType = String(body.request_type ?? 'student').trim().toLowerCase();
      if (rawReqType !== 'student' && rawReqType !== 'teacher') {
        return json(
          {
            ok: false,
            msg: 'لا يمكن التسجيل الذاتي للأدوار الإشرافية؛ تعيين المشرفين يتم من إدارة الأكاديمية فقط',
          },
          403
        );
      }
      const reqType: 'student' | 'teacher' = rawReqType;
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

      // Check existing pending request (use limit(1), never .single())
      const { data: existingRows } = await admin
        .from('registration_requests')
        .select('id')
        .eq('phone', phone)
        .eq('status', 'pending')
        .limit(1);

      if (existingRows && existingRows.length > 0) {
        return json({ ok: false, msg: 'يوجد طلب تسجيل سابق قيد المراجعة بنفس رقم الهاتف' });
      }

      if (reqType === 'student') {
        const { data: existingStudents } = await admin
          .from('students')
          .select('seat')
          .eq('phone', phone)
          .limit(1);
        if (existingStudents && existingStudents.length > 0) {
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

    // -------------------------------------------------------------------------
    // Public: Check Registration Status (Rate-limited, ZERO PII, multi-row safe — NO .single())
    // -------------------------------------------------------------------------
    if (action === 'check_registration_status') {
      if (!isValidPhone(body.phone)) {
        return json({ ok: false, msg: 'يرجى إدخال رقم هاتف صحيح' });
      }
      const phone = normalizePhone(body.phone);
      const rl = await checkAndBumpRateLimit(admin, `reg_status:${phone}`, 5, 15);
      if (!rl.allowed) {
        return json(
          { ok: false, msg: `تم تجاوز الحد المسموح للاستعلام، حاول مجدداً بعد ${rl.minsLeft} دقيقة` },
          429
        );
      }

      const { data: reqRows } = await admin
        .from('registration_requests')
        .select('request_type, class_id, status, assigned_seat, created_at')
        .eq('phone', phone)
        .order('created_at', { ascending: false })
        .limit(10);

      // Strictly omit all PII (name, phone, email, notes, subject_note)
      const sanitized = (reqRows || []).map((r) => ({
        request_type: r.request_type,
        class_id: r.class_id || null,
        status: r.status,
        assigned_seat: r.status === 'approved' ? r.assigned_seat ?? null : null,
        created_at: r.created_at,
      }));

      return json({ ok: true, requests: sanitized });
    }

    // -------------------------------------------------------------------------
    // Authenticated: Self-Service Change Own PIN (ALL roles: student + staff)
    // -------------------------------------------------------------------------
    if (action === 'change_own_pin') {
      const authHeader = req.headers.get('Authorization') || '';
      const jwt = authHeader.replace(/^Bearer\s+/i, '').trim();
      if (!jwt) {
        return json({ ok: false, auth: true, msg: 'جلسة الدخول غير صالحة، أعد تسجيل الدخول' }, 401);
      }

      const { data: userData, error: userErr } = await admin.auth.getUser(jwt);
      if (userErr || !userData?.user) {
        return json({ ok: false, auth: true, msg: 'انتهت جلسة الدخول، أعد تسجيل الدخول' }, 401);
      }

      const meta = (userData.user.app_metadata || {}) as Record<string, string>;
      const role = meta.role || '';
      const isStudent = role === 'student';
      const accountType: 'student' | 'staff' = isStudent ? 'student' : 'staff';
      const accountKey = isStudent ? String(meta.seat || '').trim() : String(meta.teacher_id || '').trim();
      const actorName = String(meta.name || accountKey);

      if (!role || !accountKey) {
        return json({ ok: false, auth: true, msg: 'تعذّر التحقق من هوية الحساب' }, 401);
      }

      // Live active enforcement
      if (isStudent) {
        const { data: st } = await admin
          .from('students')
          .select('seat, is_active')
          .eq('seat', Number(accountKey))
          .maybeSingle();
        if (!st || !st.is_active) {
          return json(
            { ok: false, auth: true, code: 'account_disabled', msg: 'حسابك موقوف حالياً، تواصل مع الإدارة' },
            403
          );
        }
      } else {
        const { data: stf } = await admin
          .from('staff_users')
          .select('teacher_id, is_active')
          .eq('teacher_id', accountKey)
          .maybeSingle();
        if (!stf || !stf.is_active) {
          return json(
            { ok: false, auth: true, code: 'account_disabled', msg: 'حسابك موقوف حالياً، تواصل مع الإدارة' },
            403
          );
        }
      }

      const lockKey = `change_pin:${accountType}:${accountKey}`;
      const lockedMsg = await checkLockout(admin, lockKey);
      if (lockedMsg) return json({ ok: false, msg: lockedMsg });

      const currentPin = isStudent ? nd(body.current_pin).replace(/\D/g, '') : nd(body.current_pin).trim();
      const newPin = isStudent ? nd(body.new_pin).replace(/\D/g, '') : nd(body.new_pin).trim();

      if (isStudent && !/^\d{4,8}$/.test(newPin)) {
        return json({ ok: false, msg: 'الرقم السري الجديد للطالب يجب أن يتكوّن من 4 إلى 8 أرقام فقط' });
      }
      if (!isStudent && (newPin.length < 4 || newPin.length > 32)) {
        return json({ ok: false, msg: 'كلمة المرور الجديدة يجب أن تكون بين 4 و 32 حرفاً أو رقماً' });
      }
      if (newPin === currentPin) {
        return json({ ok: false, msg: 'الرقم السري الجديد يجب أن يختلف عن الرقم السري الحالي' });
      }

      const { data: cred } = await admin
        .from('auth_credentials')
        .select('pin_hash, pin_salt')
        .eq('account_type', accountType)
        .eq('account_key', accountKey)
        .maybeSingle();

      if (!cred) {
        return json({ ok: false, msg: 'تعذّر العثور على بيانات الاعتماد للحساب' }, 404);
      }

      const computed = await hashPin(currentPin, cred.pin_salt);
      let matched = timingSafeEqual(computed, cred.pin_hash);
      if (!matched && !isStudent && currentPin.toLowerCase() !== currentPin) {
        const computedLower = await hashPin(currentPin.toLowerCase(), cred.pin_salt);
        matched = timingSafeEqual(computedLower, cred.pin_hash);
      }
      if (!matched) {
        const lockAfter = await recordFailure(admin, lockKey);
        return json({ ok: false, msg: lockAfter || 'الرقم السري الحالي غير صحيح' });
      }

      await clearFailures(admin, lockKey);
      const nextSalt = randomSalt();
      const nextHash = await hashPin(newPin, nextSalt);
      const { error: updErr } = await admin.from('auth_credentials').upsert({
        account_type: accountType,
        account_key: accountKey,
        pin_hash: nextHash,
        pin_salt: nextSalt,
        updated_at: new Date().toISOString(),
      });
      if (updErr) throw updErr;

      await admin.from('audit_logs').insert({
        actor_id: accountKey,
        actor_name: actorName,
        actor_role: role,
        action: 'change_own_pin',
        entity_type: accountType === 'student' ? 'student' : 'staff_user',
        entity_id: accountKey,
        details: { self_service: true },
      });

      return json({ ok: true, msg: 'تم تغيير الرقم السري بنجاح' });
    }

    // -------------------------------------------------------------------------
    // Public: Request Email OTP for PIN Reset (15-min OTP, Rate-limited, ALWAYS neutral response)
    // -------------------------------------------------------------------------
    if (action === 'request_email_pin_reset') {
      const email = normalizeEmail(body.email);
      const requestedKey = nd(body.account_key).trim();
      if (!isValidEmail(email)) {
        return json({ ok: false, msg: 'يرجى إدخال بريد إلكتروني صحيح' });
      }

      // Rate limit: 1 OTP request per 15 minutes per email. Always return neutral response!
      const rl = await checkAndBumpRateLimit(admin, `otp_req:${email}`, 1, 15);
      if (!rl.allowed) {
        return json({ ok: true, msg: NEUTRAL_OTP_RESET_MSG });
      }

      type MatchCandidate = {
        account_type: 'student' | 'staff';
        account_key: string;
        name: string;
        label: string;
      };
      const candidates: MatchCandidate[] = [];

      const [stRes, stfRes] = await Promise.all([
        admin
          .from('students')
          .select('seat, name, is_active')
          .ilike('email', email)
          .eq('is_active', true)
          .limit(5),
        admin
          .from('staff_users')
          .select('teacher_id, name, is_active')
          .ilike('email', email)
          .eq('is_active', true)
          .limit(5),
      ]);

      for (const s of stRes.data || []) {
        candidates.push({
          account_type: 'student',
          account_key: String(s.seat),
          name: s.name,
          label: `طالب — جلوس #${s.seat}`,
        });
      }
      for (const stf of stfRes.data || []) {
        candidates.push({
          account_type: 'staff',
          account_key: stf.teacher_id,
          name: stf.name,
          label: `كادر — ${stf.teacher_id}`,
        });
      }

      let target: MatchCandidate | null = null;
      if (candidates.length === 1) {
        target = candidates[0];
      } else if (candidates.length > 1 && requestedKey) {
        target =
          candidates.find(
            (c) => c.account_key.toLowerCase() === requestedKey.toLowerCase()
          ) || null;
      }

      // Only issue & send OTP when uniquely matched to an active account; NEVER change existing PIN here!
      if (target) {
        const otp = generateOtp6();
        const salt = randomSalt();
        const otpHash = await hashPin(otp, salt);
        const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

        await admin.from('pin_reset_otps').insert({
          account_type: target.account_type,
          account_key: target.account_key,
          email,
          otp_hash: otpHash,
          otp_salt: salt,
          attempts: 0,
          max_attempts: 5,
          expires_at: expiresAt,
        });

        await sendOtpEmail({
          to: email,
          name: target.name,
          otp,
          accountLabel: target.label,
          expiresMinutes: 15,
        });
      }

      // Neutral response ALWAYS — never reveals whether email exists or matched
      return json({ ok: true, msg: NEUTRAL_OTP_RESET_MSG });
    }

    // -------------------------------------------------------------------------
    // Public: Confirm Email OTP & Set New PIN (Single-use, max 5 attempts, 15-min expiry)
    // -------------------------------------------------------------------------
    if (action === 'confirm_email_pin_reset') {
      const email = normalizeEmail(body.email);
      const otp = nd(body.otp).replace(/\D/g, '');
      const rawNewPin = nd(body.new_pin).trim();
      const requestedKey = nd(body.account_key).trim();

      if (!isValidEmail(email) || !/^\d{6}$/.test(otp)) {
        return json({ ok: false, msg: 'أدخل البريد الإلكتروني ورمز التحقق المكوّن من 6 أرقام' });
      }

      const lockKey = `otp_confirm:${email}`;
      const lockedMsg = await checkLockout(admin, lockKey);
      if (lockedMsg) return json({ ok: false, msg: lockedMsg });

      let q = admin
        .from('pin_reset_otps')
        .select('id, account_type, account_key, otp_hash, otp_salt, attempts, max_attempts, expires_at')
        .eq('email', email)
        .is('used_at', null)
        .gt('expires_at', new Date().toISOString())
        .order('created_at', { ascending: false })
        .limit(1);

      if (requestedKey) {
        q = q.ilike('account_key', requestedKey);
      }

      const { data: otpRows } = await q;
      const otpRow = Array.isArray(otpRows) ? otpRows[0] : null;
      if (!otpRow || (otpRow.attempts || 0) >= (otpRow.max_attempts || 5)) {
        const lockAfter = await recordFailure(admin, lockKey);
        return json({ ok: false, msg: lockAfter || 'رمز التحقق غير صحيح أو منتهي الصلاحية' });
      }

      const computedOtp = await hashPin(otp, otpRow.otp_salt);
      if (!timingSafeEqual(computedOtp, otpRow.otp_hash)) {
        await admin
          .from('pin_reset_otps')
          .update({ attempts: (otpRow.attempts || 0) + 1 })
          .eq('id', otpRow.id);
        const lockAfter = await recordFailure(admin, lockKey);
        return json({ ok: false, msg: lockAfter || 'رمز التحقق غير صحيح أو منتهي الصلاحية' });
      }

      const isStudent = otpRow.account_type === 'student';
      const cleanNewPin = isStudent ? rawNewPin.replace(/\D/g, '') : rawNewPin;
      if (isStudent && !/^\d{4,8}$/.test(cleanNewPin)) {
        return json({ ok: false, msg: 'الرقم السري الجديد للطالب يجب أن يتكوّن من 4 إلى 8 أرقام فقط' });
      }
      if (!isStudent && (cleanNewPin.length < 4 || cleanNewPin.length > 32)) {
        return json({ ok: false, msg: 'كلمة المرور الجديدة يجب أن تكون بين 4 و 32 حرفاً أو رقماً' });
      }

      // Verify account is still active before updating credentials
      if (isStudent) {
        const { data: st } = await admin
          .from('students')
          .select('seat, is_active')
          .eq('seat', Number(otpRow.account_key))
          .maybeSingle();
        if (!st || !st.is_active) {
          return json({ ok: false, msg: 'هذا الحساب موقوف حالياً، تواصل مع إدارة الأكاديمية' }, 403);
        }
      } else {
        const { data: stf } = await admin
          .from('staff_users')
          .select('teacher_id, is_active')
          .eq('teacher_id', otpRow.account_key)
          .maybeSingle();
        if (!stf || !stf.is_active) {
          return json({ ok: false, msg: 'هذا الحساب موقوف حالياً، تواصل مع إدارة الأكاديمية' }, 403);
        }
      }

      const nextSalt = randomSalt();
      const nextHash = await hashPin(cleanNewPin, nextSalt);
      const { error: credErr } = await admin.from('auth_credentials').upsert({
        account_type: otpRow.account_type,
        account_key: otpRow.account_key,
        pin_hash: nextHash,
        pin_salt: nextSalt,
        updated_at: new Date().toISOString(),
      });
      if (credErr) throw credErr;

      await admin
        .from('pin_reset_otps')
        .update({ used_at: new Date().toISOString() })
        .eq('id', otpRow.id);

      await clearFailures(admin, lockKey);
      await clearFailures(
        admin,
        isStudent ? `student:${otpRow.account_key}` : `staff:${otpRow.account_key.toUpperCase()}`
      );

      await admin.from('audit_logs').insert({
        actor_id: otpRow.account_key,
        actor_name: email,
        actor_role: isStudent ? 'student' : 'staff',
        action: 'confirm_email_pin_reset',
        entity_type: isStudent ? 'student' : 'staff_user',
        entity_id: otpRow.account_key,
        details: { method: 'email_otp' },
      });

      return json({ ok: true, msg: 'تم تحديث الرقم السري بنجاح، يمكنك تسجيل الدخول الآن' });
    }

    return json({ ok: false, msg: 'طلب غير معروف' }, 400);
  } catch (err) {
    console.error('auth-login error:', err);
    return json({ ok: false, msg: 'حدث خطأ في الخادم، حاول مرة أخرى' }, 500);
  }
});
