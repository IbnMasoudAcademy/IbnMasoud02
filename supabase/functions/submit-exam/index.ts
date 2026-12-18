import { createClient } from 'jsr:@supabase/supabase-js@2';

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

function splitPipes(val: string): string[] {
  return String(val || '')
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean);
}

function lisLen(arr: number[]): number {
  const t: number[] = [];
  for (const x of arr) {
    let lo = 0;
    let hi = t.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (t[m] < x) lo = m + 1;
      else hi = m;
    }
    t[lo] = x;
  }
  return t.length;
}

interface QuestionRow {
  id: string;
  subject_id: string;
  lesson_no: number;
  type: string;
  question: string;
  answer: string;
  correction: string;
  wrong_options: string;
  explanation: string;
  source_codes: string[];
  is_trap: boolean;
  is_exam_only: boolean;
  data_json: Record<string, unknown>;
}

// Exact V3.9 Server Scoring Algorithm (scoreItem_)
function scoreQuestion(q: QuestionRow, ans: unknown): number {
  if (!q || ans === null || ans === undefined || ans === '') return 0;

  if (q.type === 'tf') {
    const expected = q.answer === 'صح' || q.answer === 'true';
    const given =
      ans === true || ans === 'صح'
        ? true
        : ans === false || ans === 'خطأ'
        ? false
        : null;
    if (given === null) return 0;
    return given === expected ? 1 : 0;
  }

  if (q.type === 'mcq') {
    return String(ans).trim() === q.answer.trim() ? 1 : 0;
  }

  if (q.type === 'multi') {
    const expected = splitPipes(q.answer);
    const wrong = splitPipes(q.wrong_options);
    const picked = new Set(Array.isArray(ans) ? ans.map((x) => String(x).trim()) : []);
    if (expected.length === 0) return 0;
    const ok = expected.filter((x) => picked.has(x)).length;
    const bad = [...picked].filter((x) => !expected.includes(x)).length;
    return Math.max(0, ok / expected.length - bad / Math.max(1, wrong.length));
  }

  if (q.type === 'ord') {
    const expected = splitPipes(q.answer);
    const picked = Array.isArray(ans) ? ans.map((x) => String(x).trim()) : [];
    if (expected.length === 0) return 0;
    const indices = [...new Set(picked)].map((x) => expected.indexOf(x)).filter((i) => i >= 0);
    return lisLen(indices) / expected.length;
  }

  if (q.type === 'dia') {
    const data = q.data_json || {};
    const spots = Array.isArray(data.spots) ? (data.spots as { n: number; lab: string }[]) : [];
    const expectedName = String(data.name || q.answer || '');
    const v = (ans || {}) as { spots?: Record<string, string>; name?: string };
    const matchedSpots = spots.filter((s) => v.spots?.[String(s.n)] === s.lab).length;
    const nameMatch = v.name === expectedName ? 1 : 0;
    return (matchedSpots + nameMatch) / (spots.length + 1);
  }

  return 0;
}

