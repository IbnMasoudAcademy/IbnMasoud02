import { createClient } from 'jsr:@supabase/supabase-js@2';
import {
  isEmailRelayConfigured,
  isValidEmail,
  normalizeEmail,
  resolveSafePwaUrl,
  sendCredentialsEmail,
  sendEmail,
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

function toHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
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

function cairoTodayIso(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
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

const phoneOk = isValidPhone;

function validateHttpsUrl(raw: unknown): string {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  if (!/^https:\/\/[^\s]+$/i.test(s)) {
    throw new Error('يجب أن يبدأ الرابط بـ https:// بشكل صحيح');
  }
  return s;
}

type StaffContext = {
  teacher_id: string;
  name: string;
  role: 'owner' | 'general_supervisor' | 'class_supervisor' | 'teacher' | 'assistant';
  assignments: { class_id: string; subject_id: string; role: string }[];
};

function isAdmin(ctx: StaffContext): boolean {
  return ctx.role === 'owner' || ctx.role === 'general_supervisor';
}

function canAccessClass(ctx: StaffContext, classId: string): boolean {
  if (isAdmin(ctx)) return true;
  return ctx.assignments.some((a) => a.class_id === '*' || a.class_id === classId);
}

async function canAccessSubject(
  admin: ReturnType<typeof createClient>,
  ctx: StaffContext,
  subjectId: string
): Promise<boolean> {
  if (isAdmin(ctx)) return true;
  if (ctx.assignments.some((a) => a.subject_id === subjectId)) return true;
  const { data: sub } = await admin.from('subjects').select('class_id').eq('subject_id', subjectId).maybeSingle();
  if (!sub) return false;
  return ctx.assignments.some((a) => a.subject_id === '*' && (a.class_id === '*' || a.class_id === sub.class_id));
}

async function writeAudit(
  admin: ReturnType<typeof createClient>,
  ctx: StaffContext,
  action: string,
  entityType: string,
  entityId: string,
  details: Record<string, unknown> = {}
) {
  await admin.from('audit_logs').insert({
    actor_id: ctx.teacher_id,
    actor_name: ctx.name,
    actor_role: ctx.role,
    action,
    entity_type: entityType,
    entity_id: entityId,
    details,
  });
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

async function getPwaUrl(admin: ReturnType<typeof createClient>): Promise<string> {
  const { data } = await admin.from('app_settings').select('value').eq('key', 'app_url').maybeSingle();
  return resolveSafePwaUrl(data?.value);
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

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
    const teacherId = meta.teacher_id;
    if (!teacherId) {
      return json({ ok: false, msg: 'هذه العملية متاحة للمعلمين والمشرفين فقط' }, 403);
    }

    // Live active check (instant deactivation enforcement)
    const { data: staffRow } = await admin
      .from('staff_users')
      .select('teacher_id, name, role, is_active')
      .eq('teacher_id', teacherId)
      .maybeSingle();

    if (!staffRow || !staffRow.is_active) {
      return json(
        {
          ok: false,
          auth: true,
          code: 'account_disabled',
          msg: 'حسابك موقوف حالياً، تواصل مع الإدارة',
        },
        403
      );
    }

    const { data: assigns } = await admin
      .from('staff_assignments')
      .select('class_id, subject_id, role')
      .eq('teacher_id', teacherId);

    const ctx: StaffContext = {
      teacher_id: staffRow.teacher_id,
      name: staffRow.name,
      role: staffRow.role,
      assignments: assigns || [],
    };

    const body = await req.json().catch(() => ({}));
    const action = String(body.action || '');

    // -------------------------------------------------------------------------
    // 1) ADD SINGLE STUDENT
    // -------------------------------------------------------------------------
    if (action === 'add_student') {
      const name = String(body.name || '').trim().replace(/\s+/g, ' ');
      const phone = normalizePhone(body.phone);
      const email = normalizeEmail(body.email);
      const classId = String(body.class_id || '').trim();
      if (!canAccessClass(ctx, classId)) return json({ ok: false, msg: 'لا تملك صلاحية على هذه الفرقة' }, 403);
      if (name.split(' ').length < 2) return json({ ok: false, msg: 'اكتب الاسم ثنائياً على الأقل' });
      if (!isValidPhone(body.phone)) return json({ ok: false, msg: 'رقم الهاتف غير صحيح (أدخل رقماً مصرياً أو دولياً يبدأ بـ + أو 00)' });
      if (email && !isValidEmail(email)) return json({ ok: false, msg: 'يرجى إدخال بريد إلكتروني صحيح أو تركه فارغاً' });

      const { data: dupPhone } = await admin.from('students').select('seat, name').eq('phone', phone).maybeSingle();
      if (dupPhone) {
        return json({ ok: false, dup: true, msg: `يوجد طالب بنفس الرقم: ${dupPhone.seat} — ${dupPhone.name}` });
      }
      const { data: dupName } = await admin
        .from('students')
        .select('seat, name')
        .eq('class_id', classId)
        .eq('name', name)
        .maybeSingle();
      if (dupName) {
        return json({ ok: false, dup: true, msg: `يوجد طالب بنفس الاسم: ${dupName.seat} — ${dupName.name}` });
      }

      const seat = await nextSeat(admin);
      const plainPin = generatePin(4);
      const salt = randomSalt();
      const pinHash = await hashPin(plainPin, salt);

      const { data: student, error } = await admin
        .from('students')
        .insert({ seat, name, phone, email, class_id: classId, is_active: true, added_by: ctx.name })
        .select('*')
        .single();
      if (error) throw error;

      await admin.from('auth_credentials').upsert({
        account_type: 'student',
        account_key: String(seat),
        pin_hash: pinHash,
        pin_salt: salt,
      });

      const pwaUrl = await getPwaUrl(admin);
      const emailRes = await sendCredentialsEmail({
        to: email,
        name,
        accountType: 'student',
        code: String(seat),
        pin: plainPin,
        isReset: false,
        pwaUrl,
      });

      await writeAudit(admin, ctx, 'add_student', 'student', String(seat), {
        name,
        class_id: classId,
        email_sent: emailRes.sent,
      });
      return json({
        ok: true,
        student,
        plain_pin: plainPin,
        email_sent: emailRes.sent,
        email_address: email || null,
        email_reason: emailRes.reason || null,
      });
    }

    // -------------------------------------------------------------------------
    // 2) ADD STUDENTS BULK (up to 200)
    // -------------------------------------------------------------------------
    if (action === 'add_students_bulk') {
      const classId = String(body.class_id || '').trim();
      const rows = Array.isArray(body.rows) ? body.rows.slice(0, 200) : [];
      if (!canAccessClass(ctx, classId)) return json({ ok: false, msg: 'لا تملك صلاحية على هذه الفرقة' }, 403);

      const { data: existingAll } = await admin.from('students').select('seat, name, phone');
      const existingPhones = new Set((existingAll || []).map((r) => r.phone).filter(Boolean));
      const existingNames = new Set((existingAll || []).map((r) => r.name));

      let seatCursor = await nextSeat(admin);
      const added: { seat: number; name: string; phone: string; plain_pin: string }[] = [];
      const skipped: { name: string; phone: string; reason: string }[] = [];

      for (const r of rows) {
        const name = String(r?.name || '').trim().replace(/\s+/g, ' ');
        const phone = normalizePhone(r?.phone);
        if (name.split(' ').length < 2) {
          skipped.push({ name, phone, reason: 'الاسم ناقص' });
          continue;
        }
        if (!isValidPhone(r?.phone)) {
          skipped.push({ name, phone, reason: 'رقم هاتف غير صحيح' });
          continue;
        }
        if (existingPhones.has(phone)) {
          skipped.push({ name, phone, reason: 'رقم الهاتف مسجل مسبقاً' });
          continue;
        }
        if (existingNames.has(name)) {
          skipped.push({ name, phone, reason: 'الاسم مسجل مسبقاً' });
          continue;
        }
        const seat = seatCursor++;
        const plainPin = generatePin(4);
        const salt = randomSalt();
        const pinHash = await hashPin(plainPin, salt);

        const { error: stErr } = await admin.from('students').insert({
          seat,
          name,
          phone,
          class_id: classId,
          is_active: true,
          added_by: ctx.name,
        });
        if (stErr) {
          skipped.push({ name, phone, reason: stErr.message });
          continue;
        }
        await admin.from('auth_credentials').upsert({
          account_type: 'student',
          account_key: String(seat),
          pin_hash: pinHash,
          pin_salt: salt,
        });
        existingPhones.add(phone);
        existingNames.add(name);
        added.push({ seat, name, phone, plain_pin: plainPin });
      }

      await writeAudit(admin, ctx, 'add_students_bulk', 'class', classId, {
        added_count: added.length,
        skipped_count: skipped.length,
      });
      return json({ ok: true, added, skipped });
    }

    // -------------------------------------------------------------------------
    // 3) UPDATE STUDENT (edit info, toggle active, regenerate PIN)
    // -------------------------------------------------------------------------
    if (action === 'update_student') {
      const seat = Number(body.seat);
      const { data: st } = await admin.from('students').select('*').eq('seat', seat).maybeSingle();
      if (!st) return json({ ok: false, msg: 'الطالب غير موجود' }, 404);
      if (!canAccessClass(ctx, st.class_id)) return json({ ok: false, msg: 'لا تملك صلاحية على هذا الطالب' }, 403);

      const patch: Record<string, unknown> = {};
      if (body.name !== undefined) patch.name = String(body.name).trim().replace(/\s+/g, ' ');
      if (body.phone !== undefined) {
        const rawPh = String(body.phone || '').trim();
        const ph = normalizePhone(rawPh);
        if (rawPh && !isValidPhone(rawPh)) return json({ ok: false, msg: 'رقم الهاتف غير صحيح' });
        patch.phone = ph;
      }
      if (body.email !== undefined) {
        const em = normalizeEmail(body.email);
        if (em && !isValidEmail(em)) return json({ ok: false, msg: 'يرجى إدخال بريد إلكتروني صحيح أو تركه فارغاً' });
        patch.email = em;
      }
      if (body.class_id !== undefined && isAdmin(ctx)) patch.class_id = String(body.class_id);
      if (body.is_active !== undefined) patch.is_active = Boolean(body.is_active);
      if (body.is_coordinator !== undefined) {
        if (!['owner', 'general_supervisor', 'class_supervisor'].includes(ctx.role)) {
          return json({ ok: false, msg: 'تعيين منسّق الدفعة متاح للمدير والمشرفين فقط' }, 403);
        }
        patch.is_coordinator = Boolean(body.is_coordinator);
      }

      if (Object.keys(patch).length > 0) {
        const { error } = await admin.from('students').update(patch).eq('seat', seat);
        if (error) throw error;
      }

      let plainPin: string | undefined;
      let emailSent = false;
      let emailReason: string | null = null;
      const targetEmail = typeof patch.email === 'string' ? patch.email : normalizeEmail(st.email);
      if (body.regen_pin) {
        plainPin = generatePin(4);
        const salt = randomSalt();
        const pinHash = await hashPin(plainPin, salt);
        await admin.from('auth_credentials').upsert({
          account_type: 'student',
          account_key: String(seat),
          pin_hash: pinHash,
          pin_salt: salt,
          updated_at: new Date().toISOString(),
        });
        const pwaUrl = await getPwaUrl(admin);
        const emailRes = await sendCredentialsEmail({
          to: targetEmail,
          name: String(patch.name || st.name),
          accountType: 'student',
          code: String(seat),
          pin: plainPin,
          isReset: true,
          pwaUrl,
        });
        emailSent = emailRes.sent;
        emailReason = emailRes.reason || null;
      }

      await writeAudit(admin, ctx, 'update_student', 'student', String(seat), {
        ...patch,
        regen_pin: Boolean(body.regen_pin),
      });
      return json({
        ok: true,
        plain_pin: plainPin,
        email_sent: emailSent,
        email_address: targetEmail || null,
        email_reason: emailReason,
      });
    }

    // -------------------------------------------------------------------------
    // 3B) RESET STUDENT PIN (Dedicated Supervisor / Admin action + lockout clear + Audit Log)
    // -------------------------------------------------------------------------
    if (action === 'reset_student_pin') {
      if (!['owner', 'general_supervisor', 'class_supervisor'].includes(ctx.role)) {
        return json({ ok: false, msg: 'إعادة تعيين الرقم السري للطالب متاحة للمدير والمشرفين فقط' }, 403);
      }
      const seat = Number(body.seat);
      const { data: st } = await admin
        .from('students')
        .select('seat, name, phone, email, class_id')
        .eq('seat', seat)
        .maybeSingle();
      if (!st) return json({ ok: false, msg: 'الطالب غير موجود' }, 404);
      if (!canAccessClass(ctx, st.class_id)) return json({ ok: false, msg: 'لا تملك صلاحية على هذا الطالب' }, 403);

      const plainPin = generatePin(4);
      const salt = randomSalt();
      const pinHash = await hashPin(plainPin, salt);
      const { error: credErr } = await admin.from('auth_credentials').upsert({
        account_type: 'student',
        account_key: String(seat),
        pin_hash: pinHash,
        pin_salt: salt,
        updated_at: new Date().toISOString(),
      });
      if (credErr) throw credErr;

      // Also clear any brute-force lockout so the student can log in immediately
      await admin.from('login_attempts').delete().eq('identifier', `student:${seat}`);

      const studentEmail = normalizeEmail(st.email);
      const pwaUrl = await getPwaUrl(admin);
      const emailRes = await sendCredentialsEmail({
        to: studentEmail,
        name: st.name,
        accountType: 'student',
        code: String(st.seat),
        pin: plainPin,
        isReset: true,
        pwaUrl,
      });

      await writeAudit(admin, ctx, 'reset_student_pin', 'student', String(seat), {
        name: st.name,
        class_id: st.class_id,
        email_sent: emailRes.sent,
      });
      return json({
        ok: true,
        seat: st.seat,
        name: st.name,
        phone: st.phone,
        email: studentEmail,
        plain_pin: plainPin,
        email_sent: emailRes.sent,
        email_address: studentEmail || null,
        email_reason: emailRes.reason || null,
      });
    }

    // -------------------------------------------------------------------------
    // 3C) RESET STAFF PIN (Dedicated Owner / General Supervisor action + lockout clear + Audit Log)
    // -------------------------------------------------------------------------
    if (action === 'reset_staff_pin') {
      if (!isAdmin(ctx)) {
        return json({ ok: false, msg: 'إعادة تعيين الرقم السري للكادر متاحة لمدير النظام والمشرف العام فقط' }, 403);
      }
      const tid = String(body.teacher_id || '').trim().toUpperCase();
      if (!tid) return json({ ok: false, msg: 'كود المعلم أو المشرف مطلوب' }, 400);
      const { data: target } = await admin
        .from('staff_users')
        .select('teacher_id, name, phone, email, role')
        .ilike('teacher_id', tid)
        .maybeSingle();
      if (!target) return json({ ok: false, msg: 'حساب الكادر غير موجود' }, 404);
      if (target.role === 'owner' && ctx.role !== 'owner') {
        return json({ ok: false, msg: 'لا يمكن إعادة تعيين كلمة مرور مدير النظام إلا من المدير نفسه' }, 403);
      }
      if (target.role === 'general_supervisor' && ctx.role !== 'owner') {
        return json(
          { ok: false, msg: 'إعادة تعيين الرقم السري للمشرف العام متاح لمدير النظام (المالك) فقط' },
          403
        );
      }

      const plainPin = generatePin(6);
      const salt = randomSalt();
      const pinHash = await hashPin(plainPin, salt);
      const { error: credErr } = await admin.from('auth_credentials').upsert({
        account_type: 'staff',
        account_key: target.teacher_id,
        pin_hash: pinHash,
        pin_salt: salt,
        updated_at: new Date().toISOString(),
      });
      if (credErr) throw credErr;

      await admin.from('login_attempts').delete().eq('identifier', `staff:${target.teacher_id.toUpperCase()}`);

      const staffEmail = normalizeEmail(target.email);
      const pwaUrl = await getPwaUrl(admin);
      const emailRes = await sendCredentialsEmail({
        to: staffEmail,
        name: target.name,
        accountType: 'staff',
        code: target.teacher_id,
        pin: plainPin,
        isReset: true,
        pwaUrl,
      });

      await writeAudit(admin, ctx, 'reset_staff_pin', 'staff_user', target.teacher_id, {
        name: target.name,
        role: target.role,
        email_sent: emailRes.sent,
      });
      return json({
        ok: true,
        teacher_id: target.teacher_id,
        name: target.name,
        phone: target.phone,
        email: staffEmail,
        plain_pin: plainPin,
        email_sent: emailRes.sent,
        email_address: staffEmail || null,
        email_reason: emailRes.reason || null,
      });
    }

    // -------------------------------------------------------------------------
    // 4) REVIEW SELF-REGISTRATION REQUEST
    // -------------------------------------------------------------------------
    if (action === 'review_registration') {
      const reqId = String(body.request_id || '');
      const approve = Boolean(body.approve);
      const { data: reqRow } = await admin.from('registration_requests').select('*').eq('id', reqId).maybeSingle();
      if (!reqRow) return json({ ok: false, msg: 'الطلب غير موجود' }, 404);
      if (reqRow.status !== 'pending') return json({ ok: false, msg: 'تم البت في هذا الطلب مسبقاً' });

      if (reqRow.request_type === 'teacher' && !isAdmin(ctx)) {
        return json({ ok: false, msg: 'اعتماد المعلمين متاح للإدارة والمشرف العام فقط' }, 403);
      }
      if (reqRow.request_type === 'student' && reqRow.class_id && !canAccessClass(ctx, reqRow.class_id)) {
        return json({ ok: false, msg: 'لا تملك صلاحية على هذه الفرقة' }, 403);
      }

      if (!approve) {
        await admin
          .from('registration_requests')
          .update({ status: 'rejected', reviewed_by: ctx.teacher_id, reviewed_at: new Date().toISOString() })
          .eq('id', reqId);
        await writeAudit(admin, ctx, 'reject_registration', 'registration_request', reqId, { name: reqRow.name });
        return json({ ok: true, status: 'rejected' });
      }

      const reqEmail = normalizeEmail(reqRow.email);
      const pwaUrl = await getPwaUrl(admin);

      if (reqRow.request_type === 'student') {
        const targetClass = String(body.class_id || reqRow.class_id || 'prep');
        const seat = await nextSeat(admin);
        const plainPin = generatePin(4);
        const salt = randomSalt();
        const pinHash = await hashPin(plainPin, salt);

        const { error: stErr } = await admin.from('students').insert({
          seat,
          name: reqRow.name,
          phone: reqRow.phone,
          email: reqEmail,
          class_id: targetClass,
          is_active: true,
          added_by: `تسجيل ذاتي (${ctx.name})`,
        });
        if (stErr) throw stErr;

        await admin.from('auth_credentials').upsert({
          account_type: 'student',
          account_key: String(seat),
          pin_hash: pinHash,
          pin_salt: salt,
        });

        await admin
          .from('registration_requests')
          .update({
            status: 'approved',
            reviewed_by: ctx.teacher_id,
            reviewed_at: new Date().toISOString(),
            assigned_seat: seat,
          })
          .eq('id', reqId);

        const emailRes = await sendCredentialsEmail({
          to: reqEmail,
          name: reqRow.name,
          accountType: 'student',
          code: String(seat),
          pin: plainPin,
          isReset: false,
          pwaUrl,
        });

        await writeAudit(admin, ctx, 'approve_student_registration', 'student', String(seat), {
          name: reqRow.name,
          class_id: targetClass,
          email_sent: emailRes.sent,
        });
        return json({
          ok: true,
          status: 'approved',
          seat,
          plain_pin: plainPin,
          name: reqRow.name,
          phone: reqRow.phone,
          email: reqEmail,
          email_sent: emailRes.sent,
          email_address: reqEmail || null,
          email_reason: emailRes.reason || null,
        });
      } else {
        const { count } = await admin.from('staff_users').select('*', { count: 'exact', head: true });
        const newTid = `T${String((count || 0) + 1).padStart(2, '0')}`;
        const plainPin = generatePin(6);
        const salt = randomSalt();
        const pinHash = await hashPin(plainPin, salt);
        const targetRole = String(body.role || 'teacher');

        const { error: tErr } = await admin.from('staff_users').insert({
          teacher_id: newTid,
          name: reqRow.name,
          phone: reqRow.phone,
          email: reqEmail,
          role: targetRole,
          is_active: true,
        });
        if (tErr) throw tErr;

        await admin.from('auth_credentials').upsert({
          account_type: 'staff',
          account_key: newTid,
          pin_hash: pinHash,
          pin_salt: salt,
        });

        if (Array.isArray(body.assignments) && body.assignments.length > 0) {
          await admin.from('staff_assignments').insert(
            body.assignments.map((a: { class_id: string; subject_id: string }) => ({
              teacher_id: newTid,
              class_id: a.class_id,
              subject_id: a.subject_id || '*',
              role: targetRole,
            }))
          );
        }

        await admin
          .from('registration_requests')
          .update({
            status: 'approved',
            reviewed_by: ctx.teacher_id,
            reviewed_at: new Date().toISOString(),
            assigned_teacher_id: newTid,
          })
          .eq('id', reqId);

        const emailRes = await sendCredentialsEmail({
          to: reqEmail,
          name: reqRow.name,
          accountType: 'staff',
          code: newTid,
          pin: plainPin,
          isReset: false,
          pwaUrl,
        });

        await writeAudit(admin, ctx, 'approve_teacher_registration', 'staff_user', newTid, {
          name: reqRow.name,
          email_sent: emailRes.sent,
        });
        return json({
          ok: true,
          status: 'approved',
          teacher_id: newTid,
          plain_pin: plainPin,
          name: reqRow.name,
          phone: reqRow.phone,
          email: reqEmail,
          email_sent: emailRes.sent,
          email_address: reqEmail || null,
          email_reason: emailRes.reason || null,
        });
      }
    }

    // -------------------------------------------------------------------------
    // 5) LESSONS (Drip unlock, scheduling unlock_at, audio & PDF links)
    // -------------------------------------------------------------------------
    if (action === 'update_lesson') {
      const subjectId = String(body.subject_id || '');
      const lessonNo = Number(body.lesson_no);
      if (!(await canAccessSubject(admin, ctx, subjectId))) {
        return json({ ok: false, msg: 'لا تملك صلاحية على هذه المادة' }, 403);
      }
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (body.name !== undefined) patch.name = String(body.name).trim();
      if (body.is_unlocked !== undefined) patch.is_unlocked = Boolean(body.is_unlocked);
      if (body.unlock_at !== undefined) patch.unlock_at = body.unlock_at ? String(body.unlock_at) : null;
      if (body.audio_url !== undefined) patch.audio_url = String(body.audio_url || '').trim();
      if (body.pdf_url !== undefined) patch.pdf_url = String(body.pdf_url || '').trim();
      if (body.is_next_prep !== undefined) {
        const flag = Boolean(body.is_next_prep);
        patch.is_next_prep = flag;
        patch.prep_marked_at = flag ? new Date().toISOString() : null;
        patch.prep_marked_by = flag ? ctx.name : null;
      }
      if (body.assigned_week_start !== undefined) {
        patch.assigned_week_start = body.assigned_week_start ? String(body.assigned_week_start).slice(0, 10) : null;
      }

      const { data: existingLes } = await admin
        .from('lessons')
        .select('name')
        .eq('subject_id', subjectId)
        .eq('lesson_no', lessonNo)
        .maybeSingle();

      const { data: lesson, error } = await admin
        .from('lessons')
        .upsert({
          subject_id: subjectId,
          lesson_no: lessonNo,
          name: String(body.name || existingLes?.name || `الدرس ${lessonNo}`),
          ...patch,
        })
        .select('*')
        .single();
      if (error) throw error;

      if (body.notify_students && lesson.is_unlocked) {
        const { data: sub } = await admin
          .from('subjects')
          .select('class_id, name')
          .eq('subject_id', subjectId)
          .single();
        if (sub) {
          await admin.from('notifications').insert({
            recipient_type: 'class',
            recipient_id: sub.class_id,
            class_id: sub.class_id,
            subject_id: subjectId,
            kind: 'lesson',
            title: `تم فتح درس جديد في ${sub.name}`,
            body: `الدرس ${lesson.lesson_no}: ${lesson.name}`,
            target_tab: 'study',
          });
        }
      }

      await writeAudit(admin, ctx, 'update_lesson', 'lesson', `${subjectId}:${lessonNo}`, patch);
      return json({ ok: true, lesson });
    }

    if (action === 'bulk_update_lessons') {
      const subjectId = String(body.subject_id || '').trim();
      const mode = String(body.mode || '').trim();
      if (!subjectId) {
        return json({ ok: false, msg: 'معرّف المادة مطلوب' }, 400);
      }
      if (!['lock_all', 'unlock_up_to', 'unlock_all'].includes(mode)) {
        return json({ ok: false, msg: 'وضع التحديث الجماعي غير صالح' }, 400);
      }
      if (ctx.role === 'assistant') {
        return json({ ok: false, msg: 'هذا الإجراء متاح للمالك والمشرف والمعلم المسند فقط' }, 403);
      }
      if (!(await canAccessSubject(admin, ctx, subjectId))) {
        return json({ ok: false, msg: 'لا تملك صلاحية تعديل دروس هذه المادة' }, 403);
      }

      let targetLessonNo: number | null = null;
      if (mode === 'lock_all') {
        // Lock every lesson in the subject (clearing any past unlock_at) with ZERO notifications
        const { error } = await admin
          .from('lessons')
          .update({ is_unlocked: false, unlock_at: null })
          .eq('subject_id', subjectId);
        if (error) throw error;
      } else if (mode === 'unlock_all') {
        const { error } = await admin
          .from('lessons')
          .update({ is_unlocked: true })
          .eq('subject_id', subjectId);
        if (error) throw error;
      } else {
        targetLessonNo = Number(body.lesson_no);
        if (!Number.isInteger(targetLessonNo) || targetLessonNo < 1) {
          return json({ ok: false, msg: 'رقم الدرس المستهدف غير صالح' }, 400);
        }
        const [uRes, lRes] = await Promise.all([
          admin
            .from('lessons')
            .update({ is_unlocked: true })
            .eq('subject_id', subjectId)
            .lte('lesson_no', targetLessonNo),
          admin
            .from('lessons')
            .update({ is_unlocked: false, unlock_at: null })
            .eq('subject_id', subjectId)
            .gt('lesson_no', targetLessonNo),
        ]);
        if (uRes.error) throw uRes.error;
        if (lRes.error) throw lRes.error;
      }

      const { data: updatedRows } = await admin
        .from('lessons')
        .select('lesson_no, is_unlocked')
        .eq('subject_id', subjectId);

      const totalCount = (updatedRows || []).length;
      const unlockedCount = (updatedRows || []).filter((r) => r.is_unlocked).length;
      const lockedCount = totalCount - unlockedCount;

      await writeAudit(admin, ctx, 'bulk_update_lessons', 'subject', subjectId, {
        mode,
        lesson_no: targetLessonNo,
        unlocked_count: unlockedCount,
        locked_count: lockedCount,
        total_count: totalCount,
      });

      return json({
        ok: true,
        mode,
        subject_id: subjectId,
        lesson_no: targetLessonNo,
        unlocked_count: unlockedCount,
        locked_count: lockedCount,
        total_count: totalCount,
      });
    }

    // -------------------------------------------------------------------------
    // 6) QUESTIONS, RESERVE PROMOTION, EXCEL IMPORT, MIND MAPS
    // -------------------------------------------------------------------------
    if (action === 'save_question') {
      const q = body.question || {};
      const subjectId = String(q.subject_id || '');
      if (!(await canAccessSubject(admin, ctx, subjectId))) {
        return json({ ok: false, msg: 'لا تملك صلاحية على هذه المادة' }, 403);
      }
      const id = String(q.id || '').trim() || `T-${ctx.teacher_id}-${Date.now()}`;
      const row = {
        id,
        subject_id: subjectId,
        lesson_no: Number(q.lesson_no || 1),
        type: String(q.type || 'mcq'),
        question: String(q.question || '').trim(),
        answer: String(q.answer ?? '').trim(),
        correction: String(q.correction ?? '').trim(),
        wrong_options: String(q.wrong_options ?? '').trim(),
        explanation: String(q.explanation ?? '').trim(),
        source_codes: Array.isArray(q.source_codes) ? q.source_codes : ['T'],
        is_trap: Boolean(q.is_trap),
        is_active: q.is_active !== false,
        is_exam_only: Boolean(q.is_exam_only),
        is_reserve: Boolean(q.is_reserve),
        data_json: q.data_json && typeof q.data_json === 'object' ? q.data_json : {},
        added_by: q.added_by || ctx.teacher_id,
      };
      if (!row.question) return json({ ok: false, msg: 'نص السؤال مطلوب' });
      const { data: saved, error } = await admin.from('questions').upsert(row).select('*').single();
      if (error) throw error;
      await writeAudit(admin, ctx, 'save_question', 'question', id, {
        subject_id: subjectId,
        is_reserve: row.is_reserve,
        is_exam_only: row.is_exam_only,
      });
      return json({ ok: true, question: saved });
    }

    if (action === 'promote_reserve_question') {
      const qId = String(body.question_id || '');
      const { data: q } = await admin.from('questions').select('id, subject_id').eq('id', qId).maybeSingle();
      if (!q) return json({ ok: false, msg: 'السؤال غير موجود' }, 404);
      if (!(await canAccessSubject(admin, ctx, q.subject_id))) {
        return json({ ok: false, msg: 'لا تملك صلاحية على هذه المادة' }, 403);
      }
      const { error } = await admin
        .from('questions')
        .update({ is_reserve: false, is_active: true })
        .eq('id', qId);
      if (error) throw error;
      await writeAudit(admin, ctx, 'promote_reserve_question', 'question', qId, { subject_id: q.subject_id });
      return json({ ok: true });
    }

    if (action === 'import_questions_batch') {
      const subjectId = String(body.subject_id || '');
      const items = Array.isArray(body.questions) ? body.questions.slice(0, 500) : [];
      if (!(await canAccessSubject(admin, ctx, subjectId))) {
        return json({ ok: false, msg: 'لا تملك صلاحية على هذه المادة' }, 403);
      }
      const isReserve = Boolean(body.is_reserve);
      const validTypes = new Set(['card', 'tf', 'mcq', 'multi', 'cmp', 'sc', 'ord', 'dia']);
      const payload = items
        .filter((it: Record<string, unknown>) => it && String(it.question || '').trim() && validTypes.has(String(it.type)))
        .map((it: Record<string, unknown>, idx: number) => ({
          id: String(it.id || `IMP-${subjectId}-${Date.now()}-${idx}`).trim(),
          subject_id: subjectId,
          lesson_no: Number(it.lesson_no || 1),
          type: String(it.type),
          question: String(it.question).trim(),
          answer: String(it.answer ?? '').trim(),
          correction: String(it.correction ?? '').trim(),
          wrong_options: String(it.wrong_options ?? '').trim(),
          explanation: String(it.explanation ?? '').trim(),
          source_codes: Array.isArray(it.source_codes) ? it.source_codes : ['IMP'],
          is_trap: Boolean(it.is_trap),
          is_active: it.is_active !== false,
          is_exam_only: Boolean(it.is_exam_only),
          is_reserve: it.is_reserve !== undefined ? Boolean(it.is_reserve) : isReserve,
          data_json: it.data_json && typeof it.data_json === 'object' ? it.data_json : {},
          added_by: ctx.teacher_id,
        }));

      if (payload.length === 0) return json({ ok: false, msg: 'لم يُعثر على أسئلة صالحة للاستيراد' });
      const { error } = await admin.from('questions').upsert(payload, { onConflict: 'id' });
      if (error) throw error;
      await writeAudit(admin, ctx, 'import_questions_batch', 'subject', subjectId, {
        count: payload.length,
        is_reserve: isReserve,
      });
      return json({ ok: true, imported: payload.length });
    }

    if (action === 'save_mind_map') {
      const subjectId = String(body.subject_id || '');
      if (!(await canAccessSubject(admin, ctx, subjectId))) {
        return json({ ok: false, msg: 'لا تملك صلاحية على هذه المادة' }, 403);
      }
      const id = String(body.id || `MM-${Date.now()}`).trim();
      const { data: saved, error } = await admin
        .from('mind_maps')
        .upsert({
          id,
          subject_id: subjectId,
          lesson_no: body.lesson_no ? Number(body.lesson_no) : null,
          title: String(body.title || '').trim(),
          tree_json: body.tree_json,
          updated_at: new Date().toISOString(),
        })
        .select('*')
        .single();
      if (error) throw error;
      await writeAudit(admin, ctx, 'save_mind_map', 'mind_map', id, { subject_id: subjectId });
      return json({ ok: true, mind_map: saved });
    }

    if (action === 'delete_mind_map') {
      const id = String(body.id || '');
      const { data: mm } = await admin.from('mind_maps').select('subject_id').eq('id', id).maybeSingle();
      if (!mm) return json({ ok: false, msg: 'المشجرة غير موجودة' }, 404);
      if (!(await canAccessSubject(admin, ctx, mm.subject_id))) {
        return json({ ok: false, msg: 'لا تملك صلاحية على هذه المادة' }, 403);
      }
      await admin.from('mind_maps').delete().eq('id', id);
      await writeAudit(admin, ctx, 'delete_mind_map', 'mind_map', id, { subject_id: mm.subject_id });
      return json({ ok: true });
    }

    // -------------------------------------------------------------------------
    // 7) ATTENDANCE (3-state + Quran/Tilawah oral evaluations)
    // -------------------------------------------------------------------------
    if (action === 'save_attendance') {
      const sessionDate = String(body.session_date || cairoTodayIso());
      const classId = String(body.class_id || '');
      const subjectId = String(body.subject_id || '');
      const note = String(body.note || '').trim();
      const records = Array.isArray(body.records) ? body.records : [];

      if (!(await canAccessSubject(admin, ctx, subjectId))) {
        return json({ ok: false, msg: 'لا تملك صلاحية تسجيل الحضور لهذه المادة' }, 403);
      }

      const { data: session, error: sesErr } = await admin
        .from('attendance_sessions')
        .upsert(
          { session_date: sessionDate, class_id: classId, subject_id: subjectId, teacher_id: ctx.teacher_id, note },
          { onConflict: 'session_date,class_id,subject_id' }
        )
        .select('*')
        .single();
      if (sesErr) throw sesErr;

      if (records.length > 0) {
        const upserts = records.map((r: Record<string, unknown>) => ({
          session_id: session.id,
          seat: Number(r.seat),
          status: ['present', 'excused', 'absent'].includes(String(r.status)) ? String(r.status) : 'present',
          portion: String(r.portion || '').trim(),
          tajweed_grade: r.tajweed_grade !== '' && r.tajweed_grade != null ? Number(r.tajweed_grade) : null,
          hifz_grade: r.hifz_grade !== '' && r.hifz_grade != null ? Number(r.hifz_grade) : null,
          note: String(r.note || '').trim(),
          voice_media_path: String(r.voice_media_path || '').trim(),
          updated_at: new Date().toISOString(),
        }));
        const { error: recErr } = await admin
          .from('attendance_records')
          .upsert(upserts, { onConflict: 'session_id,seat' });
        if (recErr) throw recErr;
      }

      await writeAudit(admin, ctx, 'save_attendance', 'attendance_session', session.id, {
        session_date: sessionDate,
        subject_id: subjectId,
        count: records.length,
      });
      return json({ ok: true, session });
    }

    // -------------------------------------------------------------------------
    // 8) EXAMS (Smart Builder, Reserve/Exam-Only Support, Scheduling)
    // -------------------------------------------------------------------------
    if (action === 'save_exam') {
      const ex = body.exam || {};
      const classId = String(ex.class_id || '');
      const subjectId = String(ex.subject_id || '');
      if (!(await canAccessSubject(admin, ctx, subjectId))) {
        return json({ ok: false, msg: 'لا تملك صلاحية إنشاء امتحان لهذه المادة' }, 403);
      }
      const payload: Record<string, unknown> = {
        title: String(ex.title || '').trim(),
        class_id: classId,
        subject_id: subjectId,
        question_ids: Array.isArray(ex.question_ids) ? ex.question_ids : [],
        duration_min: Math.max(0, Number(ex.duration_min ?? 30)),
        publish_at: ex.publish_at ? String(ex.publish_at) : null,
        deadline_at: ex.deadline_at ? String(ex.deadline_at) : null,
        reveal_mode: ex.reveal_mode === 'after' ? 'after' : 'now',
        is_active: ex.is_active !== false,
        created_by: ctx.teacher_id,
      };
      if (!payload.title || (payload.question_ids as string[]).length === 0) {
        return json({ ok: false, msg: 'يرجى كتابة عنوان الامتحان واختيار سؤال واحد على الأقل' });
      }

      let saved;
      if (ex.id) {
        const { data, error } = await admin.from('exams').update(payload).eq('id', ex.id).select('*').single();
        if (error) throw error;
        saved = data;
      } else {
        const { data, error } = await admin.from('exams').insert(payload).select('*').single();
        if (error) throw error;
        saved = data;
      }

      if (body.notify_students && saved.is_active) {
        await admin.from('notifications').insert({
          recipient_type: 'class',
          recipient_id: classId,
          class_id: classId,
          subject_id: subjectId,
          kind: 'exam',
          title: `امتحان جديد: ${saved.title}`,
          body: `${saved.question_ids.length} سؤالاً • المدة ${saved.duration_min || 'مفتوحة'} دقيقة`,
          target_tab: 'exam',
        });
      }

      await writeAudit(admin, ctx, ex.id ? 'update_exam' : 'create_exam', 'exam', saved.id, {
        title: saved.title,
        subject_id: subjectId,
        q_count: saved.question_ids.length,
      });
      return json({ ok: true, exam: saved });
    }

    if (action === 'delete_exam') {
      const examId = String(body.exam_id || '');
      const { data: ex } = await admin.from('exams').select('subject_id, title').eq('id', examId).maybeSingle();
      if (!ex) return json({ ok: false, msg: 'الامتحان غير موجود' }, 404);
      if (!(await canAccessSubject(admin, ctx, ex.subject_id))) {
        return json({ ok: false, msg: 'لا تملك صلاحية حذف هذا الامتحان' }, 403);
      }
      await admin.from('exams').update({ is_deleted: true, is_active: false }).eq('id', examId);
      await writeAudit(admin, ctx, 'delete_exam', 'exam', examId, { title: ex.title });
      return json({ ok: true });
    }

    // -------------------------------------------------------------------------
    // 9) MANUAL GRADES & STUDENT EXAM FILES
    // -------------------------------------------------------------------------
    if (action === 'save_manual_grade') {
      const g = body.grade || {};
      const subjectId = String(g.subject_id || '');
      if (!(await canAccessSubject(admin, ctx, subjectId))) {
        return json({ ok: false, msg: 'لا تملك صلاحية رصد الدرجات لهذه المادة' }, 403);
      }
      const row = {
        grade_date: String(g.grade_date || cairoTodayIso()),
        class_id: String(g.class_id || ''),
        subject_id: subjectId,
        teacher_id: ctx.teacher_id,
        kind: ['تحريري', 'شفوي', 'تطبيق عملي'].includes(g.kind) ? g.kind : 'شفوي',
        title: String(g.title || '').trim(),
        max_score: Number(g.max_score || 20),
        seat: Number(g.seat),
        score: Number(g.score || 0),
        note: String(g.note || '').trim(),
        file_path: String(g.file_path || '').trim(),
      };
      if (!row.title || !row.seat) return json({ ok: false, msg: 'عنوان التقييم والطالب مطلوبان' });

      const query = g.id
        ? admin.from('manual_grades').update(row).eq('id', g.id).select('*').single()
        : admin.from('manual_grades').insert(row).select('*').single();
      const { data: saved, error } = await query;
      if (error) throw error;

      await admin.from('notifications').insert({
        recipient_type: 'student',
        recipient_id: String(row.seat),
        class_id: row.class_id,
        subject_id: subjectId,
        kind: 'grade',
        title: `درجة جديدة (${row.kind}): ${row.title}`,
        body: `حصلت على ${row.score} من ${row.max_score}`,
        target_tab: 'records',
      });

      await writeAudit(admin, ctx, 'save_manual_grade', 'manual_grade', saved.id, {
        seat: row.seat,
        score: row.score,
        max_score: row.max_score,
      });
      return json({ ok: true, grade: saved });
    }

    if (action === 'delete_manual_grade') {
      const id = String(body.id || '');
      const { data: g } = await admin.from('manual_grades').select('subject_id').eq('id', id).maybeSingle();
      if (!g) return json({ ok: false, msg: 'التقييم غير موجود' }, 404);
      if (!(await canAccessSubject(admin, ctx, g.subject_id))) {
        return json({ ok: false, msg: 'لا تملك صلاحية حذف هذا التقييم' }, 403);
      }
      await admin.from('manual_grades').delete().eq('id', id);
      await writeAudit(admin, ctx, 'delete_manual_grade', 'manual_grade', id, {});
      return json({ ok: true });
    }

    // -------------------------------------------------------------------------
    // 10) MESSAGES & NOTIFICATIONS & SIGNED URLS
    // -------------------------------------------------------------------------
    if (action === 'send_message') {
      const classId = String(body.class_id || '');
      const subjectId = String(body.subject_id || '');
      const kind = ['pin', 'msg', 'reply', 'exam'].includes(body.kind) ? body.kind : 'msg';
      const msgBody = String(body.body || '').trim().slice(0, 1500);
      const recipientSeat = body.recipient_seat ? Number(body.recipient_seat) : null;
      const replyTo = body.reply_to ? String(body.reply_to) : null;
      const mediaPath = String(body.media_path || '').trim();

      if (!(await canAccessSubject(admin, ctx, subjectId))) {
        return json({ ok: false, msg: 'لا تملك صلاحية الإرسال لهذه المادة' }, 403);
      }
      if (!msgBody && !mediaPath) return json({ ok: false, msg: 'اكتب نص الرسالة أو أرفق ملفاً' });

      const { data: msg, error } = await admin
        .from('messages')
        .insert({
          class_id: classId,
          subject_id: subjectId,
          sender_role: 'staff',
          sender_id: ctx.teacher_id,
          sender_name: ctx.name,
          recipient_seat: recipientSeat,
          kind,
          body: msgBody,
          reply_to: replyTo,
          media_path: mediaPath,
          read_by_teacher: true,
        })
        .select('*')
        .single();
      if (error) throw error;

      await admin.from('notifications').insert({
        recipient_type: recipientSeat ? 'student' : 'class',
        recipient_id: recipientSeat ? String(recipientSeat) : classId,
        class_id: classId,
        subject_id: subjectId,
        kind: 'msg',
        title: kind === 'pin' ? `توجيه مثبت من ${ctx.name}` : `رسالة من ${ctx.name}`,
        body: msgBody.slice(0, 140),
        target_tab: 'teacher',
      });

      return json({ ok: true, message: msg });
    }

    if (action === 'mark_reply_read') {
      const id = String(body.message_id || '');
      await admin.from('messages').update({ read_by_teacher: true }).eq('id', id);
      return json({ ok: true });
    }

    if (action === 'delete_message' || action === 'soft_delete_message') {
      const id = String(body.message_id || '');
      const { data: m } = await admin.from('messages').select('id, class_id, subject_id, channel_type').eq('id', id).maybeSingle();
      if (!m) return json({ ok: false, msg: 'الرسالة غير موجودة' }, 404);
      const allowed =
        m.channel_type === 'admin_broadcast'
          ? isAdmin(ctx)
          : m.channel_type === 'cohort'
          ? canAccessClass(ctx, m.class_id)
          : await canAccessSubject(admin, ctx, m.subject_id);
      if (!allowed) return json({ ok: false, msg: 'لا تملك صلاحية حذف هذه الرسالة' }, 403);
      await admin
        .from('messages')
        .update({ is_deleted: true, deleted_at: new Date().toISOString(), deleted_by: ctx.teacher_id })
        .eq('id', id);
      await writeAudit(admin, ctx, 'soft_delete_message', 'message', id, { channel_type: m.channel_type });
      return json({ ok: true });
    }

    if (action === 'pin_message') {
      const id = String(body.message_id || '');
      const isPinned = Boolean(body.is_pinned);
      const { data: m } = await admin.from('messages').select('id, class_id, subject_id, channel_type, channel_key').eq('id', id).maybeSingle();
      if (!m) return json({ ok: false, msg: 'الرسالة غير موجودة' }, 404);
      const allowed =
        m.channel_type === 'admin_broadcast'
          ? isAdmin(ctx)
          : m.channel_type === 'cohort'
          ? canAccessClass(ctx, m.class_id)
          : await canAccessSubject(admin, ctx, m.subject_id);
      if (!allowed) return json({ ok: false, msg: 'لا تملك صلاحية تثبيت الرسالة' }, 403);
      await admin.from('messages').update({ is_pinned: isPinned, kind: isPinned ? 'pin' : 'msg' }).eq('id', id);
      await writeAudit(admin, ctx, 'pin_message', 'message', id, { is_pinned: isPinned, channel_key: m.channel_key });
      return json({ ok: true });
    }

    if (action === 'resolve_message') {
      const id = String(body.message_id || '');
      const isResolved = Boolean(body.is_resolved);
      const { data: m } = await admin.from('messages').select('id, class_id, subject_id, channel_type').eq('id', id).maybeSingle();
      if (!m) return json({ ok: false, msg: 'الرسالة غير موجودة' }, 404);
      const allowed =
        m.channel_type === 'cohort'
          ? canAccessClass(ctx, m.class_id)
          : await canAccessSubject(admin, ctx, m.subject_id);
      if (!allowed) return json({ ok: false, msg: 'لا تملك صلاحية تعديل حالة هذا السؤال' }, 403);
      await admin.from('messages').update({ is_resolved: isResolved, read_by_teacher: true }).eq('id', id);
      await writeAudit(admin, ctx, 'resolve_message', 'message', id, { is_resolved: isResolved });
      return json({ ok: true });
    }

    if (action === 'toggle_channel_lock' || action === 'toggleChannelLock') {
      const channelKey = String(body.channel_key || '').trim();
      const isLocked = Boolean(body.is_locked);
      const lockedReason = String(body.locked_reason || '').trim().slice(0, 200);
      if (!channelKey) return json({ ok: false, msg: 'معرّف القناة مطلوب' }, 400);

      let allowed = false;
      if (channelKey.startsWith('cohort:')) allowed = canAccessClass(ctx, channelKey.slice(7));
      else if (channelKey.startsWith('subject:')) allowed = await canAccessSubject(admin, ctx, channelKey.slice(8));
      else if (channelKey.startsWith('dm:')) allowed = await canAccessSubject(admin, ctx, channelKey.split(':')[1] || '');
      else if (channelKey === 'admin:broadcast') allowed = isAdmin(ctx);

      if (!allowed) return json({ ok: false, msg: 'لا تملك صلاحية التحكم في هذه القناة' }, 403);

      const nowIso = new Date().toISOString();
      const { data: saved, error } = await admin
        .from('channel_settings')
        .upsert(
          {
            channel_key: channelKey,
            is_locked: isLocked,
            locked_reason: isLocked ? lockedReason : '',
            locked_by: isLocked ? ctx.name : null,
            locked_at: isLocked ? nowIso : null,
            updated_at: nowIso,
          },
          { onConflict: 'channel_key' }
        )
        .select('*')
        .single();
      if (error) throw error;
      await writeAudit(admin, ctx, 'toggle_channel_lock', 'channel', channelKey, { is_locked: isLocked, locked_reason: lockedReason });
      return json({ ok: true, settings: saved });
    }

    if (action === 'update_channel_settings') {
      const channelKey = String(body.channel_key || '').trim();
      if (!channelKey) return json({ ok: false, msg: 'معرّف القناة مطلوب' }, 400);

      let allowed = false;
      if (channelKey.startsWith('cohort:')) allowed = canAccessClass(ctx, channelKey.slice(7));
      else if (channelKey.startsWith('subject:')) allowed = await canAccessSubject(admin, ctx, channelKey.slice(8));
      else if (channelKey.startsWith('dm:')) allowed = await canAccessSubject(admin, ctx, channelKey.split(':')[1] || '');
      else if (channelKey === 'admin:broadcast') allowed = isAdmin(ctx);

      if (!allowed) return json({ ok: false, msg: 'لا تملك صلاحية تعديل إعدادات هذه القناة' }, 403);

      const { data: existing } = await admin.from('channel_settings').select('*').eq('channel_key', channelKey).maybeSingle();
      const payload: Record<string, unknown> = {
        channel_key: channelKey,
        is_locked: existing?.is_locked ?? false,
        locked_reason: existing?.locked_reason ?? '',
        slow_mode_sec: body.slow_mode_sec !== undefined ? Math.max(0, Number(body.slow_mode_sec)) : (existing?.slow_mode_sec ?? 0),
        student_hourly_limit: body.student_hourly_limit !== undefined ? Math.max(1, Number(body.student_hourly_limit)) : (existing?.student_hourly_limit ?? 10),
        pinned_welcome: body.pinned_welcome !== undefined ? String(body.pinned_welcome || '').trim() : (existing?.pinned_welcome ?? ''),
        quick_replies_json: Array.isArray(body.quick_replies_json) ? body.quick_replies_json : (existing?.quick_replies_json ?? []),
        updated_at: new Date().toISOString(),
      };
      const { data: saved, error } = await admin
        .from('channel_settings')
        .upsert(payload, { onConflict: 'channel_key' })
        .select('*')
        .single();
      if (error) throw error;
      await writeAudit(admin, ctx, 'update_channel_settings', 'channel', channelKey, {
        slow_mode_sec: payload.slow_mode_sec,
        student_hourly_limit: payload.student_hourly_limit,
      });
      return json({ ok: true, settings: saved });
    }

    if (action === 'mute_student_chat' || action === 'muteStudentChat') {
      const seat = Number(body.seat);
      const hours = Math.max(0, Number(body.hours ?? 0));
      const { data: st } = await admin.from('students').select('seat, name, class_id').eq('seat', seat).maybeSingle();
      if (!st) return json({ ok: false, msg: 'الطالب غير موجود' }, 404);
      if (!canAccessClass(ctx, st.class_id)) return json({ ok: false, msg: 'لا تملك صلاحية كتم هذا الطالب' }, 403);

      const mutedUntil = hours > 0 ? new Date(Date.now() + hours * 3600_000).toISOString() : null;
      const { error } = await admin.from('students').update({ chat_muted_until: mutedUntil }).eq('seat', seat);
      if (error) throw error;
      await writeAudit(admin, ctx, 'mute_student_chat', 'student', String(seat), { hours, chat_muted_until: mutedUntil });
      return json({ ok: true, chat_muted_until: mutedUntil });
    }

    if (action === 'get_signed_url') {
      const bucket = String(body.bucket || '');
      const path = String(body.path || '');
      if (!['exam-files', 'message-media', 'course-assets'].includes(bucket) || !path) {
        return json({ ok: false, msg: 'مسار الملف غير صالح' }, 400);
      }
      const { data, error } = await admin.storage.from(bucket).createSignedUrl(path, 3600);
      if (error) throw error;
      return json({ ok: true, url: data.signedUrl });
    }

    // -------------------------------------------------------------------------
    // 11) ADMIN / SUPERVISOR MANAGEMENT DRAWER (Strict Owner-Only RBAC for General Supervisor)
    // -------------------------------------------------------------------------
    if (action === 'save_staff') {
      if (!isAdmin(ctx)) return json({ ok: false, msg: 'متاح لمدير النظام والمشرف العام فقط' }, 403);
      const s = body.staff || {};
      const tid = String(s.teacher_id || '').trim().toUpperCase() || `T${Date.now().toString().slice(-4)}`;
      const allowedStaffRoles = new Set([
        'owner',
        'general_supervisor',
        'class_supervisor',
        'teacher',
        'assistant',
      ]);
      const nextRole = String(s.role || 'teacher').trim();
      if (!allowedStaffRoles.has(nextRole)) {
        return json({ ok: false, msg: 'الدور الوظيفي المحدد غير صالح' }, 400);
      }

      const { data: existingStaff } = await admin
        .from('staff_users')
        .select('teacher_id, role, email, is_active')
        .eq('teacher_id', tid)
        .maybeSingle();

      if ((nextRole === 'owner' || existingStaff?.role === 'owner') && ctx.role !== 'owner') {
        return json({ ok: false, msg: 'لا يمكن منح أو تعديل صلاحية مدير النظام إلا من المدير الحالي' }, 403);
      }
      if (
        (nextRole === 'general_supervisor' || existingStaff?.role === 'general_supervisor') &&
        ctx.role !== 'owner'
      ) {
        return json(
          { ok: false, msg: 'تعيين أو تعديل أو إيقاف المشرف العام متاح لمدير النظام (المالك) فقط' },
          403
        );
      }

      const phone = s.phone ? normalizePhone(s.phone) : '';
      let targetEmail = '';
      if (s.email !== undefined) {
        targetEmail = normalizeEmail(s.email);
        if (targetEmail && !isValidEmail(targetEmail)) {
          return json({ ok: false, msg: 'يرجى إدخال بريد إلكتروني صحيح أو تركه فارغاً' });
        }
      } else {
        targetEmail = normalizeEmail(existingStaff?.email);
      }

      const { data: saved, error } = await admin
        .from('staff_users')
        .upsert({
          teacher_id: tid,
          name: String(s.name || '').trim(),
          phone,
          email: targetEmail,
          role: nextRole,
          is_active: s.is_active !== false,
        })
        .select('*')
        .single();
      if (error) throw error;

      let plainPin: string | undefined;
      let emailSent = false;
      let emailReason: string | null = null;
      if (s.pin || s.regen_pin || body.is_new) {
        plainPin = s.pin ? nd(s.pin).replace(/\D/g, '') : generatePin(6);
        const salt = randomSalt();
        const pinHash = await hashPin(plainPin, salt);
        await admin.from('auth_credentials').upsert({
          account_type: 'staff',
          account_key: tid,
          pin_hash: pinHash,
          pin_salt: salt,
          updated_at: new Date().toISOString(),
        });
        const pwaUrl = await getPwaUrl(admin);
        const emailRes = await sendCredentialsEmail({
          to: targetEmail,
          name: saved.name,
          accountType: 'staff',
          code: tid,
          pin: plainPin,
          isReset: !body.is_new,
          pwaUrl,
        });
        emailSent = emailRes.sent;
        emailReason = emailRes.reason || null;
      }

      if (Array.isArray(s.assignments)) {
        await admin.from('staff_assignments').delete().eq('teacher_id', tid);
        if (s.assignments.length > 0) {
          await admin.from('staff_assignments').insert(
            s.assignments.map((a: { class_id: string; subject_id: string; role?: string }) => ({
              teacher_id: tid,
              class_id: a.class_id,
              subject_id: a.subject_id || '*',
              role: a.role || saved.role,
            }))
          );
        }
      }

      await writeAudit(admin, ctx, 'save_staff', 'staff_user', tid, {
        name: saved.name,
        previous_role: existingStaff?.role || null,
        role: saved.role,
        is_active: saved.is_active,
        is_new: !existingStaff,
        email_sent: emailSent,
      });
      return json({
        ok: true,
        staff: saved,
        plain_pin: plainPin,
        email_sent: emailSent,
        email_address: targetEmail || null,
        email_reason: emailReason,
      });
    }

    if (action === 'save_class') {
      if (!isAdmin(ctx)) return json({ ok: false, msg: 'متاح للإدارة فقط' }, 403);
      const c = body.class_data || {};
      const { data, error } = await admin
        .from('classes')
        .upsert({
          class_id: String(c.class_id).trim(),
          name: String(c.name).trim(),
          is_active: c.is_active !== false,
          sort_order: Number(c.sort_order ?? 0),
        })
        .select('*')
        .single();
      if (error) throw error;
      await writeAudit(admin, ctx, 'save_class', 'class', data.class_id, { name: data.name });
      return json({ ok: true, class_data: data });
    }

    if (action === 'save_subject') {
      if (!isAdmin(ctx)) return json({ ok: false, msg: 'متاح للإدارة فقط' }, 403);
      const s = body.subject || {};
      const { data, error } = await admin
        .from('subjects')
        .upsert({
          subject_id: String(s.subject_id).trim(),
          class_id: String(s.class_id).trim(),
          name: String(s.name).trim(),
          short_name: String(s.short_name || s.name).trim(),
          kind: s.kind === 'تلاوة' ? 'تلاوة' : 'علمي',
          term: String(s.term || '1 و 2').trim(),
          is_active: s.is_active !== false,
          daily_size: Number(s.daily_size || 15),
          mastery_goal: Number(s.mastery_goal || 0.8),
          book_url: validateHttpsUrl(s.book_url),
          youtube_playlist_url: validateHttpsUrl(s.youtube_playlist_url),
          notebooklm_url: validateHttpsUrl(s.notebooklm_url),
          mock_blueprint: s.mock_blueprint ?? null,
        })
        .select('*')
        .single();
      if (error) throw error;
      await writeAudit(admin, ctx, 'save_subject', 'subject', data.subject_id, { name: data.name, is_active: data.is_active });
      return json({ ok: true, subject: data });
    }

    if (action === 'update_subject_resources') {
      const subjectId = String(body.subject_id || '').trim();
      if (!(await canAccessSubject(admin, ctx, subjectId))) {
        return json({ ok: false, msg: 'لا تملك صلاحية تعديل مصادر هذه المادة' }, 403);
      }
      const patch = {
        book_url: validateHttpsUrl(body.book_url),
        youtube_playlist_url: validateHttpsUrl(body.youtube_playlist_url),
        notebooklm_url: validateHttpsUrl(body.notebooklm_url),
      };
      const { data, error } = await admin
        .from('subjects')
        .update(patch)
        .eq('subject_id', subjectId)
        .select('*')
        .single();
      if (error) throw error;
      await writeAudit(admin, ctx, 'update_subject_resources', 'subject', subjectId, patch);
      return json({ ok: true, subject: data });
    }

    if (action === 'switch_term') {
      if (!isAdmin(ctx)) return json({ ok: false, msg: 'متاح للإدارة فقط' }, 403);
      const term = String(body.term || '1');
      const { data: allSubs } = await admin.from('subjects').select('subject_id, term');
      for (const s of allSubs || []) {
        const t = String(s.term || '').trim();
        const active = term === 'all' ? true : t.includes(term);
        await admin.from('subjects').update({ is_active: active }).eq('subject_id', s.subject_id);
      }
      await writeAudit(admin, ctx, 'switch_term', 'system', term, { term });
      return json({ ok: true, term });
    }

    if (action === 'promote_class') {
      if (ctx.role !== 'owner') return json({ ok: false, msg: 'ترحيل الفرق متاح لمدير النظام فقط' }, 403);
      const fromClass = String(body.from_class_id || '');
      const toClass = String(body.to_class_id || '');
      if (!fromClass || !toClass || fromClass === toClass) {
        return json({ ok: false, msg: 'اختر فرقة مصدر وفرقة وجهة مختلفتين' });
      }
      let q = admin.from('students').update({ class_id: toClass }).eq('class_id', fromClass).eq('is_active', true);
      if (Array.isArray(body.seats) && body.seats.length > 0) {
        q = q.in('seat', body.seats.map(Number));
      }
      const { data: moved, error } = await q.select('seat');
      if (error) throw error;
      await writeAudit(admin, ctx, 'promote_class', 'class', `${fromClass}->${toClass}`, {
        count: moved?.length || 0,
      });
      return json({ ok: true, moved_count: moved?.length || 0 });
    }

    if (action === 'save_banner') {
      if (!isAdmin(ctx)) return json({ ok: false, msg: 'إدارة الإعلانات العامة متاحة للإدارة فقط' }, 403);
      const b = body.banner || {};
      const row = {
        title: String(b.title || '').trim(),
        body: String(b.body || '').trim(),
        tone: ['info', 'success', 'warning', 'urgent'].includes(b.tone) ? b.tone : 'info',
        target_class_id: String(b.target_class_id || 'all'),
        is_active: b.is_active !== false,
        starts_at: b.starts_at || null,
        ends_at: b.ends_at || null,
        created_by: ctx.teacher_id,
      };
      if (!row.title) return json({ ok: false, msg: 'عنوان الإعلان مطلوب' });
      const query = b.id
        ? admin.from('global_banners').update(row).eq('id', b.id).select('*').single()
        : admin.from('global_banners').insert(row).select('*').single();
      const { data, error } = await query;
      if (error) throw error;
      await writeAudit(admin, ctx, 'save_banner', 'global_banner', data.id, { title: row.title, is_active: row.is_active });
      return json({ ok: true, banner: data });
    }

    if (action === 'delete_banner') {
      if (!isAdmin(ctx)) return json({ ok: false, msg: 'متاح للإدارة فقط' }, 403);
      const id = String(body.id || '');
      await admin.from('global_banners').delete().eq('id', id);
      await writeAudit(admin, ctx, 'delete_banner', 'global_banner', id, {});
      return json({ ok: true });
    }

    if (action === 'update_settings') {
      if (!isAdmin(ctx)) return json({ ok: false, msg: 'متاح للإدارة فقط' }, 403);
      const entries = body.entries || {};
      const upserts = Object.entries(entries).map(([key, value]) => ({
        key,
        value: String(value ?? ''),
        updated_at: new Date().toISOString(),
      }));
      if (upserts.length > 0) {
        const { error } = await admin.from('app_settings').upsert(upserts);
        if (error) throw error;
      }
      await writeAudit(admin, ctx, 'update_settings', 'app_settings', 'bulk', { keys: Object.keys(entries) });
      return json({ ok: true });
    }

    // -------------------------------------------------------------------------
    // 11b) HERITAGE LIBRARY GOVERNANCE (Owner & General Supervisor ONLY)
    // -------------------------------------------------------------------------
    if (action === 'upsert_curated_book') {
      if (!isAdmin(ctx)) {
        return json({ ok: false, msg: 'إدارة الكتب المعتمدة للمكتبة التراثية متاحة للمالك والمشرف العام فقط' }, 403);
      }
      const b = body.book || body;
      const id = b.id ? String(b.id).trim() : '';
      const turathBookId = String(b.turath_book_id || '').trim();
      const title = String(b.title || '').trim().slice(0, 220);
      const author = String(b.author || '').trim().slice(0, 160);
      const classId = String(b.class_id || '').trim();
      const subjectIdRaw = String(b.subject_id || '').trim();
      const subjectId = subjectIdRaw ? subjectIdRaw : null;
      const tier = b.tier === 'supplementary' ? 'supplementary' : 'primary';
      const directorNote = String(b.director_note || '').trim().slice(0, 300);
      const sortOrder = Number.isFinite(Number(b.sort_order)) ? Math.round(Number(b.sort_order)) : 0;

      if (!/^\d+$/.test(turathBookId)) {
        return json({ ok: false, msg: 'معرّف الكتاب الرقمي في المكتبة التراثية غير صالح' }, 400);
      }
      if (!title || !classId) {
        return json({ ok: false, msg: 'اسم الكتاب والفرقة الدراسية مطلوبان' }, 400);
      }

      const payload = {
        turath_book_id: turathBookId,
        title,
        author,
        class_id: classId,
        subject_id: subjectId,
        tier,
        director_note: directorNote,
        sort_order: sortOrder,
        created_by: ctx.teacher_id,
      };

      const query = id
        ? admin.from('curated_library_books').update(payload).eq('id', id).select('*').single()
        : admin
            .from('curated_library_books')
            .upsert(payload, { onConflict: 'class_id,turath_book_id' })
            .select('*')
            .single();

      const { data: saved, error } = await query;
      if (error) throw error;

      await writeAudit(admin, ctx, 'upsert_curated_book', 'curated_library_book', saved.id, {
        class_id: classId,
        turath_book_id: turathBookId,
        tier,
        sort_order: sortOrder,
      });
      return json({ ok: true, book: saved });
    }

    if (action === 'delete_curated_book') {
      if (!isAdmin(ctx)) {
        return json({ ok: false, msg: 'حذف الكتب المعتمدة متاح للمالك والمشرف العام فقط' }, 403);
      }
      const id = String(body.id || '').trim();
      if (!id) return json({ ok: false, msg: 'معرّف السجل مطلوب' }, 400);

      const { data: existing } = await admin
        .from('curated_library_books')
        .select('id, class_id, turath_book_id, title')
        .eq('id', id)
        .maybeSingle();
      if (!existing) return json({ ok: false, msg: 'الكتاب غير موجود في قائمة الفرقة' }, 404);

      const { error } = await admin.from('curated_library_books').delete().eq('id', id);
      if (error) throw error;

      await writeAudit(admin, ctx, 'delete_curated_book', 'curated_library_book', id, {
        class_id: existing.class_id,
        turath_book_id: existing.turath_book_id,
        title: existing.title,
      });
      return json({ ok: true });
    }

    if (action === 'set_class_free_search') {
      if (!isAdmin(ctx)) {
        return json({ ok: false, msg: 'التحكم بالبحث الحر للفرق متاح للمالك والمشرف العام فقط' }, 403);
      }
      const classId = String(body.class_id || '').trim();
      const allowFreeSearch = Boolean(body.allow_free_search);
      if (!classId) return json({ ok: false, msg: 'معرّف الفرقة مطلوب' }, 400);

      const { data: updated, error } = await admin
        .from('classes')
        .update({ allow_free_search: allowFreeSearch })
        .eq('class_id', classId)
        .select('class_id, name, allow_free_search')
        .single();
      if (error) throw error;

      await writeAudit(admin, ctx, 'set_class_free_search', 'class', classId, {
        allow_free_search: allowFreeSearch,
      });
      return json({ ok: true, class: updated });
    }

    if (action === 'get_email_relay_status') {
      if (ctx.role !== 'owner') {
        return json({ ok: false, msg: 'فحص خدمة البريد متاح لمدير النظام فقط' }, 403);
      }
      return json({ ok: true, configured: isEmailRelayConfigured() });
    }

    if (action === 'test_email_relay') {
      if (ctx.role !== 'owner') {
        return json({ ok: false, msg: 'اختبار خدمة البريد متاح لمدير النظام فقط' }, 403);
      }
      const to = normalizeEmail(body.to);
      if (!isValidEmail(to)) {
        return json({ ok: false, msg: 'أدخل بريداً إلكترونياً صحيحاً للاختبار' }, 400);
      }
      const res = await sendEmail({
        to,
        subject: 'رسالة اختبار — خدمة البريد في أكاديمية ابن مسعود',
        text: 'السلام عليكم، هذه رسالة تجريبية تؤكد أن خدمة البريد التلقائي (Gmail Relay) في منصة أكاديمية ابن مسعود تعمل بنجاح.',
        html: '<div dir="rtl" style="font-family:Tahoma,Arial,sans-serif;padding:16px;background:#F6F3EC;color:#1F1B14;border-radius:12px;"><h2 style="color:#0F6B5C;margin-top:0;">أكاديمية ابن مسعود للعلوم الشرعية</h2><p>السلام عليكم، هذه رسالة تجريبية تؤكد أن خدمة البريد التلقائي (Gmail Relay) تعمل بنجاح.</p></div>',
      });
      await writeAudit(admin, ctx, 'test_email_relay', 'system', 'mail_relay', {
        to,
        sent: res.sent,
        reason: res.reason || null,
      });
      return json({
        ok: true,
        sent: res.sent,
        reason: res.reason || null,
        msg: res.sent ? 'تم إرسال الرسالة التجريبية بنجاح' : 'تعذّر إرسال الرسالة التجريبية',
      });
    }

    // -------------------------------------------------------------------------
    // 12) OWNER-ONLY IDEMPOTENT BULK SEEDING (used by scripts/seed-supabase.mjs)
    // -------------------------------------------------------------------------
    if (action === 'owner_seed_batch') {
      if (ctx.role !== 'owner') return json({ ok: false, msg: 'متاح لمدير النظام فقط' }, 403);
      const table = String(body.table || '');
      const rows = Array.isArray(body.rows) ? body.rows : [];
      const conflict = String(body.on_conflict || '');
      const allowedTables = new Set([
        'app_settings',
        'classes',
        'subjects',
        'sources',
        'lessons',
        'mind_maps',
        'diagrams',
        'questions',
        'staff_users',
        'staff_assignments',
        'students',
      ]);
      if (!allowedTables.has(table)) return json({ ok: false, msg: 'جدول غير مسموح' }, 400);
      if (rows.length === 0) return json({ ok: true, count: 0 });
      const opts = conflict ? { onConflict: conflict } : undefined;
      const { error } = await admin.from(table).upsert(rows, opts);
      if (error) throw error;
      return json({ ok: true, count: rows.length });
    }

    if (action === 'owner_seed_credentials') {
      if (ctx.role !== 'owner') return json({ ok: false, msg: 'متاح لمدير النظام فقط' }, 403);
      const creds = Array.isArray(body.credentials) ? body.credentials : [];
      for (const c of creds) {
        const salt = randomSalt();
        const pinHash = await hashPin(String(c.pin), salt);
        await admin.from('auth_credentials').upsert({
          account_type: c.account_type,
          account_key: String(c.account_key),
          pin_hash: pinHash,
          pin_salt: salt,
          updated_at: new Date().toISOString(),
        });
      }
      return json({ ok: true, count: creds.length });
    }

    return json({ ok: false, msg: 'إجراء غير معروف' }, 400);
  } catch (err) {
    console.error('staff-actions error:', err);
    return json({ ok: false, msg: err instanceof Error ? err.message : 'خطأ في الخادم' }, 500);
  }
});
