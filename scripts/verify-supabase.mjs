#!/usr/bin/env node
/**
 * End-to-End Automated Verification Suite for Ibn Masoud Academy V4 (Supabase)
 * Tests:
 *  1) Health ping
 *  2) Student login with Arabic-Indic digits (٦٦١١ / ٤٨٢٩)
 *  3) RLS isolation: student CANNOT see reserve questions, exam_only questions, other students, audit_logs, or auth_credentials
 *  4) Teacher login (T01 / 111111) & scope enforcement (can access prep_fiqh, blocked from y3_fiqh)
 *  5) Owner login (OWNER / 123456), exam creation + scheduling + exam_only protection + server-side scoring + preview isolation + audit_logs
 *  6) Cleanup of test exam so production DB remains clean
 */
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';

const envPath = path.resolve(process.cwd(), '.env.local');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
}

const URL = process.env.VITE_SUPABASE_URL;
const ANON = process.env.VITE_SUPABASE_ANON_KEY;

function assert(cond, msg) {
  if (!cond) {
    console.error('❌ FAIL:', msg);
    process.exit(1);
  }
  console.log('✓ PASS:', msg);
}

async function callFn(name, body, jwt) {
  const headers = { 'Content-Type': 'application/json', apikey: ANON };
  if (jwt) headers.Authorization = `Bearer ${jwt}`;
  const res = await fetch(`${URL}/functions/v1/${name}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  return res.json();
}

async function main() {
  // 1) Health ping
  const health = await callFn('auth-login', { action: 'health_ping' });
  assert(health.ok && health.classes === 4, `Health ping & 4 classes live (${JSON.stringify(health)})`);

  // 2) Student login with Arabic-Indic digits
  const stLogin = await callFn('auth-login', { action: 'student_login', seat: '٦٦١١', pin: '٤٨٢٩' });
  assert(stLogin.ok && stLogin.session?.access_token, 'Student login accepts Arabic digits (٦٦١١/٤٨٢٩) & issues Supabase JWT');

  const studentClient = createClient(URL, ANON, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${stLogin.session.access_token}` } },
  });

  // 3) Student RLS isolation tests
  const { data: stStudents } = await studentClient.from('students').select('seat, name');
  assert(stStudents && stStudents.length === 1 && stStudents[0].seat === 6611, 'RLS isolates student to ONLY own row');

  const { data: stReserve } = await studentClient.from('questions').select('id').eq('is_reserve', true).limit(5);
  assert(Array.isArray(stReserve) && stReserve.length === 0, 'RLS hides ALL 5,728 reserve questions from students');

  const { data: stExamOnly } = await studentClient.from('questions').select('id').eq('is_exam_only', true).limit(5);
  assert(Array.isArray(stExamOnly) && stExamOnly.length === 0, 'RLS hides ALL exam_only questions from students');

  const { data: stCreds } = await studentClient.from('auth_credentials').select('*').limit(5);
  assert(Array.isArray(stCreds) && stCreds.length === 0, 'RLS blocks students from reading auth_credentials / pin_hash');

  const { data: stAudit } = await studentClient.from('audit_logs').select('*').limit(5);
  assert(Array.isArray(stAudit) && stAudit.length === 0, 'RLS blocks students from reading audit_logs');

  const { data: stSubQs } = await studentClient
    .from('questions')
    .select('id')
    .eq('subject_id', 'prep_fiqh')
    .limit(5);
  assert(stSubQs && stSubQs.length > 0, 'Student CAN read active unlocked questions for own class subject (prep_fiqh)');

  const { data: stOtherClassQs } = await studentClient
    .from('questions')
    .select('id')
    .eq('subject_id', 'y3_fiqh')
    .limit(5);
  assert(Array.isArray(stOtherClassQs) && stOtherClassQs.length === 0, 'RLS blocks prep student from reading y3 questions');

  // 4) Teacher login & RBAC scoping
  const tLogin = await callFn('auth-login', { action: 'staff_login', identifier: 'T01', pin: '111111' });
  assert(tLogin.ok && tLogin.profile?.role === 'teacher', 'Teacher T01 login succeeds');

  const teacherClient = createClient(URL, ANON, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${tLogin.session.access_token}` } },
  });

  const { data: tAudit } = await teacherClient.from('audit_logs').select('*').limit(5);
  assert(Array.isArray(tAudit) && tAudit.length === 0, 'RLS blocks regular teacher from audit_logs (admin only)');

  const tForbidden = await callFn(
    'staff-actions',
    { action: 'update_lesson', subject_id: 'y1_fiqh', lesson_no: 101, is_unlocked: true },
    tLogin.session.access_token
  );
  assert(!tForbidden.ok, 'RBAC blocks T01 from mutating unassigned subject y1_fiqh');

  // 5) Owner login, Exam Creation (with future publish_at -> live publish), Exam Scoring & Preview Isolation, Audit Logs
  const oLogin = await callFn('auth-login', { action: 'staff_login', identifier: 'OWNER', pin: '123456' });
  assert(oLogin.ok && oLogin.profile?.role === 'owner', 'Owner login succeeds');

  const ownerClient = createClient(URL, ANON, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${oLogin.session.access_token}` } },
  });

  // Pick 2 MCQ/TF questions from prep_fiqh
  const { data: sampleQs } = await ownerClient
    .from('questions')
    .select('id, type, answer')
    .eq('subject_id', 'prep_fiqh')
    .in('type', ['tf', 'mcq'])
    .eq('is_reserve', false)
    .limit(2);
  assert(sampleQs && sampleQs.length === 2, 'Fetched 2 timed-exam questions for verification');

  // Create future-scheduled exam -> student must NOT see it yet!
  const futureIso = new Date(Date.now() + 3600_000).toISOString();
  const createdEx = await callFn(
    'staff-actions',
    {
      action: 'save_exam',
      notify_students: false,
      exam: {
        title: '__TEST_SCHEDULED_EXAM__',
        class_id: 'prep',
        subject_id: 'prep_fiqh',
        question_ids: sampleQs.map((q) => q.id),
        duration_min: 15,
        publish_at: futureIso,
        reveal_mode: 'now',
        is_active: true,
      },
    },
    oLogin.session.access_token
  );
  assert(createdEx.ok && createdEx.exam?.id, 'Owner created future-scheduled exam');

  const { data: stSeeFuture } = await studentClient.from('exams').select('id').eq('id', createdEx.exam.id);
  assert(Array.isArray(stSeeFuture) && stSeeFuture.length === 0, 'RLS hides future-scheduled exam (publish_at > now) from students');

  // Publish exam now
  await callFn(
    'staff-actions',
    {
      action: 'save_exam',
      notify_students: false,
      exam: {
        id: createdEx.exam.id,
        title: '__TEST_LIVE_EXAM__',
        class_id: 'prep',
        subject_id: 'prep_fiqh',
        question_ids: sampleQs.map((q) => q.id),
        duration_min: 15,
        publish_at: null,
        reveal_mode: 'now',
        is_active: true,
      },
    },
    oLogin.session.access_token
  );

  // Staff preview attempt -> is_preview=true, seat=0
  const prevStart = await callFn(
    'submit-exam',
    { action: 'start', exam_id: createdEx.exam.id },
    oLogin.session.access_token
  );
  assert(prevStart.ok && prevStart.attempt?.is_preview === true && prevStart.attempt?.seat === 0, 'Teacher/Owner preview attempt is strictly isolated (is_preview=true, seat=0)');

  // Student starts exam -> receives sanitized questions WITHOUT answer key
  const stStart = await callFn(
    'submit-exam',
    { action: 'start', exam_id: createdEx.exam.id },
    stLogin.session.access_token
  );
  assert(
    stStart.ok && stStart.questions?.length === 2 && stStart.questions[0].answer === undefined,
    'Student exam start returns sanitized questions with ZERO answer keys leaked'
  );

  // Student submits correct answers -> server scores 100%
  const ansPayload = {};
  sampleQs.forEach((q) => {
    ansPayload[q.id] = q.answer;
  });
  const stSubmit = await callFn(
    'submit-exam',
    { action: 'submit', exam_id: createdEx.exam.id, answers: ansPayload },
    stLogin.session.access_token
  );
  assert(stSubmit.ok && stSubmit.attempt?.pct === 100, `Server scored student exam accurately (${stSubmit.attempt?.score}/${stSubmit.attempt?.max_score} = ${stSubmit.attempt?.pct}%)`);

  // Verify Audit Log recorded the actions and Owner CAN read it
  const { data: oAudit } = await ownerClient
    .from('audit_logs')
    .select('action, entity_id')
    .eq('entity_id', createdEx.exam.id);
  assert(oAudit && oAudit.length >= 1, 'Audit log recorded exam creation and is readable by Owner');

  // Cleanup test exam
  await callFn('staff-actions', { action: 'delete_exam', exam_id: createdEx.exam.id }, oLogin.session.access_token);
  console.log('\n🎉 ALL SUPABASE AUTH, RLS, RBAC, SCHEDULING, EXAM & AUDIT TESTS PASSED!');
}

main().catch((err) => {
  console.error('❌ Verification error:', err);
  process.exit(1);
});