function sanitizeQuestionForExam(q: QuestionRow) {
  const data = { ...(q.data_json || {}) } as Record<string, unknown>;
  if (q.type === 'dia' && Array.isArray(data.spots)) {
    // Send spot coordinates and shuffled label choices without revealing spot->label mapping
    const spots = data.spots as { n: number; x: number; y: number; lab: string }[];
    data.label_choices = [...new Set(spots.map((s) => s.lab))].sort(() => Math.random() - 0.5);
    data.spots = spots.map(({ n, x, y }) => ({ n, x, y }));
    const nameChoices = [String(data.name || ''), ...((data.name_d as string[]) || [])].filter(Boolean);
    data.name_choices = [...new Set(nameChoices)].sort(() => Math.random() - 0.5);
    delete data.name;
    delete data.name_d;
  }

  // Provide options list without exposing which is correct
  let options: string[] = [];
  if (q.type === 'mcq') {
    options = [q.answer, ...splitPipes(q.wrong_options)].filter(Boolean);
  } else if (q.type === 'multi') {
    options = [...splitPipes(q.answer), ...splitPipes(q.wrong_options)].filter(Boolean);
  } else if (q.type === 'ord') {
    options = splitPipes(q.answer);
  }

  return {
    id: q.id,
    subject_id: q.subject_id,
    lesson_no: q.lesson_no,
    type: q.type,
    question: q.question,
    options: [...new Set(options)].sort(() => Math.random() - 0.5),
    data_json: data,
    is_trap: q.is_trap,
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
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
    if (!jwt) return json({ ok: false, auth: true, msg: 'جلسة الدخول غير صالحة' }, 401);

    const { data: userData, error: userErr } = await admin.auth.getUser(jwt);
    if (userErr || !userData?.user) {
      return json({ ok: false, auth: true, msg: 'انتهت جلسة الدخول' }, 401);
    }

    const meta = (userData.user.app_metadata || {}) as Record<string, string>;
    const role = meta.role || '';
    const isStaff = ['owner', 'general_supervisor', 'class_supervisor', 'teacher', 'assistant'].includes(role);
    const isStudent = role === 'student';

    if (!isStaff && !isStudent) {
      return json({ ok: false, auth: true, msg: 'صلاحية غير معروفة' }, 403);
    }

    // Live active verification
    let seat = 0;
    let studentName = meta.name || 'الأستاذ';
    let studentClassId = meta.class_id || '';
    if (isStudent) {
      seat = Number(meta.seat || 0);
      const { data: st } = await admin
        .from('students')
        .select('seat, name, class_id, is_active')
        .eq('seat', seat)
        .maybeSingle();
      if (!st || !st.is_active) {
        return json({ ok: false, auth: true, msg: 'حسابك موقوف حالياً' }, 403);
      }
      studentName = st.name;
      studentClassId = st.class_id;
    } else {
      const { data: sf } = await admin
        .from('staff_users')
        .select('teacher_id, name, is_active')
        .eq('teacher_id', meta.teacher_id || '')
        .maybeSingle();
      if (!sf || !sf.is_active) {
        return json({ ok: false, auth: true, msg: 'حساب المعلم موقوف حالياً' }, 403);
      }
      seat = 0;
      studentName = `تجربة: ${sf.name}`;
    }

    const body = await req.json().catch(() => ({}));
    const action = String(body.action || '');

    // Signed URL helper for students (own exam-files or class message-media or course-assets)
    if (action === 'get_signed_url') {
      const bucket = String(body.bucket || '');
      const path = String(body.path || '');
      if (!path) return json({ ok: false, msg: 'المسار مطلوب' }, 400);
      if (isStudent) {
        const parts = path.split('/');
        if (bucket === 'exam-files' && parts[1] !== String(seat)) {
          return json({ ok: false, msg: 'لا يمكنك الوصول لملفات طالب آخر' }, 403);
        }
        if (bucket === 'message-media' && parts[0] !== studentClassId) {
          return json({ ok: false, msg: 'لا يمكنك الوصول لمرفقات فرقة أخرى' }, 403);
        }
        if (!['exam-files', 'message-media', 'course-assets'].includes(bucket)) {
          return json({ ok: false, msg: 'مجلد غير صالح' }, 400);
        }
      }
      const { data, error } = await admin.storage.from(bucket).createSignedUrl(path, 3600);
      if (error) throw error;
      return json({ ok: true, url: data.signedUrl });
    }

    const examId = String(body.exam_id || '');
    const isPreview = isStaff; // Staff always run exams in isolated preview mode (is_preview = true, seat = 0)

    const { data: exam } = await admin
      .from('exams')
      .select('*')
      .eq('id', examId)
      .eq('is_deleted', false)
      .maybeSingle();

    if (!exam) return json({ ok: false, msg: 'الامتحان غير موجود' }, 404);

    if (isStudent) {
      if (!exam.is_active || exam.class_id !== studentClassId) {
        return json({ ok: false, msg: 'هذا الامتحان غير متاح لفرقتك حالياً' }, 403);
      }
      if (exam.publish_at && new Date(exam.publish_at).getTime() > Date.now()) {
        return json({ ok: false, msg: 'لم يحن موعد نشر هذا الامتحان بعد' }, 403);
      }
    }

    const nowMs = Date.now();
    const deadlineMs = exam.deadline_at ? new Date(exam.deadline_at).getTime() : 0;

    // -------------------------------------------------------------------------
    // START EXAM (Idempotent, Server Clock)
    // -------------------------------------------------------------------------
    if (action === 'start') {
      const { data: existing } = await admin
        .from('exam_attempts')
        .select('*')
        .eq('exam_id', examId)
        .eq('seat', seat)
        .eq('is_preview', isPreview)
        .maybeSingle();

      if (existing && existing.status !== 'started') {
        return json({ ok: false, msg: 'لقد سلّمت هذا الامتحان مسبقاً (محاولة واحدة فقط)', attempt: existing });
      }

      if (!existing && deadlineMs && nowMs > deadlineMs && !isPreview) {
        return json({ ok: false, msg: 'انتهى موعد إغلاق الامتحان' });
      }

      let attempt = existing;
      if (!attempt) {
        const { data: created, error: createErr } = await admin
          .from('exam_attempts')
          .insert({
            exam_id: examId,
            seat,
            student_name: studentName,
            is_preview: isPreview,
            status: 'started',
            started_at: new Date(nowMs).toISOString(),
            max_score: exam.question_ids.length,
          })
          .select('*')
          .single();
        if (createErr) throw createErr;
        attempt = created;
      }

      const startMs = new Date(attempt.started_at).getTime();
      let endMs = exam.duration_min ? startMs + exam.duration_min * 60000 : 0;
      if (deadlineMs) endMs = endMs ? Math.min(endMs, deadlineMs) : deadlineMs;

      const { data: qRows } = await admin
        .from('questions')
        .select('id, subject_id, lesson_no, type, question, answer, correction, wrong_options, explanation, source_codes, is_trap, is_exam_only, data_json')
        .in('id', exam.question_ids);

      const byId = new Map((qRows || []).map((q) => [q.id, q as QuestionRow]));
      const orderedQuestions = exam.question_ids
        .map((id: string) => byId.get(id))
        .filter((q: QuestionRow | undefined): q is QuestionRow => Boolean(q))
        .map(sanitizeQuestionForExam);

      return json({
        ok: true,
        server_now: nowMs,
        end_at: endMs || null,
        attempt,
        questions: orderedQuestions,
      });
    }

    // -------------------------------------------------------------------------
    // SUBMIT EXAM (Server-side scoring, grace period, reveal policy)
    // -------------------------------------------------------------------------
    if (action === 'submit') {
      const { data: attempt } = await admin
        .from('exam_attempts')
        .select('*')
        .eq('exam_id', examId)
        .eq('seat', seat)
        .eq('is_preview', isPreview)
        .maybeSingle();

      if (!attempt) return json({ ok: false, msg: 'لم تبدأ هذا الامتحان بعد' }, 400);
      if (attempt.status !== 'started') {
        return json({ ok: false, msg: 'تم تسليم هذا الامتحان مسبقاً', attempt });
      }

      const { data: graceSetting } = await admin
        .from('app_settings')
        .select('value')
        .eq('key', 'exam_grace_sec')
        .maybeSingle();
      const graceSec = Number(graceSetting?.value || 90);

      const startMs = new Date(attempt.started_at).getTime();
      let endMs = exam.duration_min ? startMs + exam.duration_min * 60000 : 0;
      if (deadlineMs) endMs = endMs ? Math.min(endMs, deadlineMs) : deadlineMs;

      let isLate = false;
      if (endMs && !isPreview) {
        if (nowMs > endMs + 15 * 60000) {
          return json({ ok: false, msg: 'انتهى وقت التسليم المسموح به' });
        }
        if (nowMs > endMs + graceSec * 1000) {
          isLate = true;
        }
      }

      const answers = (body.answers || {}) as Record<string, unknown>;
      const { data: qRows } = await admin
        .from('questions')
        .select('id, subject_id, lesson_no, type, question, answer, correction, wrong_options, explanation, source_codes, is_trap, is_exam_only, data_json')
        .in('id', exam.question_ids);
      const byId = new Map((qRows || []).map((q) => [q.id, q as QuestionRow]));

      const details: number[] = [];
      let totalScore = 0;
      for (const qId of exam.question_ids) {
        const q = byId.get(qId);
        const s = q ? round2(scoreQuestion(q, answers[qId])) : 0;
        details.push(s);
        totalScore += s;
      }

      const maxScore = exam.question_ids.length || 1;
      const finalScore = round2(totalScore);
      const pct = round2((finalScore / maxScore) * 100);
      const mins = Math.max(1, Math.round((nowMs - startMs) / 60000));

      const { data: updated, error: updErr } = await admin
        .from('exam_attempts')
        .update({
          status: isLate ? 'submitted_late' : 'submitted',
          submitted_at: new Date(nowMs).toISOString(),
          score: finalScore,
          max_score: maxScore,
          pct,
          minutes: mins,
          is_late: isLate,
          details_json: details,
          answers_json: answers,
        })
        .eq('id', attempt.id)
        .select('*')
        .single();
      if (updErr) throw updErr;

      const reveal =
        isPreview ||
        exam.reveal_mode === 'now' ||
        (deadlineMs > 0 && nowMs >= deadlineMs);

      const reviewItems = reveal
        ? exam.question_ids
            .map((id: string) => byId.get(id))
            .filter(Boolean)
        : null;

      return json({
        ok: true,
        attempt: updated,
        reveal,
        review_items: reviewItems,
      });
    }

    // -------------------------------------------------------------------------
    // REVIEW EXAM (respects reveal_mode & deadline_at)
    // -------------------------------------------------------------------------
    if (action === 'review') {
      const { data: attempt } = await admin
        .from('exam_attempts')
        .select('*')
        .eq('exam_id', examId)
        .eq('seat', seat)
        .eq('is_preview', isPreview)
        .maybeSingle();

      if (!attempt && !isStaff) {
        return json({ ok: false, msg: 'لم تخض هذا الامتحان' }, 403);
      }

      const reveal =
        isStaff ||
        exam.reveal_mode === 'now' ||
        (deadlineMs > 0 && nowMs >= deadlineMs);

      if (!reveal) {
        return json({ ok: false, msg: 'سيظهر التصحيح النموذجي بعد انتهاء موعد إغلاق الامتحان' });
      }

      const { data: qRows } = await admin
        .from('questions')
        .select('id, subject_id, lesson_no, type, question, answer, correction, wrong_options, explanation, source_codes, is_trap, is_exam_only, data_json')
        .in('id', exam.question_ids);
      const byId = new Map((qRows || []).map((q) => [q.id, q as QuestionRow]));
      const ordered = exam.question_ids.map((id: string) => byId.get(id)).filter(Boolean);

      return json({ ok: true, attempt, review_items: ordered });
    }

    return json({ ok: false, msg: 'طلب غير معروف' }, 400);
  } catch (err) {
    console.error('submit-exam error:', err);
    return json({ ok: false, msg: err instanceof Error ? err.message : 'خطأ في الخادم' }, 500);
  }
});
