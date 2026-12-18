#!/usr/bin/env node
/**
 * Ibn Masoud Academy (V3.9) — Hybrid Content Validator, Static JSON & Workbook Builder
 * Extracts all 1,199 verified items from banks/*.xlsx (zero invented content),
 * validates every item against Technical-Spec-Institute-V3.9.md Section 6,
 * writes content/lessons/L01.json..L22.json, content/trees.json, content/images.json,
 * content/subjects/{subject_id}.json, content/manifest.json, and content/out/workbook.xlsx.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const BANKS_DIR = path.join(ROOT, 'banks');
const LESSONS_DIR = path.join(__dirname, 'lessons');
const SUBJECTS_DIR = path.join(__dirname, 'subjects');
const OUT_DIR = path.join(__dirname, 'out');
const OUT_XLSX = path.join(OUT_DIR, 'workbook.xlsx');

const TYPE_AR_TO_EN = {
  'صح وخطأ': 'tf', 'اختيار': 'mcq', 'أكمل': 'multi', 'بطاقة': 'card',
  'مقارنة': 'cmp', 'رسم': 'dia', 'ترتيب': 'ord', 'مقالي': 'sc'
};
const TYPE_EN_TO_AR = Object.fromEntries(Object.entries(TYPE_AR_TO_EN).map(([k, v]) => [v, k]));

const SUBJ_NAME_TO_ID = {
  'الفقه': 'prep_fiqh',
  'العقيدة': 'prep_aqeedah'
};

const DEFAULT_BLUEPRINT = {
  total: 20,
  minutes: 120,
  sections: [
    { key: 'q1', title: 'السؤال الأول: صح أو خطأ مع التصويب', parts: [{ type: 'tf', count: 10, marks: 5 }] },
    { key: 'q2', title: 'السؤال الثاني: أكمل', parts: [{ type: 'multi', count: 10, marks: 5 }] },
    { key: 'q3', title: 'السؤال الثالث', parts: [{ type: 'cmp', count: 3, marks: 3 }, { type: 'dia', count: 1, marks: 2 }] },
    { key: 'q4', title: 'السؤال الرابع: مقالي', parts: [{ type: 'sc', count: 1, marks: 5 }] }
  ]
};

const SETTINGS = [
  ['course_name', 'أكاديمية ابن مسعود للعلوم الشرعية'],
  ['course_code', 'IMS'],
  ['app_title', 'أكاديمية ابن مسعود'],
  ['teacher_name', 'أستاذ المادة'],
  ['signature', 'إدارة أكاديمية ابن مسعود للعلوم الشرعية'],
  ['app_url', ''],
  ['wa_group_url', ''],
  ['admin_wa_phone', ''],
  ['show_leaderboard', 'نعم'],
  ['first_seat', '1001'],
  ['pin_length', '4'],
  ['token_days', '30'],
  ['daily_size', '15'],
  ['mastery_goal', '0.8'],
  ['stale_days', '7'],
  ['remind_idle_days', '3'],
  ['poll_seconds', '60'],
  ['exam_grace_sec', '90'],
  ['home_figure', 'peaks'],
  ['mock_blueprint', JSON.stringify(DEFAULT_BLUEPRINT)],
  ['guide_student_url', ''],
  ['guide_teacher_url', ''],
  ['guide_supervisor_url', '']
];

const SEED_CLASSES = [
  ['prep', 'الفرقة التمهيدية', 'نعم']
];

// No phones or PINs are ever committed to Git (Section 3 & 12 S1/S5)
const SEED_TEACHERS = [
  ['T01', 'د. محمد القاضي', '', '', 'teacher', 'نعم'],
  ['T02', 'د. عمر مصطفى', '', '', 'teacher', 'نعم'],
  ['T03', 'د. هشام فاروق', '', '', 'teacher', 'نعم'],
  ['T04', 'الشيخ عبيد عبدالمنعم', '', '', 'teacher', 'نعم']
];

const SEED_SUBJECTS = [
  ['prep_fiqh', 'prep', 'الفقه الميسر', 'علمي', '1 و 2', 'نعم', 15, 0.8, JSON.stringify(DEFAULT_BLUEPRINT), 'الفقه', ''],
  ['prep_aqeedah', 'prep', 'اختصار شرح المنة في العقيدة', 'علمي', '1 و 2', 'نعم', 15, 0.8, JSON.stringify(DEFAULT_BLUEPRINT), 'العقيدة', ''],
  ['prep_qadaya', 'prep', 'قضية السلفية قواعد وأصول', 'علمي', '1 و 2', 'نعم', 15, 0.8, '', 'السلفية', ''],
  ['prep_tazkiyah', 'prep', 'تزكية النفوس (د. أحمد فريد)', 'علمي', '1', 'نعم', 15, 0.8, '', 'التزكية', ''],
  ['prep_nawawi', 'prep', 'الأربعون النووية', 'علمي', '2', 'لا', 15, 0.8, '', 'الأربعون', ''],
  ['prep_tilawah', 'prep', 'تصحيح التلاوة والقرآن', 'تلاوة', '1 و 2', 'نعم', 10, 0.8, '', 'التلاوة', '']
];

const SEED_ASSIGNMENTS = [
  ['T01', 'prep', 'prep_fiqh', 'teacher'],
  ['T02', 'prep', 'prep_aqeedah', 'teacher'],
  ['T01', 'prep', 'prep_qadaya', 'teacher'],
  ['T03', 'prep', 'prep_tazkiyah', 'teacher'],
  ['T03', 'prep', 'prep_nawawi', 'teacher'],
  ['T04', 'prep', 'prep_tilawah', 'teacher']
];

function cellText(v) {
  if (v == null) return '';
  if (typeof v === 'object') {
    if (v.richText) return v.richText.map(r => r.text).join('');
    if (v.text) return String(v.text);
    if (v.result != null) return String(v.result);
  }
  return String(v);
}

function splitPipe(s) {
  return String(s || '').split('|').map(x => x.trim()).filter(Boolean);
}

function rowToItem(row, lessonSubjMap, seenIds, rowLabel) {
  const id = cellText(row[0]).trim();
  const enabled = cellText(row[10]).trim() || 'نعم';
  if (!id || enabled === 'لا' || enabled === 'لا_امتحان') return { skip: true };
  if (seenIds.has(id)) return { err: `${rowLabel} (${id}): المعرف مكرر` };
  seenIds.add(id);

  const l = parseInt(cellText(row[1]).trim(), 10);
  if (!Number.isFinite(l) || !lessonSubjMap[l]) return { err: `${rowLabel} (${id}): رقم الدرس غير صحيح` };

  const typeAr = cellText(row[2]).trim();
  const t = TYPE_AR_TO_EN[typeAr];
  if (!t) return { err: `${rowLabel} (${id}): نوع السؤال غير معروف (${typeAr})` };

  const q = cellText(row[3]).trim();
  if (!q) return { err: `${rowLabel} (${id}): نص السؤال فارغ` };

  const ansRaw = cellText(row[4]).trim();
  const corrRaw = cellText(row[5]).trim();
  const wrongRaw = cellText(row[6]).trim();
  const expRaw = cellText(row[7]).trim();
  const srcRaw = cellText(row[8]).trim();
  const trapRaw = cellText(row[9]).trim();
  const dataRaw = cellText(row[11]).trim();
  const addedBy = cellText(row[12]).trim() || 'البنك';

  let data = {};
  if (dataRaw) {
    try { data = JSON.parse(dataRaw); }
    catch { return { err: `${rowLabel} (${id}): JSON غير صالح في عمود بيانات` }; }
  }

  const item = {
    id,
    l,
    t,
    q,
    s: srcRaw ? srcRaw.split(/\s+/).filter(Boolean) : []
  };
  if (trapRaw === 'نعم') item.trap = true;

  if (t === 'tf') {
    if (ansRaw !== 'صح' && ansRaw !== 'خطأ') return { err: `${rowLabel} (${id}): إجابة صح وخطأ يجب أن تكون صح أو خطأ` };
    item.a = ansRaw === 'صح';
    if (!item.a) {
      const d = splitPipe(wrongRaw);
      if (!corrRaw || d.length < 2) return { err: `${rowLabel} (${id}): العبارة الخاطئة تحتاج تصويبًا وبديلين خاطئين على الأقل` };
      item.c = corrRaw;
      item.d = d;
    }
    if (expRaw) item.e = expRaw;
  } else if (t === 'mcq') {
    const d = splitPipe(wrongRaw);
    if (!ansRaw || d.length < 2) return { err: `${rowLabel} (${id}): سؤال الاختيار يحتاج إجابة وبديلين خاطئين على الأقل` };
    item.a = ansRaw;
    item.d = d;
    if (data.img) item.img = data.img;
    if (expRaw) item.e = expRaw;
  } else if (t === 'multi') {
    const a = splitPipe(ansRaw);
    const d = splitPipe(wrongRaw);
    if (a.length < 1 || d.length < 1) return { err: `${rowLabel} (${id}): سؤال أكمل يحتاج إجابة صحيحة وبديلًا خاطئًا على الأقل` };
    item.a = a;
    item.d = d;
    if (expRaw) item.e = expRaw;
  } else if (t === 'card') {
    if (!ansRaw) return { err: `${rowLabel} (${id}): البطاقة تحتاج إجابة` };
    item.a = ansRaw;
    item.k = data.k || 'فكرة';
    if (Array.isArray(data.flow) && data.flow.length) item.flow = data.flow;
    if (expRaw) item.note = expRaw;
  } else if (t === 'cmp') {
    if (!Array.isArray(data.h) || data.h.length !== 2 || !Array.isArray(data.rows) || data.rows.length < 1) {
      return { err: `${rowLabel} (${id}): سؤال المقارنة يحتاج h[2] و rows` };
    }
    item.h = data.h;
    item.rows = data.rows;
  } else if (t === 'dia') {
    if (!data.img || !Array.isArray(data.spots) || data.spots.length < 2 || !data.name) {
      return { err: `${rowLabel} (${id}): سؤال الرسم ناقص البيانات` };
    }
    item.img = data.img;
    item.spots = data.spots;
    item.name = data.name;
    item.name_d = Array.isArray(data.name_d) ? data.name_d : [];
    if (data.use) item.use = data.use;
    if (Array.isArray(data.extra) && data.extra.length) item.extra = data.extra;
    if (data.printed) item.printed = true;
    if (expRaw) item.note = expRaw;
  } else if (t === 'ord') {
    const a = splitPipe(ansRaw);
    if (a.length < 2) return { err: `${rowLabel} (${id}): سؤال الترتيب يحتاج خطوتين على الأقل` };
    item.a = a;
    if (expRaw) item.e = expRaw;
  } else if (t === 'sc') {
    const pts = splitPipe(ansRaw);
    if (pts.length < 2 || !data.tree) return { err: `${rowLabel} (${id}): سؤال المقال يحتاج نقطتين على الأقل ومعرف مشجرة` };
    item.pts = pts;
    item.tree = data.tree;
  }

  return { item, subjId: lessonSubjMap[l], addedBy };
}

function itemToRow(it, subjId) {
  const t = it.t;
  let ans = '', corr = '', wrong = '', exp = it.e || it.note || '';
  let data = {};

  if (t === 'tf') {
    ans = it.a ? 'صح' : 'خطأ';
    if (!it.a) { corr = it.c || ''; wrong = (it.d || []).join(' | '); }
  } else if (t === 'mcq') {
    ans = it.a; wrong = (it.d || []).join(' | ');
    if (it.img) data.img = it.img;
  } else if (t === 'multi') {
    ans = (it.a || []).join(' | '); wrong = (it.d || []).join(' | ');
  } else if (t === 'card') {
    ans = it.a; data.k = it.k || 'فكرة';
    if (it.flow) data.flow = it.flow;
  } else if (t === 'cmp') {
    data = { h: it.h, rows: it.rows };
  } else if (t === 'dia') {
    for (const k of ['img', 'spots', 'name', 'name_d', 'use', 'extra', 'printed']) {
      if (it[k] !== undefined) data[k] = it[k];
    }
  } else if (t === 'ord') {
    ans = (it.a || []).join(' | ');
  } else if (t === 'sc') {
    ans = (it.pts || []).join(' | ');
    data = { tree: it.tree };
  }

  return [
    it.id, it.l, TYPE_EN_TO_AR[t], it.q, ans, corr, wrong, exp,
    (it.s || []).join(' '), it.trap ? 'نعم' : '', 'نعم',
    Object.keys(data).length ? JSON.stringify(data) : '', 'البنك', '', subjId
  ];
}

function md5short(str) {
  return crypto.createHash('md5').update(str, 'utf8').digest('base64url').slice(0, 12);
}

function styleSheet(ws, headers, hide = false) {
  ws.views = [{ rightToLeft: true, state: 'frozen', ySplit: 1 }];
  const row = ws.addRow(headers);
  row.eachCell(cell => {
    cell.font = { name: 'Arial', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F5132' } };
    cell.alignment = { horizontal: 'right', vertical: 'middle', wrapText: true };
  });
  if (hide) ws.state = 'hidden';
}

async function readSheetRows(filePath, sheetName) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(filePath);
  const ws = wb.getWorksheet(sheetName);
  if (!ws) throw new Error(`Missing sheet "${sheetName}" in ${filePath}`);
  const rows = [];
  ws.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (rowNumber === 1) return;
    const vals = [];
    for (let c = 1; c <= 15; c++) vals.push(row.getCell(c).value);
    if (vals.some(v => v != null && String(cellText(v)).trim() !== '')) rows.push(vals);
  });
  return rows;
}

async function main() {
  const basePath = path.join(BANKS_DIR, 'workbook-base-729.xlsx');
  if (!fs.existsSync(basePath)) throw new Error('Base workbook not found: ' + basePath);

  // 1. Lessons
  const rawLessons = await readSheetRows(basePath, 'الدروس');
  const lessons = [];
  const lessonSubjMap = {};
  for (const r of rawLessons) {
    const n = parseInt(cellText(r[0]).trim(), 10);
    const name = cellText(r[1]).trim();
    const subjRaw = cellText(r[2]).trim();
    const subjId = SUBJ_NAME_TO_ID[subjRaw] || subjRaw;
    if (!n || !name) continue;
    lessons.push({ n, name, subj: subjId, unlocked: true });
    lessonSubjMap[n] = subjId;
  }
  lessons.sort((a, b) => a.n - b.n);

  // 2. Sources
  const rawSrc = await readSheetRows(basePath, 'المصادر');
  const src = {};
  for (const r of rawSrc) {
    const code = cellText(r[0]).trim();
    const label = cellText(r[1]).trim();
    if (code) src[code] = label;
  }

  // 3. Trees (link T01..T22 to lesson n = 1..22 for V3.6 drip locking)
  const rawTrees = await readSheetRows(basePath, 'المشجرات');
  const trees = {};
  for (const r of rawTrees) {
    const id = cellText(r[0]).trim();
    const title = cellText(r[1]).trim();
    const jsonStr = cellText(r[2]).trim();
    const subjRaw = cellText(r[3]).trim();
    const subjId = SUBJ_NAME_TO_ID[subjRaw] || subjRaw;
    if (!id || !jsonStr) continue;
    const obj = JSON.parse(jsonStr);
    const m = /^T(\d+)$/i.exec(id);
    const l = m && lessonSubjMap[parseInt(m[1], 10)] ? parseInt(m[1], 10) : undefined;
    trees[id] = { ...obj, t: obj.t || title, subj: subjId, ...(l ? { l } : {}) };
  }

  // 4. Images
  const rawImgs = await readSheetRows(basePath, 'الصور');
  const images = {};
  for (const r of rawImgs) {
    const k = cellText(r[0]).trim();
    const w = Number(cellText(r[1])) || 0;
    const h = Number(cellText(r[2])) || 0;
    const srcUri = r.slice(3).map(cellText).join('');
    if (k && srcUri) images[k] = { w, h, src: srcUri };
  }

  // 5. Questions from all 4 verified Excel banks
  const bankSources = [
    { file: 'workbook-base-729.xlsx', sheet: 'الأسئلة' },
    { file: 'MTI-Fiqh-200-Extra-Questions.xlsx', sheet: 'للصق في الأسئلة' },
    { file: 'MTI-Minnah-Q1-to-Q336-Complete.xlsx', sheet: 'للصق في الأسئلة' },
    { file: 'MTI-Aqeedah-Minnah-Extra-Questions.xlsx', sheet: 'الأسئلة' }
  ];

  const allItems = [];
  const seenIds = new Set();
  const errors = [];

  for (const bs of bankSources) {
    const fp = path.join(BANKS_DIR, bs.file);
    const rows = await readSheetRows(fp, bs.sheet);
    let idx = 1;
    for (const row of rows) {
      idx++;
      const res = rowToItem(row, lessonSubjMap, seenIds, `${bs.file}:${idx}`);
      if (res.skip) continue;
      if (res.err) { errors.push(res.err); continue; }
      if (res.item.t === 'dia' && !images[res.item.img]) {
        errors.push(`${bs.file}:${idx} (${res.item.id}): صورة الرسم غير موجودة (${res.item.img})`);
        continue;
      }
      if (res.item.t === 'sc' && !trees[res.item.tree]) {
        errors.push(`${bs.file}:${idx} (${res.item.id}): المشجرة غير موجودة (${res.item.tree})`);
        continue;
      }
      allItems.push({ item: res.item, subjId: res.subjId });
    }
  }

  if (errors.length) {
    console.error(`VALIDATION FAILED (${errors.length} errors):`);
    for (const e of errors.slice(0, 30)) console.error(' -', e);
    process.exit(1);
  }

  // 6. Write per-lesson JSONs, trees.json, images.json
  fs.mkdirSync(LESSONS_DIR, { recursive: true });
  fs.mkdirSync(SUBJECTS_DIR, { recursive: true });
  fs.mkdirSync(OUT_DIR, { recursive: true });

  for (const les of lessons) {
    const items = allItems.filter(x => x.item.l === les.n).map(x => x.item);
    const fn = `L${String(les.n).padStart(2, '0')}.json`;
    fs.writeFileSync(
      path.join(LESSONS_DIR, fn),
      JSON.stringify({ n: les.n, name: les.name, subj: les.subj, unlocked: les.unlocked, items }, null, 2),
      'utf8'
    );
  }
  fs.writeFileSync(path.join(__dirname, 'trees.json'), JSON.stringify(trees, null, 2), 'utf8');
  fs.writeFileSync(path.join(__dirname, 'images.json'), JSON.stringify(images, null, 2), 'utf8');

  // 7. Write per-subject static JSON bundles & manifest.json (V3.9 Hybrid Architecture §16.2)
  const manifest = {};
  const distinctSubjs = [...new Set(lessons.map(l => l.subj))];
  for (const subjId of distinctSubjs) {
    const subLessons = lessons.filter(l => l.subj === subjId).map(({ n, name, subj }) => ({ n, name, subj }));
    const subItems = allItems.filter(x => x.subjId === subjId).map(x => x.item);
    const subTrees = {};
    for (const [tid, tobj] of Object.entries(trees)) {
      if (tobj.subj === subjId) subTrees[tid] = tobj;
    }
    const usedImgs = new Set();
    for (const it of subItems) {
      if (it.img && images[it.img]) usedImgs.add(it.img);
    }
    const subImages = {};
    for (const ik of usedImgs) subImages[ik] = images[ik];

    const payload = {
      v: 1,
      subjectId: subjId,
      lessons: subLessons,
      src,
      trees: subTrees,
      items: subItems,
      images: subImages
    };
    const jsonText = JSON.stringify(payload);
    const ver = md5short(jsonText);
    const relUrl = `content/subjects/${subjId}.json`;
    fs.writeFileSync(path.join(SUBJECTS_DIR, `${subjId}.json`), jsonText, 'utf8');
    manifest[subjId] = {
      v: ver,
      lessons: subLessons.length,
      count: subItems.length,
      url: relUrl
    };
    console.log(`Built ${relUrl}: ${subLessons.length} lessons, ${subItems.length} items, ${Object.keys(subTrees).length} trees, ${Object.keys(subImages).length} images (v=${ver})`);
  }
  fs.writeFileSync(path.join(__dirname, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');

  // 8. Build V3.9 Google Sheets Workbook (content/out/workbook.xlsx) — ZERO student PII
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Ibn Masoud Academy Platform V3.9';

  const wsSet = wb.addWorksheet('الإعدادات');
  styleSheet(wsSet, ['key', 'value']);
  SETTINGS.forEach(r => wsSet.addRow(r));
  wsSet.getColumn(1).width = 24; wsSet.getColumn(2).width = 68;

  const wsClass = wb.addWorksheet('الفرق');
  styleSheet(wsClass, ['class_id', 'الاسم', 'مفعّل']);
  SEED_CLASSES.forEach(r => wsClass.addRow(r));

  const wsTch = wb.addWorksheet('المعلمون');
  styleSheet(wsTch, ['teacher_id', 'الاسم', 'الهاتف', 'الرقم السري', 'الدور', 'مفعّل']);
  SEED_TEACHERS.forEach(r => wsTch.addRow(r));

  const wsSubj = wb.addWorksheet('المواد');
  styleSheet(wsSubj, ['subject_id', 'الفرقة', 'الاسم', 'النوع', 'الفصل الدراسي', 'مفعّل', 'حجم المراجعة', 'هدف الإتقان', 'خطة التجريبي (JSON)', 'الاسم المختصر', 'رابط الكتاب']);
  SEED_SUBJECTS.forEach(r => wsSubj.addRow(r));

  const wsAssign = wb.addWorksheet('إسناد المعلمين');
  styleSheet(wsAssign, ['teacher_id', 'class_id', 'subject_id', 'الدور']);
  SEED_ASSIGNMENTS.forEach(r => wsAssign.addRow(r));

  const wsLes = wb.addWorksheet('الدروس');
  styleSheet(wsLes, ['الرقم', 'الاسم', 'المادة', 'مفتوح', 'رابط الصوت', 'رابط الملزمة']);
  lessons.forEach(l => wsLes.addRow([l.n, l.name, l.subj, l.unlocked ? 'نعم' : 'لا', '', '']));
  wsLes.getColumn(2).width = 58;

  const wsSrc = wb.addWorksheet('المصادر');
  styleSheet(wsSrc, ['الرمز', 'الاسم']);
  Object.entries(src).forEach(([k, v]) => wsSrc.addRow([k, v]));

  const wsTree = wb.addWorksheet('المشجرات');
  styleSheet(wsTree, ['المعرف', 'العنوان', 'الشجرة (JSON)', 'المادة', 'الدرس']);
  Object.entries(trees).forEach(([tid, tobj]) => {
    const clean = { t: tobj.t };
    if (tobj.p) clean.p = tobj.p;
    if (tobj.c) clean.c = tobj.c;
    wsTree.addRow([tid, tobj.t, JSON.stringify(clean), tobj.subj || '', tobj.l || '']);
  });

  const wsQ = wb.addWorksheet('الأسئلة');
  styleSheet(wsQ, ['المعرف', 'الدرس', 'النوع', 'السؤال', 'الإجابة', 'التصويب', 'بدائل خاطئة',
    'الشرح', 'المصدر', 'فخ', 'مفعّل', 'بيانات', 'أضافه', 'تاريخ الإضافة', 'المادة']);
  allItems.forEach(({ item, subjId }) => wsQ.addRow(itemToRow(item, subjId)));

  const wsImg = wb.addWorksheet('الصور');
  styleSheet(wsImg, ['المفتاح', 'العرض', 'الارتفاع', 'الجزء 1', 'الجزء 2'], true);
  Object.entries(images).forEach(([ik, im]) => {
    const chunks = [];
    for (let pos = 0; pos < im.src.length; pos += 30000) chunks.push(im.src.slice(pos, pos + 30000));
    wsImg.addRow([ik, im.w, im.h, chunks[0] || '', chunks[1] || '']);
  });

  const emptyOperational = [
    ['الطلاب', ['رقم الجلوس', 'الاسم', 'الرقم السري', 'مفعّل', 'آخر دخول', 'مرات الدخول', 'رقم الهاتف',
      'تاريخ الإضافة', 'أضيف من', 'آخر اطلاع على الرسائل', 'آخر اطلاع على الإشعارات', 'الفرقة']],
    ['الحضور', ['رقم الجلوس', 'الاسم', 'عدد مرات الحضور', 'نسبة الحضور']],
    ['جلسات الحضور', ['session_id', 'التاريخ', 'الفرقة', 'المادة', 'المعلم', 'أرقام الحاضرين', 'عدد الحاضرين', 'ملاحظة', 'تقييمات التلاوة (JSON)', 'أرقام المعتذرين']],
    ['السجل', ['الوقت', 'رقم الجلوس', 'الاسم', 'السؤال', 'الدرس', 'النوع', 'النتيجة (0-1)', 'الوضع']],
    ['الحالة', ['رقم الجلوس', 'الاسم', 'آخر مزامنة', 'أسئلة شوهدت', 'أسئلة متقنة', 'نسبة الإتقان',
      ...lessons.map(l => `الدرس ${l.n}`), 'أيام المذاكرة', 'أيام متتالية', 'بيانات التقدم']],
    ['الامتحانات التجريبية', ['الوقت', 'رقم الجلوس', 'الاسم', 'المعرف', 'الدرجة', 'q1', 'q2', 'q3', 'q4', 'الدقائق']],
    ['الامتحانات المؤقتة', ['المعرف', 'العنوان', 'الأسئلة', 'المدة (دقيقة)', 'متاح حتى', 'موعد الإغلاق (ms)', 'عرض التصحيح', 'مفعّل', 'أنشئ في', 'الفرقة', 'المادة', 'أنشأه']],
    ['نتائج الامتحانات', ['الامتحان', 'العنوان', 'رقم الجلوس', 'الاسم', 'بدأ', 'سلّم', 'الدرجة', 'من', 'النسبة', 'الدقائق',
      'الحالة', 'تفاصيل الأسئلة', 'الإجابات', 'تجربة الأستاذ']],
    ['الرسائل', ['المعرف', 'الوقت', 'من', 'إلى', 'النوع', 'النص', 'رد على', 'قرأه الأستاذ', 'محذوف', 'الفرقة', 'المادة', 'المعلم', 'معرف العميل', 'مرفق']],
    ['الدرجات اليدوية', ['المعرف', 'التاريخ', 'الفرقة', 'المادة', 'المعلم', 'النوع', 'العنوان', 'الدرجة العظمى', 'الدرجات (JSON)', 'ملاحظة']],
    ['المرفقات', ['المعرف', 'الوقت', 'النوع', 'الفرقة', 'المادة', 'رقم الجلوس', 'المرجع', 'المعلم', 'معرف_درايف', 'التسمية', 'محذوف']],
    ['طلبات الانضمام', ['المعرف', 'الوقت', 'النوع', 'الاسم', 'الهاتف', 'الفرقة', 'المادة', 'ملاحظة', 'الحالة', 'راجعه']],
    ['المتابعة', ['رقم الجلوس', 'الاسم', 'الحالة', 'مرات الدخول', 'آخر دخول', 'نسبة الحضور']]
  ];
  for (const [sname, shead] of emptyOperational) {
    const ws = wb.addWorksheet(sname);
    styleSheet(ws, shead);
  }

  await wb.xlsx.writeFile(OUT_XLSX);
  console.log(`SUCCESS: Built ${OUT_XLSX} with ${lessons.length} lessons, ${allItems.length} validated items, ${Object.keys(trees).length} trees, ${Object.keys(images).length} images.`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
