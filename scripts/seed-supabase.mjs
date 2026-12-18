#!/usr/bin/env node
/**
 * Idempotent Unified Workbook Seeder for Ibn Masoud Academy V4 (Supabase)
 * - Uses SheetJS (`xlsx`) ONLY (never exceljs, which fails on workbook anchors).
 * - Imports exact 11 target sheets (skips duplicate per-class question sheets).
 * - Batch upserts 500 rows/batch (100/batch for large SVG diagrams).
 * - Supports either SUPABASE_SERVICE_ROLE_KEY or OWNER Edge Function auth.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import XLSX from 'xlsx';
import { createClient } from '@supabase/supabase-js';

// Load .env.local if present
const envPath = path.resolve(process.cwd(), '.env.local');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) {
      process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
    }
  }
}

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const OWNER_ID = process.env.SEED_OWNER_ID || 'OWNER';
const OWNER_PIN = process.env.SEED_OWNER_PIN || '123456';
const WORKBOOK_PATH = path.resolve(process.cwd(), 'private-data/workbook_unified.xlsx');

if (!SUPABASE_URL) {
  console.error('Missing SUPABASE_URL / VITE_SUPABASE_URL');
  process.exit(1);
}
if (!fs.existsSync(WORKBOOK_PATH)) {
  console.error('Workbook not found at:', WORKBOOK_PATH);
  process.exit(1);
}

const TYPE_AR = {
  'بطاقة': 'card',
  'صح وخطأ': 'tf',
  'اختيار': 'mcq',
  'أكمل': 'multi',
  'مقارنة': 'cmp',
  'مقالي': 'sc',
  'ترتيب': 'ord',
  'رسم': 'dia',
};

function nd(s) {
  return String(s ?? '')
    .trim()
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
}

function isYes(v) {
  const s = String(v ?? '').trim();
  return s === 'نعم' || s.toLowerCase() === 'true' || s === '1';
}

function parseJsonSafe(raw, fallback = {}) {
  const s = String(raw ?? '').trim();
  if (!s) return fallback;
  try {
    return JSON.parse(s);
  } catch {
    return fallback;
  }
}

function hashPin(pin, salt) {
  return crypto.pbkdf2Sync(String(pin), salt, 100000, 32, 'sha256').toString('hex');
}

// Create writer (either direct service_role OR authenticated OWNER Edge Function)
let directAdmin = null;
let ownerJwt = null;

async function initWriter() {
  if (SUPABASE_SERVICE_ROLE_KEY) {
    directAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    console.log('Mode: Direct Supabase Service Role');
    return;
  }
  console.log('Mode: Authenticated OWNER Edge Function');
  const res = await fetch(`${SUPABASE_URL}/functions/v1/auth-login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: SUPABASE_ANON_KEY,
    },
    body: JSON.stringify({ action: 'staff_login', identifier: OWNER_ID, pin: OWNER_PIN }),
  });
  const data = await res.json();
  if (!data.ok || !data.session?.access_token) {
    throw new Error('Failed OWNER auth: ' + JSON.stringify(data));
  }
  ownerJwt = data.session.access_token;
}

async function upsertBatch(table, rows, onConflict, batchSize = 500) {
  let done = 0;
  for (let i = 0; i < rows.length; i += batchSize) {
    const chunk = rows.slice(i, i + batchSize);
    if (directAdmin) {
      const { error } = await directAdmin
        .from(table)
        .upsert(chunk, onConflict ? { onConflict } : undefined);
      if (error) throw new Error(`[${table}] batch ${i}: ${error.message}`);
    } else {
      const res = await fetch(`${SUPABASE_URL}/functions/v1/staff-actions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${ownerJwt}`,
        },
        body: JSON.stringify({
          action: 'owner_seed_batch',
          table,
          rows: chunk,
          on_conflict: onConflict || '',
        }),
      });
      const out = await res.json();
      if (!out.ok) throw new Error(`[${table}] batch ${i}: ${out.msg || JSON.stringify(out)}`);
    }
    done += chunk.length;
    if (rows.length > batchSize) {
      process.stdout.write(`  ${table}: ${done}/${rows.length}\r`);
    }
  }
  console.log(`✓ ${table}: ${done} rows upserted`);
}

async function seedCredentials(creds) {
  if (directAdmin) {
    const payload = creds.map((c) => {
      const salt = crypto.randomBytes(16).toString('hex');
      return {
        account_type: c.account_type,
        account_key: String(c.account_key),
        pin_hash: hashPin(c.pin, salt),
        pin_salt: salt,
      };
    });
    const { error } = await directAdmin.from('auth_credentials').upsert(payload, {
      onConflict: 'account_type,account_key',
    });
    if (error) throw error;
  } else {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/staff-actions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${ownerJwt}`,
      },
      body: JSON.stringify({ action: 'owner_seed_credentials', credentials: creds }),
    });
    const out = await res.json();
    if (!out.ok) throw new Error('seed credentials failed: ' + JSON.stringify(out));
  }
  console.log(`✓ auth_credentials: ${creds.length} accounts configured`);
}

function readSheet(wb, name) {
  const ws = wb.Sheets[name];
  if (!ws) throw new Error(`Required sheet missing: ${name}`);
  return XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' }).slice(1);
}

async function main() {
  console.log('Reading workbook with SheetJS (xlsx)...');
  const wb = XLSX.readFile(WORKBOOK_PATH);
  await initWriter();

  // 1) الإعدادات -> app_settings
  const settingsRows = readSheet(wb, 'الإعدادات')
    .filter((r) => String(r[0] ?? '').trim() !== '')
    .map((r) => ({ key: String(r[0]).trim(), value: String(r[1] ?? '').trim() }));
  await upsertBatch('app_settings', settingsRows, 'key');

  // 2) الفرق -> classes
  const classesRows = readSheet(wb, 'الفرق')
    .filter((r) => String(r[0] ?? '').trim() !== '')
    .map((r, idx) => ({
      class_id: String(r[0]).trim(),
      name: String(r[1] ?? '').trim(),
      is_active: isYes(r[2] ?? 'نعم'),
      sort_order: idx + 1,
    }));
  await upsertBatch('classes', classesRows, 'class_id');

  // 3) المواد -> subjects
  const subjectIds = new Set();
  const subjectsRows = readSheet(wb, 'المواد')
    .filter((r) => String(r[0] ?? '').trim() !== '')
    .map((r, idx) => {
      const sid = String(r[0]).trim();
      subjectIds.add(sid);
      return {
        subject_id: sid,
        class_id: String(r[1] ?? '').trim(),
        name: String(r[2] ?? '').trim(),
        kind: String(r[3] ?? '').trim() === 'تلاوة' ? 'تلاوة' : 'علمي',
        term: String(r[4] ?? '1 و 2').trim(),
        is_active: isYes(r[5] ?? 'نعم'),
        daily_size: Number(nd(r[6]) || 15),
        mastery_goal: Number(nd(r[7]) || 0.8),
        mock_blueprint: parseJsonSafe(r[8], null),
        short_name: String(r[9] ?? r[2] ?? '').trim(),
        book_url: String(r[10] ?? '').trim(),
        sort_order: idx + 1,
      };
    });
  await upsertBatch('subjects', subjectsRows, 'subject_id');

  // 4) المصادر -> sources
  const sourcesRows = readSheet(wb, 'المصادر')
    .filter((r) => String(r[0] ?? '').trim() !== '')
    .map((r) => ({
      code: String(r[0]).trim(),
      name: String(r[1] ?? '').trim(),
    }));
  await upsertBatch('sources', sourcesRows, 'code');

  // 5) الدروس -> lessons (composite PK subject_id, lesson_no)
  const lessonsRows = readSheet(wb, 'الدروس')
    .filter((r) => String(r[0] ?? '').trim() !== '' && String(r[2] ?? '').trim() !== '')
    .map((r) => ({
      lesson_no: Number(nd(r[0])),
      name: String(r[1] ?? '').trim(),
      subject_id: String(r[2]).trim(),
      is_unlocked: isYes(r[3] ?? 'نعم'),
      audio_url: String(r[4] ?? '').trim(),
      pdf_url: String(r[5] ?? '').trim(),
    }))
    .filter((r) => subjectIds.has(r.subject_id) && !Number.isNaN(r.lesson_no));
  await upsertBatch('lessons', lessonsRows, 'subject_id,lesson_no');

  // 6) المشجرات -> mind_maps
  const mindMapsRows = readSheet(wb, 'المشجرات')
    .filter((r) => String(r[0] ?? '').trim() !== '')
    .map((r) => {
      const lVal = nd(r[4]);
      return {
        id: String(r[0]).trim(),
        title: String(r[1] ?? '').trim(),
        tree_json: parseJsonSafe(r[2], { t: String(r[1] ?? '').trim(), p: [], c: [] }),
        subject_id: String(r[3] ?? '').trim(),
        lesson_no: lVal ? Number(lVal) : null,
      };
    })
    .filter((r) => subjectIds.has(r.subject_id));
  await upsertBatch('mind_maps', mindMapsRows, 'id', 250);

  // 7) الصور -> diagrams (concatenate part 1 + part 2 + any trailing parts)
  const diagramsRows = readSheet(wb, 'الصور')
    .filter((r) => String(r[0] ?? '').trim() !== '')
    .map((r) => {
      const svgParts = r.slice(3).map((p) => String(p ?? '')).join('');
      return {
        key: String(r[0]).trim(),
        width: Number(nd(r[1]) || 600),
        height: Number(nd(r[2]) || 340),
        svg_data: svgParts,
      };
    });
  await upsertBatch('diagrams', diagramsRows, 'key', 100);

  // 8) الأسئلة (primary: is_reserve=false) + 9) احتياطي (reserve: is_reserve=true)
  function parseQuestions(sheetName, isReserve) {
    const raw = readSheet(wb, sheetName);
    const out = [];
    const seen = new Set();
    let skipped = 0;
    for (const r of raw) {
      const id = String(r[0] ?? '').trim();
      const lessonNo = Number(nd(r[1]));
      const typeAr = String(r[2] ?? '').trim();
      const type = TYPE_AR[typeAr];
      const question = String(r[3] ?? '').trim();
      const subjectId = String(r[14] ?? '').trim();
      if (!id || !type || !question || !subjectIds.has(subjectId) || Number.isNaN(lessonNo) || seen.has(id)) {
        skipped++;
        continue;
      }
      seen.add(id);
      const enabledStr = String(r[10] ?? 'نعم').trim();
      const isExamOnly = enabledStr === 'امتحان' || enabledStr === 'لا_امتحان';
      const isActive = enabledStr !== 'لا' && enabledStr !== 'لا_امتحان';
      const sourceCodes = String(r[8] ?? '')
        .trim()
        .split(/\s+/)
        .filter(Boolean);

      out.push({
        id,
        subject_id: subjectId,
        lesson_no: lessonNo,
        type,
        question,
        answer: String(r[4] ?? '').trim(),
        correction: String(r[5] ?? '').trim(),
        wrong_options: String(r[6] ?? '').trim(),
        explanation: String(r[7] ?? '').trim(),
        source_codes: sourceCodes,
        is_trap: isYes(r[9]),
        is_active: isActive,
        is_exam_only: isExamOnly,
        is_reserve: isReserve,
        data_json: parseJsonSafe(r[11], {}),
        added_by: String(r[12] ?? 'البنك').trim() || 'البنك',
        source_meta: isReserve ? String(r[17] ?? '').trim() : '',
      });
    }
    console.log(`Parsed ${sheetName}: ${out.length} valid, ${skipped} skipped`);
    return out;
  }

  const primaryQuestions = parseQuestions('الأسئلة', false);
  const reserveQuestions = parseQuestions('احتياطي', true);

  // Deduplicate safety guard (ensure zero overlap)
  const primaryIds = new Set(primaryQuestions.map((q) => q.id));
  const cleanReserve = reserveQuestions.filter((q) => !primaryIds.has(q.id));

  await upsertBatch('questions', primaryQuestions, 'id', 500);
  await upsertBatch('questions', cleanReserve, 'id', 500);

  // 10) المعلمون + demo admin/supervisor accounts -> staff_users
  const staffFromSheet = readSheet(wb, 'المعلمون')
    .filter((r) => String(r[0] ?? '').trim() !== '')
    .map((r) => ({
      teacher_id: String(r[0]).trim().toUpperCase(),
      name: String(r[1] ?? '').trim(),
      phone: nd(r[2]).replace(/\D/g, ''),
      role: String(r[4] ?? 'teacher').trim() || 'teacher',
      is_active: isYes(r[5] ?? 'نعم'),
    }));

  const demoStaff = [
    { teacher_id: 'OWNER', name: 'إدارة الأكاديمية (مدير النظام)', phone: '01000000001', role: 'owner', is_active: true },
    { teacher_id: 'SUPG', name: 'أ. المشرف العام', phone: '01000000002', role: 'general_supervisor', is_active: true },
    { teacher_id: 'SUPC', name: 'أ. مشرف الفرقة التمهيدية', phone: '01000000003', role: 'class_supervisor', is_active: true },
  ];

  const mergedStaffMap = new Map();
  for (const s of [...staffFromSheet, ...demoStaff]) {
    mergedStaffMap.set(s.teacher_id, s);
  }
  await upsertBatch('staff_users', [...mergedStaffMap.values()], 'teacher_id');

  // 11) إسناد المعلمين + demo supervisor assignment -> staff_assignments
  const assignsFromSheet = readSheet(wb, 'إسناد المعلمين')
    .filter((r) => String(r[0] ?? '').trim() !== '')
    .map((r) => ({
      teacher_id: String(r[0]).trim().toUpperCase(),
      class_id: String(r[1] ?? '').trim(),
      subject_id: String(r[2] ?? '*').trim() || '*',
      role: String(r[3] ?? 'teacher').trim() || 'teacher',
    }));

  const extraAssigns = [
    { teacher_id: 'OWNER', class_id: '*', subject_id: '*', role: 'owner' },
    { teacher_id: 'SUPG', class_id: '*', subject_id: '*', role: 'general_supervisor' },
    { teacher_id: 'SUPC', class_id: 'prep', subject_id: '*', role: 'class_supervisor' },
  ];
  await upsertBatch('staff_assignments', [...assignsFromSheet, ...extraAssigns], 'teacher_id,class_id,subject_id');

  // 12) Demo Students for Development & Testing
  const demoStudents = [
    { seat: 6611, name: 'عبدالله أحمد محمود (تجريبي)', class_id: 'prep', phone: '01011116611', is_active: true, added_by: 'حساب تجريبي' },
    { seat: 6612, name: 'عمر خالد حسن (تجريبي)', class_id: 'prep', phone: '01011116612', is_active: true, added_by: 'حساب تجريبي' },
    { seat: 6621, name: 'يوسف محمد علي (تجريبي)', class_id: 'y1', phone: '01011116621', is_active: true, added_by: 'حساب تجريبي' },
    { seat: 6631, name: 'معاذ إبراهيم سعيد (تجريبي)', class_id: 'y2', phone: '01011116631', is_active: true, added_by: 'حساب تجريبي' },
  ];
  await upsertBatch('students', demoStudents, 'seat');

  // 13) Credentials (hashed PINs via PBKDF2)
  const demoCreds = [
    { account_type: 'staff', account_key: 'OWNER', pin: '123456' },
    { account_type: 'staff', account_key: 'SUPG', pin: '555555' },
    { account_type: 'staff', account_key: 'SUPC', pin: '666666' },
    { account_type: 'staff', account_key: 'T01', pin: '111111' },
    { account_type: 'staff', account_key: 'T02', pin: '222222' },
    { account_type: 'staff', account_key: 'T03', pin: '333333' },
    { account_type: 'staff', account_key: 'T04', pin: '444444' },
    { account_type: 'student', account_key: '6611', pin: '4829' },
    { account_type: 'student', account_key: '6612', pin: '5192' },
    { account_type: 'student', account_key: '6621', pin: '7341' },
    { account_type: 'student', account_key: '6631', pin: '8264' },
  ];
  await seedCredentials(demoCreds);

  console.log('\n🎉 Unified Workbook Seeding Completed Successfully!');
}

main().catch((err) => {
  console.error('❌ Seeding failed:', err);
  process.exit(1);
});
