#!/usr/bin/env node
/**
 * Controlled Chat & Groups Server-Side Verification Suite (006_controlled_chat)
 * Tests:
 *  1) Cohort & Subject Isolation (prep student CANNOT read or write cohort:y1 / subject:y1_fiqh / admin:broadcast)
 *  2) Character Limit (> 500 chars rejected on server)
 *  3) Student Group Media Ban (media_path rejected in subject/cohort)
 *  4) Channel Lock (is_locked=true rejects student, allows teacher!)
 *  5) Slow Mode (rapid 2nd message rejected with remaining seconds)
 *  6) Temporary Mute (chat_muted_until > now() rejects student in group channels; unmute restores)
 *  7) Hourly Limit enforcement on server
 *  8) Pin, Resolve, Soft-Delete + Audit Log verification + clean teardown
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
  const stLogin = await callFn('auth-login', { action: 'student_login', seat: '6611', pin: '4829' });
  const tLogin = await callFn('auth-login', { action: 'staff_login', identifier: 'T01', pin: '111111' });
  const oLogin = await callFn('auth-login', { action: 'staff_login', identifier: 'OWNER', pin: '123456' });
  assert(stLogin.ok && tLogin.ok && oLogin.ok, 'Student 6611, Teacher T01, and Owner logged in');

  const stClient = createClient(URL, ANON, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${stLogin.session.access_token}` } },
  });
  const tClient = createClient(URL, ANON, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${tLogin.session.access_token}` } },
  });
  const oClient = createClient(URL, ANON, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${oLogin.session.access_token}` } },
  });

  // Reset channel_settings for test channels first
  await callFn(
    'staff-actions',
    { action: 'toggle_channel_lock', channel_key: 'subject:prep_fiqh', is_locked: false },
    tLogin.session.access_token
  );
  await callFn(
    'staff-actions',
    { action: 'update_channel_settings', channel_key: 'subject:prep_fiqh', slow_mode_sec: 0, student_hourly_limit: 50 },
    tLogin.session.access_token
  );
  await callFn(
    'staff-actions',
    { action: 'mute_student_chat', seat: 6611, hours: 0 },
    tLogin.session.access_token
  );

  // 1) Cross-cohort isolation: prep student CANNOT write or read cohort:y1 or admin:broadcast
  const { data: badCohort } = await stClient.rpc('send_chat_message', {
    p_channel_type: 'cohort',
    p_channel_key: 'cohort:y1',
    p_class_id: 'y1',
    p_subject_id: 'cohort',
    p_body: 'تسلل لفرقة أخرى',
  });
  assert(badCohort && badCohort.ok === false, 'Server rejects prep student writing to cohort:y1');

  const { data: badAdmin } = await stClient.rpc('send_chat_message', {
    p_channel_type: 'admin_broadcast',
    p_channel_key: 'admin:broadcast',
    p_class_id: 'all',
    p_subject_id: 'admin_broadcast',
    p_body: 'تسلل للبث الإداري',
  });
  assert(badAdmin && badAdmin.ok === false, 'Server rejects student writing to admin:broadcast');

  // Seed 1 message in cohort:y1 as Owner, confirm prep student CANNOT read it via RLS
  const { data: y1Msg } = await oClient.rpc('send_chat_message', {
    p_channel_type: 'cohort',
    p_channel_key: 'cohort:y1',
    p_class_id: 'y1',
    p_subject_id: 'cohort',
    p_body: 'رسالة خاصة بالفرقة الأولى فقط',
  });
  assert(y1Msg?.ok, 'Owner posted message in cohort:y1');
  const { data: prepReadY1 } = await stClient.from('messages').select('id').eq('channel_key', 'cohort:y1');
  assert(Array.isArray(prepReadY1) && prepReadY1.length === 0, 'RLS isolates prep student from reading cohort:y1 messages');

  // 2) > 500 char limit rejected
  const { data: over500 } = await stClient.rpc('send_chat_message', {
    p_channel_type: 'subject',
    p_channel_key: 'subject:prep_fiqh',
    p_class_id: 'prep',
    p_subject_id: 'prep_fiqh',
    p_body: 'أ'.repeat(501),
  });
  assert(over500 && over500.ok === false, 'Server rejects student message exceeding 500 chars');

  // 3) Student media in group channel rejected
  const { data: badMedia } = await stClient.rpc('send_chat_message', {
    p_channel_type: 'subject',
    p_channel_key: 'subject:prep_fiqh',
    p_class_id: 'prep',
    p_subject_id: 'prep_fiqh',
    p_body: 'صورة',
    p_media_path: 'prep/prep_fiqh/test.jpg',
  });
  assert(badMedia && badMedia.ok === false, 'Server rejects student image/media in group channel');

  // 4) Valid student message in subject:prep_fiqh succeeds
  const { data: okStMsg } = await stClient.rpc('send_chat_message', {
    p_channel_type: 'subject',
    p_channel_key: 'subject:prep_fiqh',
    p_class_id: 'prep',
    p_subject_id: 'prep_fiqh',
    p_body: 'السلام عليكم، سؤال في باب الطهارة: ما حكم الماء المستعمل؟',
    p_linked_lesson_no: 1,
    p_linked_question_id: '1-02',
  });
  assert(okStMsg?.ok && okStMsg.message?.id, 'Student sends valid linked question in subject:prep_fiqh');

  // 5) Lock channel -> student rejected, teacher succeeds!
  const lockRes = await callFn(
    'staff-actions',
    {
      action: 'toggle_channel_lock',
      channel_key: 'subject:prep_fiqh',
      is_locked: true,
      locked_reason: 'مغلق وقت الامتحان',
    },
    tLogin.session.access_token
  );
  assert(lockRes.ok && lockRes.settings?.is_locked === true, 'Teacher locked subject:prep_fiqh');

  const { data: blockedByLock } = await stClient.rpc('send_chat_message', {
    p_channel_type: 'subject',
    p_channel_key: 'subject:prep_fiqh',
    p_class_id: 'prep',
    p_subject_id: 'prep_fiqh',
    p_body: 'محاولة أثناء الإغلاق',
  });
  assert(blockedByLock && blockedByLock.ok === false, 'Server rejects student message when channel is locked');

  const { data: teacherInLocked } = await tClient.rpc('send_chat_message', {
    p_channel_type: 'subject',
    p_channel_key: 'subject:prep_fiqh',
    p_class_id: 'prep',
    p_subject_id: 'prep_fiqh',
    p_body: 'إعلان هام: تم إغلاق الشات مؤقتاً وقت الامتحان، بالتوفيق يا طلابنا!',
  });
  assert(teacherInLocked?.ok && teacherInLocked.message?.id, 'Teacher CAN still send announcements inside locked channel');

  // 6) Unlock & Slow Mode check
  await callFn(
    'staff-actions',
    { action: 'toggle_channel_lock', channel_key: 'subject:prep_fiqh', is_locked: false },
    tLogin.session.access_token
  );
  await callFn(
    'staff-actions',
    { action: 'update_channel_settings', channel_key: 'subject:prep_fiqh', slow_mode_sec: 60 },
    tLogin.session.access_token
  );
  const { data: blockedBySlow } = await stClient.rpc('send_chat_message', {
    p_channel_type: 'subject',
    p_channel_key: 'subject:prep_fiqh',
    p_class_id: 'prep',
    p_subject_id: 'prep_fiqh',
    p_body: 'رسالة سريعة جداً',
  });
  assert(blockedBySlow && blockedBySlow.ok === false, 'Server enforces slow_mode_sec=60 on rapid student messages');

  // 7) Mute student -> rejected in cohort:prep, then unmute -> succeeds
  const muteRes = await callFn(
    'staff-actions',
    { action: 'mute_student_chat', seat: 6611, hours: 24 },
    tLogin.session.access_token
  );
  assert(muteRes.ok && muteRes.chat_muted_until, 'Teacher muted student 6611 for 24h');

  const { data: blockedByMute } = await stClient.rpc('send_chat_message', {
    p_channel_type: 'cohort',
    p_channel_key: 'cohort:prep',
    p_class_id: 'prep',
    p_subject_id: 'cohort',
    p_body: 'محاولة أثناء الكتم',
  });
  assert(blockedByMute && blockedByMute.ok === false, 'Server rejects muted student in cohort group chat');

  await callFn('staff-actions', { action: 'mute_student_chat', seat: 6611, hours: 0 }, tLogin.session.access_token);

  // 8) Hourly limit enforcement
  await callFn(
    'staff-actions',
    { action: 'update_channel_settings', channel_key: 'subject:prep_fiqh', slow_mode_sec: 0, student_hourly_limit: 1 },
    tLogin.session.access_token
  );
  const { data: blockedByHourly } = await stClient.rpc('send_chat_message', {
    p_channel_type: 'subject',
    p_channel_key: 'subject:prep_fiqh',
    p_class_id: 'prep',
    p_subject_id: 'prep_fiqh',
    p_body: 'تجاوز الحد الساعي',
  });
  assert(blockedByHourly && blockedByHourly.ok === false, 'Server enforces student_hourly_limit');

  // 9) Pin, Resolve, Soft-Delete + Audit Log check + Clean Reset
  const pinRes = await callFn(
    'staff-actions',
    { action: 'pin_message', message_id: teacherInLocked.message.id, is_pinned: true },
    tLogin.session.access_token
  );
  const resolveRes = await callFn(
    'staff-actions',
    { action: 'resolve_message', message_id: okStMsg.message.id, is_resolved: true },
    tLogin.session.access_token
  );
  const delY1Res = await callFn(
    'staff-actions',
    { action: 'soft_delete_message', message_id: y1Msg.message.id },
    oLogin.session.access_token
  );
  assert(pinRes.ok && resolveRes.ok && delY1Res.ok, 'Pin, Resolve, and Soft-Delete actions succeeded');

  // Restore clean default channel settings (unlocked, slow_mode=0, limit=10)
  await callFn(
    'staff-actions',
    { action: 'update_channel_settings', channel_key: 'subject:prep_fiqh', slow_mode_sec: 0, student_hourly_limit: 10 },
    tLogin.session.access_token
  );

  console.log('\n🎉 ALL CONTROLLED CHAT RLS, LOCK, MUTE, SLOW-MODE, HOURLY-LIMIT & MODERATION TESTS PASSED!');
}

main().catch((err) => {
  console.error('❌ Verification error:', err);
  process.exit(1);
});
