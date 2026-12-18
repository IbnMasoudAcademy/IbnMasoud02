# Technical Spec: Multi-Teacher, Multi-Class Institute Review Platform (V3.9 — Final Production Spec: Scale, Backup, Promotion, Manual Grading & Private Media (Ibn Masoud Edition))

> **V3.9 Hardening Summary (Incremental over V3.8):** Completes production readiness with (1) compact array encoding `[b,d,n,c,l,w]` for `STATE` progress JSON (~60% smaller, preventing 50,000-char cell overflow across 6+ subjects while staying backward-compatible), (2) dual-layer caching for `getMedia` (`CacheService` 6 h for `msg_img < 90 KB` + client `Cache API` to prevent `DriveApp` concurrency bottlenecks), (3) 3-state attendance (`حاضر` / `بعذر` / `غائب`) via optional trailing `أرقام المعتذرين` in `جلسات الحضور`, (4) automated weekly private Drive backup (`backupWorkbook` / `setupWeeklyBackup`, retaining last 8 snapshots), (5) owner-only year-end class promotion (`promoteClass`) preserving all historical records, and (6) updated `T23` migration + Drive OAuth deployment note + verification tests **T52–T54** (total **T01–T54**).

> **V3.8 Addition (Incremental over V3.7):** Adds **Private Image Attachments (`المرفقات` / `MEDIA`)** stored in an owner-private Google Drive folder (`MEDIA_FOLDER_ID`) with client-side `<canvas>` compression (`≤ 1280px`, `≤ 300 KB`) and server-authenticated `getMedia(token, mediaId)` delivery — enabling teachers to (1) upload photos of graded exam papers/sheets directly into a student's file (`student_file`, isolated strictly to that student and authorized staff) and (2) attach images inside teacher messages & pinned guidance shown in the student's `الأستاذ` tab (`msg_img`), verified by **T51**.

> **V3.7 Addition (Incremental over V3.6):** Adds **Manual Teacher Grading (`الدرجات اليدوية`)** for in-class written exams (`تحريري`), oral tests (`شفوي`), and practical applications (`تطبيق عملي`) across both `علمي` and `تلاوة` subjects — stored as 1 compact row per assessment in `الدرجات اليدوية` (`GRADES`), protected by server-side `exam_q` RBAC, displayed read-only to each student in their own account, integrated into student profile sheets & WhatsApp result sharing (`manualRes`), and verified by **T50**.

> **V3.6 Hardening Summary (Incremental over V3.5):** Resolves the `T41` legacy-token contradiction (rejecting 3-part `'T'` tokens consistently per §7), links `المشجرات` (`TREE`) to optional `الدرس` for exact drip locking, adds `الاسم المختصر` to `المواد` for crisp 360 px headers, adds a one-tap WhatsApp share option on lesson unlock (`lessonOpen`), adds an optional lightweight per-student recitation log inside `جلسات الحضور` for `تلاوة` subjects, adds optional role-scoped help guide URLs in `الإعدادات`, and enforces a strict equal-column CSS Grid bottom tab bar layout contract (eliminating RTL icon/label drift) with verification tests **T46–T49**.

> **V3 Upgrade Summary:** Extends V2.1 from a single-teacher course app into a **lean, single-app, single-Sheet institute platform** optimized for 40–150 students across multiple levels (e.g., `تمهيدي`, `أولى`, `ثانية`, `ثالثة`), multiple subjects per term, and multiple teachers — without SQL-style table bloat and without forcing any teacher or student to install more than one PWA icon. All V1/V2.1 core rules, algorithms, security invariants, and tests (T01–T25) remain normative; **Section 16 (V3 Institute Layer)** overrides and extends them wherever multi-teacher, multi-class, term-switching, or recitation (`تلاوة`) behavior applies.

Executable specification for a coding agent (Claude Code, Gemini, or similar). Implement it exactly. Where it is silent, ask the teacher; never invent course content or behavior.

## 1. Mission and operating rules

Build a production review app for one or more subjects (configurable for any academic, Islamic, language, or science course), reproducing the reference app feature for feature and adding **NEW** features in sections 9–11 plus **NEW V2** multi-subject switching and in-app teacher attendance recording. Students depend on it entirely and the teacher builds the final exam from its bank, so correctness beats speed.

UI language: Arabic, `dir="rtl"`, mobile first (designed at 360 px, tested at 360/390/768 px, light and dark). Code identifiers, comments and commit messages: English.

Operating rules (MUST):

1. **No invented content.** Every question, answer, correction and explanation comes from the course files the teacher attached. Record its source code. When two files disagree, use the lesson text and write the reason in the `explanation` column. Ask the teacher about anything still ambiguous.

2. **No stale data.** Before changing anything already deployed, fetch the live code and compare its hash with the last version you delivered. If they differ, merge your change into the live code; never overwrite it.

3. **Preconditions first.** Run section 2 within the first 10 minutes and send the teacher ONE message listing everything missing. Do not start building until it is complete.

4. **Cheapest install path.** If you cannot write to the Apps Script editor directly, deliver `Code.gs` and `Index.html` as files for the teacher to paste (about 2 minutes). Never transfer code through a browser in pieces.

5. **Test before deploy.** Nothing is deployed until every test in section 13 passes.

6. **Backward compatible API.** A server update must keep older open clients working (old functions keep their names and response shapes; new fields are additive).

7. **No credentials.** Never type passwords or approve Google/GitHub OAuth prompts. Ask the teacher in one line and continue with work that does not depend on it.

8. **Digits.** Every input accepts Arabic-Indic (٠-٩) and Persian (۰-۹) digits and normalizes them to ASCII before validation (`nd()` in section 8).

9. **Report briefly.** Two lines per finished milestone; share testable builds as soon as they exist.

## 2. Blocking preconditions

All rows must pass before step 1 of the build. Report failures to the teacher in one message.

| ID | Precondition | Provided by | Check | 
| ----- | ----- | ----- | ----- | 
| P1 | Course files: lessons, question bank, past finals with model answers, coursework exams | Teacher | Read every file fully; report question count per file | 
| P2 | Student list: full name + Egyptian mobile per student | Teacher | `nd(phone)` matches `/^01[0125]\d{8}$/`; no duplicate names or phones | 
| P3 | Attendance sheet (optional) | Teacher | Lecture count and dates; every name maps to one student | 
| P4 | Course settings: name, code, teacher display name, message signature, ordered lesson list, final exam blueprint with marks, topics excluded from exams | Teacher | Written into `Settings` and `Lessons` sheets (section 4) | 
| P5 | Empty public GitHub repo for the student page | Teacher | `git push` of a test commit succeeds. If refused, ask the teacher to add this repo to the Claude (or Gemini) GitHub App repository access, then retry | 
| P6 | Google Sheet with a bound Apps Script project | Teacher | Teacher opened Extensions → Apps Script once | 
| P7 | Teacher PIN (6–8 digits) | Teacher | Stored by `setup()` in Script Properties `TEACHER_PIN` (and `المعلمون` for V3); never in code or Git | 
| P8 | WhatsApp group invite link (optional) | Teacher | Stored in `Settings.wa_group_url` | 

## 3. Architecture and repository layout

One Google Apps Script project bound to one Google Sheet is the whole backend. One HTML file is the whole frontend, served from GitHub Pages (students' link) and, as a byte-identical copy, from the script's `doGet` (fallback link).

* **Backend:** web app deployment, *Execute as: Me (teacher)*, *Who has access: Anyone*. `doPost(e)` is the JSON API. `doGet()` returns `HtmlService.createHtmlOutputFromFile('Index')` with title from Settings and `addMetaTag('viewport','width=device-width, initial-scale=1, viewport-fit=cover')`.

* **Transport:** the client calls `google.script.run[fn](...args)` when `google.script.run` exists, else `fetch(API_URL, {method:'POST', headers:{'Content-Type':'text/plain;charset=utf-8'}, body: JSON.stringify({fn, args})})`. `text/plain` avoids the CORS preflight; Apps Script's 302 to googleusercontent is followed automatically.

* **Router:** `doPost` parses `{fn, args}`, dispatches through a whitelist object (never `this[fn]`), and returns `ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON)`. Unknown `fn` → `{ok:false, msg:'طلب غير معروف'}`. Thrown errors → `{ok:false, msg:'خطأ في الخادم: ' + message}`.

* **State:** all durable data in sheets (section 5); content cached in `CacheService`; secrets in Script Properties; per-device progress in `localStorage`, synced to the sheet.

Repository layout:

```
/
├─ index.html              # the SPA (GitHub Pages entry); API_URL constant set
├─ manifest.webmanifest    # installable app (name, icons, start_url "./", display "standalone", dir "rtl", lang "ar")
├─ sw.js                   # service worker: caches the app shell; shows notifications
├─ icons/icon-192.png, icons/icon-512.png
├─ gas/
│  ├─ Code.gs              # entire server, one file
│  └─ Index.html           # byte-identical copy of /index.html
├─ assets/{subject_id}/    # heavy images (>10/subject), cached by sw.js (V3)
├─ content/
│  ├─ manifest.json        # subject_id -> {v, lessons, count, url} (V3 hybrid)
│  ├─ subjects/{id}.json   # lazy-loaded per-subject static banks (V3 hybrid)
│  ├─ lessons/L01.json …   # hand-checked items per lesson (section 6 format)
│  ├─ build.py             # validates items, writes subjects/*.json, manifest.json & out/workbook.xlsx
│  └─ out/workbook.xlsx    # import into Google Sheets (no student data in Git)
├─ test/
│  ├─ gas-mock.js, load.js # in-memory Apps Script + fixture loader (section 13)
│  ├─ unit.js, server.js   # unit tests; local HTTP server around doPost
│  └─ e2e.js               # Playwright scenarios (T01–T23 in section 13)
└─ README.md               # teacher guide in Arabic


```

Never commit student names, phones, PINs, the teacher PIN or the HMAC secret. The workbook with student data is delivered to the teacher directly, not through Git.

## 4. Configuration

Nothing course-specific is hard-coded. The server reads `Settings`, `Lessons`, `Sources` and `Trees` sheets (section 5) through `config_()`, cached together with the content.

`Settings` sheet (الإعدادات): two columns, `key` and `value` (global defaults; in V3, `mock_blueprint`, `daily_size`, and `mastery_goal` defined per subject in `المواد` take precedence over `Settings`).

| key | type | example (reference course) | used for | 
| ----- | ----- | ----- | ----- | 
| `course_name` | string | التلوث في البيئة الزراعية | headers, messages | 
| `course_code` | string | 113 | header tag, storage prefix | 
| `app_title` | string | مراجعة عملي التلوث | page title, manifest | 
| `teacher_name` | string | أستاذ المادة | UI label for the teacher | 
| `signature` | string | أ/ أحمد ياسين | last line of every WhatsApp message | 
| `app_url` | URL | https://…github.io/…/ | links inside messages | 
| `wa_group_url` | URL or empty | https://chat.whatsapp.com/… | "open group" button | 
| `first_seat` | integer | 6611 | first generated seat number | 
| `pin_length` | integer 4–8 | 4 | generated PIN length | 
| `token_days` | integer | 30 | token lifetime | 
| `daily_size` | integer | 15 | daily review size | 
| `mastery_goal` | 0–1 | 0.8 | dashed goal line on the home figure | 
| `stale_days` | integer | 7 | "stopped" status threshold | 
| `remind_idle_days` | integer | 3 | bulk reminder filter | 
| `poll_seconds` | integer ≥ 30 | 60 | client polling interval | 
| `exam_grace_sec` | integer | 90 | late-submission grace | 
| `home_figure` | `peaks` or `bars` | peaks | home mastery figure style | 
| `mock_blueprint` | JSON | see below | mock exam structure |
| `guide_student_url` | URL or empty | https://… | optional role-scoped help guide button for students (V3.6) |
| `guide_teacher_url` | URL or empty | https://… | optional role-scoped help guide button for teachers (V3.6) |
| `guide_supervisor_url` | URL or empty | https://… | optional role-scoped help guide button for supervisors/owner (V3.6) | 

`mock_blueprint` for the reference course (total 20 marks, 120 minutes):

```
{"total": 20, "minutes": 120, "sections": [
  {"key": "q1", "title": "السؤال الأول: صح أو خطأ مع التصويب", "parts": [{"type": "tf", "count": 10, "marks": 5}]},
  {"key": "q2", "title": "السؤال الثاني: أكمل", "parts": [{"type": "multi", "count": 10, "marks": 5}]},
  {"key": "q3", "title": "السؤال الثالث", "parts": [{"type": "cmp", "count": 3, "marks": 3}, {"type": "dia", "count": 1, "marks": 2}]},
  {"key": "q4", "title": "السؤال الرابع: مقالي", "parts": [{"type": "sc", "count": 1, "marks": 5}]}
]}


```

Script Properties (never in Git, never sent to clients):

| property | set by | value | 
| ----- | ----- | ----- | 
| `SECRET` | `secret_()` on first use | `Utilities.getUuid() + Utilities.getUuid()` | 
| `TEACHER_PIN` | `setup()` prompt, and menu item "تغيير الرقم السري للأستاذ" (legacy/owner bootstrap) | 6–8 digits |
| `MEDIA_FOLDER_ID` | `setup()` (auto-creates private Drive folder if missing; shared with nobody) | Google Drive folder ID (V3.8) |
| `BACKUP_FOLDER_ID` | `setupWeeklyBackup()` / `backupWorkbook()` (auto-creates private `Backups` folder in Drive) | Google Drive folder ID (V3.9) | 

The client storage prefix is `APP_KEY = 'p' + course_code` (reference: `p113`). All `localStorage` keys in section 9 start with it.

## 5. Sheet schemas

Sheet names and header texts are exact. Row 1 is the header; data starts at row 2. Column positions below are 0-based array indices of `getValues()` rows. `setup()` creates missing sheets with these headers (bold, white on `#0a6b4b`, frozen row 1, right-to-left) and never clears an existing sheet except `المتابعة`, which it rebuilds.

```
const SH = {
  SET: 'الإعدادات', LES: 'الدروس', SRC: 'المصادر', TREE: 'المشجرات',
  Q: 'الأسئلة', IMG: 'الصور', ST: 'الطلاب', ATT: 'الحضور', ATT_SES: 'جلسات الحضور', LOG: 'السجل', STATE: 'الحالة',
  MOCK: 'الامتحانات التجريبية', EX: 'الامتحانات المؤقتة', RES: 'نتائج الامتحانات',
  MSG: 'الرسائل', DASH: 'المتابعة', CLASS: 'الفرق', TCH: 'المعلمون', SUBJ: 'المواد', ASSIGN: 'إسناد المعلمين', GRADES: 'الدرجات اليدوية', MEDIA: 'المرفقات'
};

const HEAD = {
  SET:   ['key', 'value'],
  LES:   ['الرقم', 'الاسم', 'المادة', 'مفتوح'],               // n (1..N), name, subject_id, unlocked ('نعم'|'لا', V3.5 drip control)
  SRC:   ['الرمز', 'الاسم'],                                  // e.g. B, L, F25, Y21, T
  TREE:  ['المعرف', 'العنوان', 'الشجرة (JSON)', 'المادة', 'الدرس'], // Tree JSON, section 6 + subject + optional lesson_n for V3.6 drip lock
  Q:     ['المعرف', 'الدرس', 'النوع', 'السؤال', 'الإجابة', 'التصويب', 'بدائل خاطئة',
          'الشرح', 'المصدر', 'فخ', 'مفعّل', 'بيانات', 'أضافه', 'تاريخ الإضافة', 'المادة'],
          // 0 id | 1 lesson n | 2 type (Arabic, TYPE_AR) | 3 question | 4 answer | 5 correction
          // 6 wrong options, '|' separated | 7 explanation | 8 source codes, space separated
          // 9 trap 'نعم' | 10 enabled ('نعم' = review+exam | 'امتحان' = exam-only xo | 'لا' = disabled review | 'لا_امتحان' = disabled xo) | 11 data JSON | 12 added by ('البنك'|teacher_id) | 13 added at
  IMG:   ['المفتاح', 'العرض', 'الارتفاع', 'الجزء 1', 'الجزء 2'],    // data URI split into ≤ 30000-char cells from index 3 on; sheet hidden
  ST:    ['رقم الجلوس', 'الاسم', 'الرقم السري', 'مفعّل', 'آخر دخول', 'مرات الدخول', 'رقم الهاتف',
          'تاريخ الإضافة', 'أضيف من', 'آخر اطلاع على الرسائل', 'آخر اطلاع على الإشعارات', 'الفرقة'],
          // 0 seat | 1 name | 2 pin (text '@') | 3 active ('لا' = inactive) | 4 last login (Date) | 5 logins
          // 6 phone (text '@', 01xxxxxxxxx) | 7 added at | 8 added from ('الملف'|'الأستاذ') | 9 msgs seen (ms) | 10 notifs seen (ms)
  ATT:   ['رقم الجلوس', 'الاسم', /* one column per lecture date, '✓' = present */ 'عدد مرات الحضور', 'نسبة الحضور'],
          // locate count and percent BY HEADER TEXT, never by fixed index
  LOG:   ['الوقت', 'رقم الجلوس', 'الاسم', 'السؤال', 'الدرس', 'النوع', 'النتيجة (0-1)', 'الوضع'],
          // mode ∈ daily | lesson | traps | freq | mistakes | custom | exam | texam
  STATE: ['رقم الجلوس', 'الاسم', 'آخر مزامنة', 'أسئلة شوهدت', 'أسئلة متقنة', 'نسبة الإتقان',
          /* 'الدرس 1' … 'الدرس N' */ 'أيام المذاكرة', 'أيام متتالية', 'بيانات التقدم'],
          // N = lesson count; state JSON index = 6 + N + 2; V3.9 encodes S.it values as compact 6-element arrays [b,d,n,c,l,w] (~60% smaller, supporting 2,500+ items < 49,000 chars; reader remains backward-compatible with legacy {b,d,n,c,l,w} objects)
  MOCK:  ['الوقت', 'رقم الجلوس', 'الاسم', 'المعرف', 'الدرجة', /* one column per blueprint section key */ 'الدقائق'],
  EX:    ['المعرف', 'العنوان', 'الأسئلة', 'المدة (دقيقة)', 'متاح حتى', 'موعد الإغلاق (ms)', 'عرض التصحيح', 'مفعّل', 'أنشئ في', 'الفرقة', 'المادة', 'أنشأه'],
          // 0 id 'e'+Date.now() | 2 ids comma-separated | 3 minutes (0 = untimed) | 4 deadline text
          // 5 deadline ms (empty = none) | 6 'فور التسليم'|'بعد الموعد' | 7 'نعم'|'لا' | 8 created (Date)
  RES:   ['الامتحان', 'العنوان', 'رقم الجلوس', 'الاسم', 'بدأ', 'سلّم', 'الدرجة', 'من', 'النسبة', 'الدقائق',
          'الحالة', 'تفاصيل الأسئلة', 'الإجابات', 'تجربة الأستاذ'],
          // one row per (exam, seat) | 10 'بدأ ولم يسلّم'|'سلّم'|'سلّم (متأخر)' | 11 per-item scores JSON
          // 12 answers JSON ('' if > 45000 chars) | 13 'نعم' for the teacher preview row (seat 0, name 'الأستاذ')
  MSG:   ['المعرف', 'الوقت', 'من', 'إلى', 'النوع', 'النص', 'رد على', 'قرأه الأستاذ', 'محذوف', 'الفرقة', 'المادة', 'المعلم', 'معرف العميل', 'مرفق'], // V3.8 adds optional trailing mediaId
  GRADES:['المعرف', 'التاريخ', 'الفرقة', 'المادة', 'المعلم', 'النوع', 'العنوان', 'الدرجة العظمى', 'الدرجات (JSON)', 'ملاحظة'], // V3.7 manual grades (1 row per assessment)
  MEDIA: ['المعرف', 'الوقت', 'النوع', 'الفرقة', 'المادة', 'رقم الجلوس', 'المرجع', 'المعلم', 'معرف_درايف', 'التسمية', 'محذوف'], // V3.8 private Drive image metadata ('student_file'|'msg_img')
          // 0 id 'm'+Date.now()+rand | 1 Date | 2 'T' or seat ('0' = teacher preview) | 3 'all' or seat
          // 4 kind: pin | msg | reply | exam | 5 text ≤ 1000 chars | 6 root message id (replies)
          // 7 'نعم' when the teacher has read a student reply | 8 'نعم' = hidden
};


```

The teacher preview account uses seat `0` and name `الأستاذ` in `STATE`, `LOG`, `RES` and `MSG`. Every statistic, count and average excludes seat `0`.

`المتابعة` is a formula sheet rebuilt by `setup()`: seat, name, status, logins, last login, attendance %, last answer time, study days, answers, accuracy, seen, mastered, mastery %, best mock, mock count, then one column per lesson. Status formula: no logins → `لم يدخل بعد`; logins but no answers → `دخل ولم يحل`; last answer older than `stale_days` → `متوقف > 7 أيام`; else `نشط`. Add conditional colors per status, color scales on percentage columns, and a totals row.

## 6. Content model

The server turns the content sheets into one JSON object, `Content`. Clients cache it and never read the sheets.

```
type ItemType = 'tf' | 'mcq' | 'multi' | 'card' | 'cmp' | 'dia' | 'ord' | 'sc';
const TYPE_AR = { 'صح وخطأ': 'tf', 'اختيار': 'mcq', 'أكمل': 'multi', 'بطاقة': 'card',
                  'مقارنة': 'cmp', 'رسم': 'dia', 'ترتيب': 'ord', 'مقالي': 'sc' };

interface Content {
  v: 1;
  course: { name: string; code: string; title: string; teacher: string; signature: string; appUrl: string; waGroup: string };
  subjects: string[];                            // distinct non-empty subjects from الدروس in order (NEW V2)
  lessons: { n: number; name: string; subj?: string }[]; // from الدروس, n = 1..N (NEW V2 subj)
  src: Record<string, string>;                   // from المصادر, code -> display name
  trees: Record<string, Tree & { subj?: string; l?: number }>; // from المشجرات, id -> tree (V2 subj + V3.6 optional lesson_n)
  blueprint: Blueprint;                          // Settings.mock_blueprint
  items: Item[];
  images: Record<string, { w: number; h: number; src: string }>;  // src = data URI (from IMG sheet) or relative static path "assets/<file>" cached by sw.js when a course has >10 heavy images (NEW V2.1)
  errors: string[];                              // rows skipped, 'الصف <row> (<id>): <reason>'
}
interface Tree { t: string; p?: string[]; c?: Tree[] }   // title, bullet points, children

interface Base { id: string; l: number; t: ItemType; q: string; s: string[]; trap?: true; e?: string }
// s = source codes; e = explanation (tf, mcq, multi, ord only)
type Item = Base & (
  | { t: 'tf'; a: boolean; c?: string; d?: string[] }   // a=false requires c (correction) and d.length >= 2 (wrong corrections)
  | { t: 'mcq'; a: string; d: string[]; img?: string }  // d.length >= 2
  | { t: 'multi'; a: string[]; d: string[] }           // a.length >= 1, d.length >= 1
  | { t: 'card'; a: string; k: string; flow?: string[]; note?: string }   // k defaults to 'فكرة'
  | { t: 'cmp'; h: [string, string]; rows: [string, string, string][] } // rows: [aspect, left, right]
  | { t: 'dia'; img: string; spots: { n: number; x: number; y: number; lab: string }[];
      name: string; name_d: string[]; use?: string; extra?: { q: string; a: string }[];
      printed?: boolean; note?: string }                // x, y = percent of image width/height
  | { t: 'ord'; a: string[] }                           // correct order, length >= 2
  | { t: 'sc'; pts: string[]; tree: string }           // pts.length >= 2; tree = key in trees
);


```

Row → item parsing (`rowToItem_(row)`), column indices from section 5:

| field | rule | 
| ----- | ----- | 
| skip | `id` empty, or `enabled === 'لا'` or `enabled === 'لا_امتحان'` | 
| `t` | `TYPE_AR[type]`; unknown → error `نوع السؤال غير معروف` | 
| `l` | integer 1..N; else error `رقم الدرس غير صحيح` | 
| `s` | source column split on whitespace | 
| `trap` | `true` when the trap column is `نعم` | 
| list fields | answer, wrong options and `sc` points are split on \` | 
| `tf.a` | answer must be `صح` or `خطأ` | 
| data JSON | `mcq: {img}`, `card: {k, flow}`, `cmp: {h, rows}`, `dia: {img, spots, name, name_d, use, extra, printed}`, `sc: {tree}`; invalid JSON → error | 
| explanation | becomes `e` for tf/mcq/multi/ord and `note` for card/dia | 
| duplicates | a repeated `id` → error `المعرف مكرر` | 

A row that fails is skipped and its message is pushed to `errors`; the rest of the bank still publishes.

Lesson numbering & IDs: `الدروس.الرقم` is unique globally across the institute (or prefixed per subject in `Item.id`, e.g., `<subject_id>-<lesson>-<two digits>` for bank items and `T-<teacherId>-<n>` for teacher-written items) so two subjects never collide. IDs never change once published, because student progress is keyed by them.

Frequency: `freq(item) = item.s.filter(c => /^[FY]/.test(c)).length` (source codes starting with `F` are final exams, `Y` coursework exams).

Caching (`content_()`): JSON is split into 40,000-character chunks stored as `c0..cN` plus `cn` (chunk count) and `cv` (version) for 21,600 s. `cv = Utilities.base64EncodeWebSafe(MD5(json)).slice(0, 12)`. The cache is cleared by `onEdit` on any content or config sheet (`الإعدادات`, `الدروس`, `المصادر`, `المشجرات`, `الأسئلة`, `الصور`, `المواد`, `الفرق`, `إسناد المعلمين`), by `saveQuestion`/`updateQuestion`/`saveSubject`/`saveAssignment`, and by the menu item `تحديث المحتوى`.

## 7. Auth and API contract

Every endpoint is a top-level Apps Script function, reachable through `google.script.run` and through the `doPost` whitelist. The first argument of every endpoint except the two logins is `token`.

**Token.** Student tokens are 3 parts (`seat|expMs|sig`); V3 staff tokens are 4 parts (`teacherId|role|expMs|sig`), signed via HMAC-SHA256 with `SECRET` and constant-time comparison. Legacy 3-part `'T'` tokens are **rejected** in V3 (upgrading to V3 rotates `SECRET` once to force clean staff re-login, eliminating privilege escalation). `verify_(token)` rejects expired tokens, checks students against `active_v`, and checks staff active status & live role against `tch_v` (TTL 60 s, **synchronously invalidated inside `saveTeacher`** before returning so disabling a teacher takes effect immediately).

**Error shapes.** `{ok:false, auth:true, msg}` → client logs out and shows `msg` on the login form. `{ok:false, busy:true}` → client retries later silently. `{ok:false, msg}` → client shows `msg` as a toast.

```
type Err = { ok: false; msg?: string; auth?: true; busy?: true };
type Answer = boolean | string | string[] | { spots: Record<string, string>; name: string };

interface Exam { id: string; title: string; ids: string[]; dur: number; dl: number; dlTxt: string;
  show: 'now' | 'after'; active: boolean; deleted?: boolean; created: number; classId: string; subjectId: string; createdBy: string }
interface Attempt { status: 'started' | 'done'; startedAt: number; score: number; max: number; pct: number;
  mins: number; late: boolean; reveal: boolean; details?: number[]; answers?: Record<string, Answer> }
interface Msg { id: string; ts: number; from: 'T' | string; to: 'all' | string; kind: 'pin' | 'msg' | 'reply' | 'exam';
  text: string; replyTo?: string; readByTeacher?: boolean; preview?: boolean; classId?: string; subjectId?: string; teacherId?: string; clientMsgId?: string; mediaId?: string }
interface Notif { id: string; ts: number; kind: 'exam' | 'msg' | 'reply' | 'reveal' | 'closing'; text: string; target: string }

// ---- auth
login(seat: string, pin: string): { ok: true; token: string; seat: number; name: string; role: 's'; classId: string; subjects: string[] } | Err
  // nd() both; seat /^\d{1,8}$/, pin /^\d{4,8}$/ else 'اكتب رقم الجلوس والرقم السري بالأرقام'
  // 5 failures per seat within 900 s (CacheService key 'fail_'+seat) -> 'محاولات خاطئة كثيرة، حاول بعد ربع ساعة'
  // success: ST[4] = new Date(), ST[5] += 1, clear the failure key
teacherLogin(codeOrPhone: string, pin: string): { ok: true; token: string; teacherId: string; name: string; role: 'owner' | 'general_supervisor' | 'class_supervisor' | 'teacher' | 'assistant' } | Err // V3; per-teacher throttle key 'fail_T_' + teacherId (never shared 'fail_T'); PIN 6–8 digits

// ---- student (token of a student, or 'T' acting as the preview student, seat 0)
boot(token, cv: string, previewScope?: { classId: string; subjectId: string }): { ok: true; seat: number; name: string; classId: string; preview?: true; cv: string;
  subjects: { id: string; name: string; shortName?: string; kind: 'علمي' | 'تلاوة'; term: number; dailySize: number; masteryGoal: number; blueprint?: Blueprint }[];
  manifestUrl: string | null;        // 'content/manifest.json' in hybrid mode; null in small-course Sheets-only mode
  delta: Record<string, { upserts: Item[]; disabled: string[] }>; // teacher-added, edited, disabled & masked xo items per subject
  content: string | null;            // JSON string of Content in Sheets-only fallback mode; null in hybrid mode or when cv matches
  state: string | null;              // STATE JSON column (it, days, mocks only; q and cur stay strictly client-local)
  exams: Exam[];                     // active exams + any exam this seat attempted (including soft-deleted), strictly filtered to student.classId & active subjects
  att: Record<string, Attempt>;      // this seat's exam attempts; details/answers only when reveal
  studentAtt: { overall: number; bySubject: Record<string, { pct: number; attended: number; total: number }> }; // student's read-only attendance summary
  recitationLog?: Record<string, { date: string; p?: string; g?: string; note?: string }[]>; // V3.6: last 12 read-only recitation entries per 'تلاوة' subject for this seat
  manualGrades?: { id: string; date: string; subjectId: string; kind: 'تحريري' | 'شفوي' | 'تطبيق عملي'; title: string; score: number; max: number; pct: number; note?: string }[]; // V3.7: strictly this seat's own manual grades
  studentFiles?: MediaMeta[];        // V3.8: strictly this seat's own uploaded exam/file photos (lazy-fetched via getMedia)
  guideUrl?: string;                 // V3.6: optional role-scoped help guide URL from Settings
  notifs: Notif[]; unread: { msgs: number; notifs: number }; now: number } | Err
poll(token, since: number): { ok: true; now: number; notifs: Notif[]; exams: Exam[] | null;   // NEW
  unread: { msgs: number; notifs: number } } | Err        // exams non-null only if any exam changed since `since`
saveProgress(token, p: { events: Ev[]; mocks: MockRes[]; sum: Summary; state: string }): { ok: true } | Err
  // Ev = { ts, id, l, t, r: 0..1, m: mode }; at most 500 per call; MockRes deduped by id; server merges incoming state JSON with existing STATE JSON using the same max-attempts merge rule inside LockService so two devices never overwrite each other.
startExam(token, examId): { ok: true; startedAt: number; end: number; now: number }
                       | { ok: true; done: true; att: Attempt; now: number } | Err
  // Must enforce canAccessStudent_(seat, exam), reject !exam.active or (exam.dl && now > exam.dl), and be idempotent: if an unsubmitted RES row exists, return its original startedAt and end.
submitExam(token, examId, answers: Record<string, Answer>): { ok: true; att: Attempt; now: number } | Err
  // Must enforce canAccessStudent_(seat, exam) before scoring or writing.
getMessages(token, mode?: 'all', scope?: { classId?: string; subjectId?: string }): { ok: true; messages: Msg[] } | Err // NEW; staff 'all' mode filters strictly by canAccess_ / teacher_id
postMessage(token, m: { to?: 'all' | string | string[]; classId?: string; subjectId?: string; kind: 'pin' | 'msg' | 'reply'; text: string;
  replyTo?: string; clientMsgId?: string; mediaId?: string; alsoWhatsApp?: boolean }): { ok: true; message: Msg } | Err // idempotent on clientMsgId; V3.8 optional mediaId (staff only, verified msg_img in scope)
getMedia(token, mediaId: string): { ok: true; mime: string; b64: string; caption?: string } | Err // V3.8/V3.9; authenticated DriveApp read (student_file: own seat or authorized staff; msg_img: visibleTo_ or authorized staff); V3.9 caches msg_img < 90 KB in CacheService (6 h) and client caches fetched media in Cache API
markRead(token, r: { msgs?: number; notifs?: number; replyIds?: string[] }): { ok: true } | Err  // NEW

// ---- teacher only (token 'T'; anything else -> {ok:false, auth:true})
getTeacherDashboard(token, scope?: { classId?: string; subjectId?: string }): { ok: true; updatedAt: number; assignments; scope; lessons; students: StudentRow[]; exams: Exam[];
  // If scope is omitted, defaults to the staff member's first assignment (or first active class/subject for owner/general_supervisor).
  results: ResultRow[]; manualGrades: ManualGradeRow[]; studentFiles: MediaMeta[]; latest: LatestExam | null; unreadReplies: number; appUrl: string } | Err
addStudent(token, s: { name: string; phone: string; classId: string }): { ok: true; student: { seat: number; name: string; pin: string; phone: string; classId: string } }
  | { ok: false; msg: string; dup?: { seat: number; name: string } }                  // NEW; checks canAccess_(auth, s.classId, null, 'student_edit')
addStudents(token, list: { name: string; phone: string; classId?: string }[], defaultClassId?: string): { ok: true; added: object[]; skipped: { i: number; msg: string }[] }  // NEW; checks student_edit per classId
updateStudent(token, seat: number, patch: { name?: string; phone?: string; active?: boolean; regenPin?: true }):
  { ok: true; student: StudentRow } | Err                                             // NEW
saveExam(token, e: Partial<Exam> & { title: string; ids: string[] }): { ok: true; exams: Exam[] } | Err
deleteExam(token, examId): { ok: true; exams: Exam[] } | Err   // soft-deletes EX (مفعّل = 'محذوف') so attempted student results never become orphaned
saveQuestion(token, q: { l: number; t: 'tf' | 'mcq' | 'multi' | 'ord'; q: string; a: boolean | string | string[];
  c?: string; d?: string[]; e?: string; review: boolean }): { ok: true; item: Item; cv: string } | Err  // NEW
resetPreviewAttempt(token, examId): { ok: true } | Err        // NEW; deletes only the seat-0 row
saveAttendance(token, p: { date?: string; classId: string; subjectId: string; seats: (number | string)[]; excused?: (number | string)[]; note?: string; recitation?: Record<string, { p?: string; g?: 'ممتاز' | 'جيد جدًا' | 'يُعاد' }> }): { ok: true; date: string; count: number; totalLectures: number } | Err // V3 canonical store: ATT_SES (جلسات الحضور); V3.6 optional recitation map; V3.9 optional excused seats ('غائب بعذر', excluded from harsh absence reminders); enforces canAccess_(..., 'attendance')
updateQuestion(token, id: string, patch: { q?: string; a?: boolean | string | string[]; c?: string; d?: string[]; e?: string; active?: boolean }): { ok: true; item: Item | null; cv: string } | Err // NEW V2.1; preserves exam-only xo flag when disabling ('امتحان' -> 'لا_امتحان') and re-enabling ('لا_امتحان' -> 'امتحان') so xo answers never leak into study Content
saveManualGrade(token, g: { id?: string; date: string; classId: string; subjectId: string; kind: 'تحريري' | 'شفوي' | 'تطبيق عملي'; title: string; max: number; scores: Record<string, { s: number | string | null; n?: string }>; note?: string; notify?: boolean }): { ok: true; grade: ManualGradeRow } | Err // V3.7; enforces canAccess_(..., 'exam_q'); normalizes Arabic digits via nd(); validates 0 <= s <= max; omits null/ungraded seats; LockService + invalidates grades_v
deleteManualGrade(token, id: string): { ok: true } | Err // V3.7; enforces canAccess_(..., 'exam_q'); deletes row inside LockService + invalidates grades_v

interface ManualGradeRow { id: string; date: string; classId: string; subjectId: string; teacherId: string; kind: 'تحريري' | 'شفوي' | 'تطبيق عملي'; title: string; max: number; scores: Record<string, { s: number; n?: string }>; note?: string }
uploadMedia(token, m: { kind: 'student_file' | 'msg_img'; classId: string; subjectId: string; seat?: number; refId?: string; caption?: string; mime: 'image/jpeg' | 'image/webp' | 'image/png'; b64: string }): { ok: true; media: MediaMeta } | Err // V3.8; enforces canAccess_(..., kind==='student_file' ? 'exam_q' : 'message'); rejects non-image MIME or decoded > 300 KB; saves blob in private MEDIA_FOLDER_ID; LockService + invalidates media_v
deleteMedia(token, mediaId: string): { ok: true } | Err // V3.8; enforces canAccess_; sets محذوف='نعم', trashes Drive file, invalidates media_v
interface MediaMeta { id: string; ts: number; kind: 'student_file' | 'msg_img'; classId: string; subjectId: string; seat?: number; refId?: string; teacherId: string; caption?: string }

interface StudentRow { seat: number; name: string; classId: string; pin?: string /* returned ONLY when caller has student_edit/admin */; phone: string; active: boolean;
  status: 'active' | 'never' | 'nosolve' | 'stale' /* scoped to active subject */; logins: number; lastLogin: number; att: number /* active subject % */;
  attOverall: number /* all class subjects % */; attN: number; answers: number; acc: number | null /* % */; lastAct: number; seen: number; mastered: number;
  overall: number /* % */; lessons: number[] /* % per lesson */; days: number; streak: number;
  mocks: number; bestMock: number | null; addedAt: number }
interface ResultRow { id: string; seat: number; status: 'started' | 'done'; late: boolean; start: number; end: number;
  score: number; max: number; pct: number; mins: number; details: number[] | null; preview: boolean }
interface LatestExam { id: string; title: string; entered: number; submitted: number; startedNotSubmitted: number;
  activeStudents: number; avgPct: number | null; dl: number }


```

Status rule for `StudentRow.status` (seat 0 excluded): `logins === 0 && answers === 0` → `never`; `answers === 0` → `nosolve`; last answer older than `stale_days` → `stale`; otherwise `active`.

`LatestExam` = the exam with the greatest `created` **within the active `(scope.classId, scope.subjectId)`**. `entered` = distinct active seats (≠ 0) that have a `RES` row for it; `submitted` = those with an end time; `startedNotSubmitted = entered − submitted`; `activeStudents` = count of active students; `avgPct` = mean `pct` of submitted rows.

## 8. Core algorithms

These functions are normative: implement them with exactly this behavior. They are taken from the reference app; lines marked NEW are additions.

```
// ---------- normalization and dates
const nd = s => String(s ?? '').trim()
  .replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
  .replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d));
const today = () => { const d = new Date(); return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5); };

// ---------- spaced repetition (client)
const IV = [0, 1, 2, 4, 7, 15];                       // days per box 0..5
// S.it[id] = { b: box, d: due day, n: attempts, c: summed score, l: last day, w: last score }
function grade(it, r, mode) {                         // r in [0,1]
  const t = today(), s = S.it[it.id] || { b: 0, d: t, n: 0, c: 0, l: 0 };
  if (r >= 0.8) s.b = s.n === 0 ? 2 : Math.min(5, s.b + 1);
  else if (r >= 0.5) s.b = Math.max(1, s.b);
  else s.b = 0;
  s.d = t + (s.b === 0 ? 1 : IV[s.b]); s.n++; s.c = Math.round((s.c + r) * 100) / 100; s.l = t; s.w = r;
  S.it[it.id] = s; S.days[t] = (S.days[t] || 0) + 1;
  S.q.push({ ts: Date.now(), id: it.id, l: it.l, t: it.t, r: Math.round(r * 100) / 100, m: mode });
  saveLocal(); if (S.q.length >= 6) flush();
}
const box = id => S.it[id] ? S.it[id].b : 0;
// Precomputed indices on content load (O(1) lookup for 10,000+ items): BY_LESSON[l] = study items of lesson l; SUBJ_LESSONS[subjId] = Set of lesson numbers.
const activeItems = () => (C.subjects && C.subjects.length > 1 && SUBJ_ID) ? C.items.filter(i => SUBJ_LESSONS[SUBJ_ID]?.has(i.l)) : C.items;
const studyItems = () => activeItems().filter(i => !i.xo && (!UNLOCKED_SET || UNLOCKED_SET.has(i.l))); // excludes exam-only and locked untaught lessons (V3.5)
const lessonMastery = n => { const xs = (BY_LESSON[n] || []); return xs.length ? xs.reduce((a, i) => a + box(i.id) / 5, 0) / xs.length : 0; };
// summary: computed strictly over studyItems() (never xo items): seen = records in studyItems(); mastered = box >= 4; overall = mean(box/5);
// lessons = lessonMastery per lesson; days = count of S.days keys; streak = consecutive days ending today (or yesterday)
const dueList = () => studyItems().filter(i => S.it[i.id] && S.it[i.id].d <= today())
  .sort((a, b) => S.it[a.id].d - S.it[b.id].d || box(a.id) - box(b.id));
const freshList = () => studyItems().filter(i => !S.it[i.id] && i.t !== 'sc').sort((a, b) => a.l - b.l || freq(b) - freq(a));
function dailyQueue(n) {                              // interleave due and fresh, due first
  const d = dueList().slice(0, n), f = freshList().slice(0, Math.max(0, n - d.length)), q = [];
  while (d.length || f.length) { if (d.length) q.push(d.shift()); if (f.length) q.push(f.shift()); }
  return q;
}
// session: grade only the first attempt of an item; if r < 0.5 and queue length < 60, append the item once more

// ---------- weighted pick (mock exams, final exam draft, auto exam draw)
const wpick = (arr, n) => arr.map(x => ({ x, k: Math.random() * (1 + freq(x)) + (x.trap ? 0.4 : 0) }))
  .sort((a, b) => b.k - a.k).slice(0, n).map(o => o.x);

// ---------- per-type scoring
// study mode, tf: statement true -> 1 if 'صح' else 0.
//   statement false -> 'صح' = 0; 'خطأ' -> choose the correction among shuffle([c, d[0], d[1]]): right = 1, wrong = 0.5
const multiScore = (it, sel) => { const ok = it.a.filter(x => sel.has(x)).length; const bad = [...sel].filter(x => !it.a.includes(x)).length; return Math.max(0, (ok / it.a.length) - (bad / Math.max(1, it.d.length))); }; // selecting all options yields 0, never 0.67
function lisLen(a) { const t = []; a.forEach(x => { let lo = 0, hi = t.length; while (lo < hi) { const m = (lo + hi) >> 1; if (t[m] < x) lo = m + 1; else hi = m; } t[lo] = x; }); return t.length; }
const ordScore = (it, picked) => lisLen([...new Set(picked)].map(x => it.a.indexOf(x)).filter(i => i >= 0)) / it.a.length;
const diaScore = (it, v) => (it.spots.filter(s => v?.spots?.[s.n] === s.lab).length + (v?.name === it.name ? 1 : 0)) / (it.spots.length + 1);
// card, cmp: self-rating buttons 'عرفتها' = 1, 'جزئيًا' = 0.5, 'لم أعرفها' = 0
// sc: student ticks model points they wrote: r = ticked / pts.length (shown also as r*5 out of 5)

// ---------- timed exams (server, scoreItem_) : one mark per item
function scoreItem_(it, a) {
  if (!it || a == null || a === '') return 0;
  const tfAns = x => (x === true || x === 'صح') ? true : (x === false || x === 'خطأ') ? false : null;
  if (it.t === 'tf') { const v = tfAns(a); return v === null ? 0 : (v === it.a ? 1 : 0); } // accepts boolean or 'صح'/'خطأ'
  if (it.t === 'mcq') return a === it.a ? 1 : 0;
  if (it.t === 'multi') return multiScore(it, new Set(a || []));
  if (it.t === 'ord') return ordScore(it, a || []);
  if (it.t === 'dia') return diaScore(it, a);
  return 0;                                                          // card, cmp, sc are never in timed exams
}
const examEnd_ = (e, start) => { let end = e.dur ? start + e.dur * 60000 : 0; if (e.dl) end = end ? Math.min(end, e.dl) : e.dl; return end; };
// Late policy: submittedAt <= end + exam_grace_sec*1000 -> on time; <= end + 15*60000 -> accepted as 'سلّم (متأخر)' (late: true, scored normally with teacher badge); > end + 15*60000 -> rejected {ok:false, msg:'انتهى وقت التسليم'}. details[k] = round2(score); score = round2(sum); pct = score / ids.length.

// ---------- mock exam (client), driven by Settings.mock_blueprint
// per part: pool = studyItems() of part.type; if pool.length < part.count, emit warning and scale actual section max to (pool.length * m) so mock total always matches picked items accurately; m = part.marks / part.count
// tf: true stmt & 'صح' -> m; false stmt & 'خطأ' -> m/2 now + m/2 if the student ticks "my correction matches" at grading; else 0
// multi: m * multiScore | cmp: m * selfRating(1 | 0.5 | 0) | dia: m * diaScore | sc: m * ticked / pts.length
const r4 = x => Math.round(x * 4) / 4;   // each section and the total are rounded to 0.25
// after grading, feed every item to grade(it, r, 'exam'); tf r = 1 (true stmt right, or false stmt with confirmed fix), 0.5 (false stmt, fix not confirmed), 0

// ---------- accounts (server) NEW
function nextSeat_(rows, firstSeat) { const s = rows.map(r => Number(nd(r[0]))).filter(n => n > 0); return s.length ? Math.max(firstSeat, Math.max(...s) + 1) : firstSeat; }
function newPin_(used, len) {
  const lo = 10 ** (len - 1);
  for (let k = 0; k < 500; k++) {
    const p = String(lo + Math.floor(Math.random() * 9 * lo));
    // Reject duplicates, repeated digits (e.g. 1111), and ascending/descending runs (e.g. 1234, 4321)
    if (!used[p] && !/^(\d)\1+$/.test(p) && !'0123456789'.includes(p) && !'9876543210'.includes(p)) return p;
  }
  throw new Error('تعذّر توليد رقم سري فريد');
}
const phoneOk = p => /^01[0125]\d{8}$/.test(nd(p).replace(/\D/g, ''));

// ---------- WhatsApp (client)
function waNum(p) {
  let d = nd(p).replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.length === 11 && d[0] === '0') d = '20' + d.slice(1); else if (d.length === 10 && d[0] === '1') d = '20' + d;
  return /^20\d{10}$/.test(d) ? d : '';
}
const waLink = (num, text) => 'https://wa.me/' + num + '?text=' + encodeURIComponent(text);
const waShare = text => 'https://wa.me/?text=' + encodeURIComponent(text);   // NEW: lets the teacher pick the group
const firstName = name => String(name || '').trim().split(/\s+/)[0] || '';
const shuffle_ = arr => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const fillVars = (tpl, s, ctx = {}) => Object.entries({ '{الاسم}': firstName(s.name), '{first}': firstName(s.name), '{الاسم_الكامل}': s.name, '{رقم_الجلوس}': String(s.seat), '{seat}': String(s.seat), '{pin}': s.pin || '', '{الرابط}': APP_URL, '{URL}': APP_URL, '{course_name}': ctx.courseName || C.course.name, '{course_code}': C.course.code, '{app_title}': C.course.title, '{SIGN}': C.course.signature, '{overall}': String(s.overall ?? 0), '{att}': String(s.att ?? 0), '{attN}': String(s.attN ?? 0), '{mastered}': String(s.mastered ?? 0), '{total}': String(ctx.total ?? 0), '{acc}': String(s.acc ?? 0), '{answers}': String(s.answers ?? 0), '{bestMock}': String(s.bestMock ?? 0), '{mock_total}': String(ctx.mockTotal ?? 20), '{relDays}': ctx.relDays || '', '{title}': ctx.title || '', '{n}': String(ctx.n ?? 0), '{dur}': String(ctx.dur ?? 0), '{dl}': ctx.dl || '', '{score}': String(ctx.score ?? 0), '{max}': String(ctx.max ?? 0), '{pct}': String(ctx.pct ?? 0) }).reduce((t, [k, v]) => t.replaceAll(k, v), tpl);
// Canonical builders buildWaText(key, s, ctx) assemble exact templates ('remind' | 'result' | 'login' | 'notice' | 'examRes' | 'lessonOpen' | 'manualRes') using fillVars for byte-exact T19/T47/T50 verification.


```

WhatsApp message templates (exact text; `\n` = new line; `{SIGN}` = `Settings.signature`, `{URL}` = `Settings.app_url`):

```
remind:  السلام عليكم يا {first}،\nتذكير بمراجعة {course_name} ({course_code}) على التطبيق.\n
         + (lastAct ? 'آخر مراجعة لك كانت {relDays}، وإتقانك الآن {overall}%.\n'
                    : 'لم تبدأ المراجعة على التطبيق بعد، وتكفيك ربع ساعة يوميًا.\n')
         + per open exam not submitted: '\nمطلوب منك امتحان «{title}»: {n} أسئلة[ في {dur} دقيقة][، متاح حتى {dl}].\n'
         + '\nرابط التطبيق: {URL}\nرقم الجلوس: {seat}\nالرقم السري: {pin}\n\n{SIGN}'
result:  السلام عليكم يا {first}،\nتقرير متابعتك في {course_name} ({course_code}):\n
         - نسبة الحضور: {att}% ({attN} من المحاضرات)\n- الإتقان على التطبيق: {overall}%، أتقنت {mastered} سؤالًا من {total}\n
         [- نسبة إجاباتك الصحيحة: {acc}% من {answers} إجابة\n]   (only if answers > 0)
         [- أفضل امتحان تجريبي: {bestMock} من {mock_total}\n]   (only if mocks > 0)
         [- امتحان «{title}»: {score} من {max} ({pct}%)\n]   (one line per submitted timed exam)
         \n{SIGN}
login:   السلام عليكم يا {first}،\nهذه بيانات دخولك على تطبيق {app_title}:\nالرابط: {URL}\nرقم الجلوس: {seat}\nالرقم السري: {pin}\nاحتفظ بالرقم السري لنفسك ولا تعطه لأحد.\n\n{SIGN}
notice:  السلام عليكم يا {first}،\nامتحان جديد في {course_name}: «{title}»\nعدد الأسئلة: {n}
         [\nالمدة: {dur} دقيقة تبدأ من ضغطك على «ابدأ»][\nمتاح حتى: {dl}]
         \nتجده في تبويب «امتحان» بعد الدخول برقم جلوسك.\nالرابط: {URL}\n\n{SIGN}
examRes: السلام عليكم يا {first}،\nنتيجتك في امتحان «{title}»: {score} من {max} ({pct}%).[\nسُلّم بعد انتهاء الوقت.]
         \nتجد التصحيح في تبويب «امتحان» على التطبيق.\n\n{SIGN}
         (not submitted: 'لم تسلّم امتحان «{title}» بعد.' + availability line + URL)
lessonOpen: السلام عليكم يا شباب،\nتم فتح الدرس {n}: «{title}» في مادة {course_name} على التطبيق.\nيمكنكم البدء في مراجعته والتدرب عليه الآن.\nالرابط: {URL}\n\n{SIGN}
manualRes:  السلام عليكم يا {first}،\nدرجتك في {kind} «{title}» ({course_name}): {score} من {max} ({pct}%).[\nملاحظة الأستاذ: {note}]\n\n{SIGN}


```

`first` = first word of the name; `relDays(ms)` = `اليوم` | `أمس` | `منذ يومين` | `منذ N أيام` (3–10) | `منذ N يومًا` (> 10); dates via `toLocaleString('ar-EG', {weekday:'long', day:'numeric', month:'long', hour:'numeric', minute:'2-digit'})`.

## 9. Student client

One HTML file, vanilla JS (no framework, no build step), CSS inline, fonts `Readex Pro` (headings) and `IBM Plex Sans Arabic` (text) from Google Fonts with `Tahoma, sans-serif` fallback. Every value rendered from data goes through `esc()` (escapes `& < > " '`).

**Design tokens** (CSS custom properties; dark values under `prefers-color-scheme: dark`):

```
:root{--bg:#FAFBF9;--ink:#13201A;--mut:#52635A;--line:#DCE6E0;--soft:#F1F6F3;--card:#FFFFFF;--g:#0F5132;--g2:#146C43;
 --gfield:#0F5132;--onG:#FFFFFF;--gold:#C89B3C;--y:#F4BF14;--yink:#3B2C00;--ok:#108A5A;--okbg:#E3F5EC;--no:#D23F3F;--nobg:#FDEAEA;
 --part:#B7791F;--partbg:#FDF3DC}
/* dark */ {--bg:#0C1310;--ink:#E6EFE9;--mut:#9CB0A5;--line:#24342C;--soft:#141F1A;--card:#121C17;--g:#3FCF95;
 --g2:#5BE0AA;--gfield:#0D3B2A;--onG:#EAFFF5;--gold:#F6C935;--y:#F6C935;--yink:#2B2000;--ok:#4FD496;--okbg:#10301F;--no:#FF7070;
 --nobg:#3A1515;--part:#F0B44A;--partbg:#33270C}


```

Layout (unified with §16.8): sticky header `56px` (brand/back, class-subject switcher pill, sync status, bell with badge, profile button); content column max `860px` with side padding `max(5vw,16px)`; fixed bottom tab bar `62px` with 22px SVG icons and `12px` labels; buttons min-height `44px` (`48px` primary).

**localStorage** (every access in try/catch; on failure keep the token in memory):

| key | value | 
| ----- | ----- | 
| `{APP_KEY}_tok` | \`{t, seat, name, role: 's' | 
| `{APP_KEY}_content` | `{cv, json}` | 
| `{APP_KEY}_s_{seat}` | state `S` | 
| `{APP_KEY}_ex_{seat}_{examId}` | timed-exam draft `{a, ord, op}` (answers, shuffled order, shuffled options) | 
| `{APP_KEY}_exa_{seat}_{examId}` | submitted answers (used when the server withholds them) | 
| `{APP_KEY}_exg_{seat}_{examId}` | `1` once the revealed exam was fed to the SRS | 
| `{APP_KEY}_subj_id` | active `subject_id` when student has >1 active subjects (V3.1) | 

State: `S = {v:1, u, it:{}, days:{}, mocks:[], q:[], mq:[], cur:null}`. `merge(local, server)`: per item keep the record with the larger `n` (tie: larger `l`); `days` max per key; `mocks` union by `id` sorted by `ts`; queues and `cur` from local.

**Sync.** `flush()` sends `{events: S.q.slice(0,300), mocks: S.mq, sum: summary(), state: JSON.stringify({v,u,it,days,mocks})}` and removes what was sent on success. Triggers: 6 queued events, `visibilitychange` to hidden, every 60 s while the queue is non-empty, end of a session, end of a mock. Header status: green dot `محفوظ`, yellow dot `N للحفظ`, red dot `غير متصل`.

**Boot.** Read token → none: login screen. Else `boot(token, cachedCv)`; a string `content` replaces the cache. On network failure with cached content and local state, run offline with status `غير متصل`. `auth` error → logout. Start `poll` every `poll_seconds` while the page is visible, and once on `visibilitychange` to visible.

**Login screen.** Default (student): Seat (`type=tel`, maxlength 8) and PIN (`type=password`, inputmode numeric). Link `دخول المعلم / المشرف` switches to staff mode showing `كود المعلم أو رقم الهاتف` (`type=text`) + `الرقم السري (6–8 أرقام)` and calls `teacherLogin(codeOrPhone, pin)`.

**Multi-subject selector & switcher (V3):** When the student's active subjects (`boot.subjects.length`) > 1, show a subject picker on first entry (if `{APP_KEY}_subj_id` is unset) and a compact subject-switcher pill in the header. Switching subjects updates `{APP_KEY}_subj_id` and scopes `home` (mastery figure, daily queue, stats), `study`, `practice`, `maps` and mock exams to the active subject while keeping timed exams and teacher messages accessible across subjects. When `Content.subjects.length <= 1`, bypass the selector completely.

**Tabs** (`data-tab`): `home` الرئيسية · `study` ذاكر · `practice` تدرّب · `maps` المشجرات · `exam` امتحان · `teacher` الأستاذ (NEW). Switching tabs stops any running timer locally (the server clock keeps running).

1. **home:** greeting `أهلًا يا {first}` and `أتقنت {mastered} من {total} سؤالًا`; yellow alert for the first pending timed exam with `ابدأ`/`أكمل`; mastery figure (`peaks`: one Gaussian peak per lesson when active subject has ≤ 16 lessons, automatically falling back to horizontal `bars` when > 16 lessons so 360px screens stay legible; dashed goal line at `mastery_goal`, tap → that lesson; empty-state caption when every lesson < 2%); daily review card (`dailyQueue(daily_size)` count, due vs new, button `ابدأ` or disabled `أنهيت اليوم`); 3 stats (streak, overall %, 7-day accuracy = mean `w` of items with `l` in the last 7 days); compact client-side achievement badges (NEW V2.1, computed from local `S` + attendance with zero server overhead: أول درس متقن `lessonMastery ≥ 0.8`, سلسلة 7 أيام `streak ≥ 7`, صياد الفخاخ `≥ 10 mastered traps`, حضور منتظم `att ≥ 90%`); 4 shortcuts (traps, most frequent, my mistakes, mock exam).

2. **study:** lesson grid with mastery bars; lesson page groups in this order: card `أفكار وتعريفات وعلل`, cmp `مقارنات`, dia `الرسومات`, tf `عبارات صح وخطأ (بعد التصويب)`, multi `أكمل`, ord `خطوات بالترتيب`, mcq `حقائق سريعة`, sc `أسئلة المقال`; each sorted by `freq` desc, with source badges (exam sources highlighted) and a `فخ متكرر` badge; button `تدرّب على الدرس` (15 items of the lesson, lowest box first).

3. **practice:** quick modes: daily; traps (15 random trap items); most frequent (`freq >= 2`, not sc, top 15); my mistakes (items whose last `w < 0.8`, 15 random); custom (lesson chips, type chips except sc, count 10/15/25/40, live pool count).

4. **session runner:** progress bar, `✕ إنهاء`, one item at a time, per-type interaction and scoring from section 8, feedback panel (`إجابة صحيحة` r ≥ 0.99, `صحيحة جزئيًا` r ≥ 0.5, else `إجابة خاطئة`) with correction, explanation and sources; sticky `التالي` above the tab bar. End screen: mean %, counts, wrong items rendered as study facts, `جلسة أخرى`, `الرئيسية`.

5. **maps:** one button per tree; nested nodes with connector lines; points as bullets.

6. **exam:** teacher's timed exams first (status chip, `ابدأ`/`أكمل`/`النتيجة`/`التصحيح`), then **«درجات التقييمات والاختبارات الشفوية والعملية»** (V3.7, read-only list of `boot.manualGrades` for the active subject showing kind badge `تحريري`/`شفوي`/`تطبيق عملي`, title, date, `score / max`, `%`, and optional teacher note, plus any linked exam sheet photos from `boot.studentFiles` with tap-to-zoom lightbox via `getMedia`, V3.8), then the mock exam (blueprint table, start or continue the saved one, history table). Timed-exam runner: rules screen → `startExam` → countdown from server `end` corrected by `CLOCK = now − Date.now()`, red in the last 60 s; question palette; answers saved on every change; two-tap manual submit; auto-submit at 0; retry screen if submit fails; result screen (score, %, minutes, late flag, per-item review when `reveal`).

7. **teacher (NEW):** pinned guidance first, then messages newest first; reply box under each; unread badge on the tab; opening the tab calls `markRead({msgs: now})`. Details in section 11.

## 10. Teacher client

Same HTML file and design tokens as section 9. Mode is stored in `{APP_KEY}_mode` = `teacher` | `preview`; the token record is `{t, name, role: 't'}` (no seat). Teacher mode also loads Content with `boot(token, cachedCv)` (same cache key) so the exam builder can browse the bank; the student fields of that reply are ignored in teacher mode.

**Header:** brand + course code, `حُدّث منذ {n} د` with a refresh button, button `تجربة كطالب`, button `خروج`. **Refresh:** `getTeacherDashboard` on entry, on the refresh button, on `visibilitychange` to visible, every `2 × poll_seconds` s while visible, and after every successful mutation. Keep the last reply in memory as `D`.

**Bottom tabs (4):** `t-home` الرئيسية · `t-students` الطلاب · `t-exams` الامتحانات · `t-msgs` الرسائل (badge = `D.unreadReplies`).

**Shared UI rules:** destructive or irreversible buttons use a two-tap confirm (first tap turns the label into `تأكيد؟` for 3 s); never use `alert/confirm/prompt`; a toast (3 s, bottom) reports success or the server `msg`; every list renders from `D` with `esc()`; seat `0` never appears in any teacher list, count or average except where this section says so.

### 10.1 Home (`t-home`)

Order on screen, top to bottom:

1. **Latest exam card (NEW, always first).** From `D.latest`. Large figure `{entered} / {activeStudents}` with caption `دخلوا الامتحان الأخير «{title}»`; a progress bar of `entered / activeStudents`; three small figures `سلّم {submitted}` · `بدأ ولم يسلّم {startedNotSubmitted}` · `لم يدخل {activeStudents − entered}`; `متوسط الدرجات {avgPct}%` (or `—`); deadline line `متاح حتى {dlTxt}` or `بلا موعد إغلاق`. Buttons: `تذكير من لم يدخل` (WhatsApp composer, template `notice`, recipients = active students with no `RES` row for that exam), `إرسال النتائج` (template `examRes`, recipients = students who submitted), `التفاصيل` (opens 10.3 results view). When `D.latest` is null: `لم تنشئ امتحانًا بعد` and a button `أنشئ امتحانًا`.

2. **Class figures:** active students; used the app in the last 7 days (`lastAct` within 7 days); mean `overall`; mean attendance.

3. **Status chips** with counts: `نشط` (active), `لم يدخل أبدًا` (never), `دخل ولم يحل` (nosolve), `متوقف` (stale, no activity for `stale_days`). Tapping a chip opens `t-students` filtered by it.

4. **Quick actions:** `إضافة طالب`, `رسالة للمجموعة` (composer in group mode), `تذكير المتأخرين` (recipients = active students with a valid phone whose status is never/nosolve or whose `lastAct` is older than `remind_idle_days`), `امتحان جديد`, and a full-width primary button **`📋 تسجيل حضور محاضرة اليوم`** (NEW V2, opens the attendance modal in 10.2).

### 10.2 Students (`t-students`)

* Search box (matches `nd(seat)` or a normalized name substring), filter chips (`الكل`, the four statuses, `بلا هاتف صالح`, `موقوف`), sort (`الاسم`, `رقم الجلوس`, `الإتقان ↓`, `آخر نشاط`).

* Row: seat, name, status chip, `overall`%, `lastAct` as `relDays` (`اليوم`, `أمس`, `منذ {n} أيام`, `لم يبدأ`), a WhatsApp icon (disabled when `waNum(phone) === ''`), and a ✓ when a WhatsApp message to that seat was opened today (`{APP_KEY}_wa_{YYYY-MM-DD}` = `{seat: kinds[]}`).

* Student sheet (tap a row): every `StudentRow` field, per-lesson bars, that seat's timed & manual exam results, **«مرفقات وصور الطالب»** (V3.8: button `رفع صورة امتحان/ملف` with `<input type="file" accept="image/*">`, automatic client-side `<canvas>` compression to max `1280px` & `≤ 250 KB`, optional caption & manual-grade link, lazy thumbnail gallery with zoom lightbox and two-tap `حذف` → `deleteMedia`), PIN masked `••••` with `إظهار`, and buttons `تذكير` (remind), `النتيجة` (result), `بيانات الدخول` (login), `تعديل` (name, phone), `رقم سري جديد` (two-tap → `updateStudent(seat, {regenPin: true})`, then show the new PIN and offer `إرسال بيانات الدخول`), `إيقاف` / `تفعيل` (`updateStudent(seat, {active})`).

**Add one student (NEW).** Button `إضافة طالب` opens a sheet with `الاسم` (required, trimmed, single spaces, at least 2 words) and `رقم الهاتف` (required, `phoneOk`). Errors appear under the field before any request. Submit calls `addStudent`; the button is disabled until the reply. On `dup`, show `يوجد طالب بنفس {الاسم|الرقم}: {seat} — {name}` with a link to that student. On success show a result card with the seat and PIN in large type and buttons `إرسال بيانات الدخول على واتساب` (`waLink(waNum(phone), login text)`), `نسخ البيانات` (seat, PIN and app URL as text), `إضافة طالب آخر`; the student list refreshes. The server picks the seat with `nextSeat_` and the PIN with `newPin_(used, pin_length)` inside `LockService.getScriptLock()` and writes `ST[7] = now`, `ST[8] = 'الأستاذ'`.

**In-app attendance recording (NEW V2 — teacher only).** Accessible from `📋 تسجيل حضور محاضرة اليوم` on `t-home` and `📋 تسجيل حضور` on `t-students`. Opens a modal containing: a `<input type="date">` defaulting to today (`YYYY-MM-DD`), a live counter `الحاضرون: {n} من {total}`, quick buttons `تحديد الكل` and `إلغاء الكل`, a scrollable checklist of all active students (seat `0` excluded, all pre-checked by default, each showing `{seat} — {name}` and current `{att}%`), and `حفظ الحضور`. Submitting calls `saveAttendance(token, { date, classId: SCOPE.classId, subjectId: SCOPE.subjectId, seats, note })`. On the server (inside `LockService.getScriptLock()`, enforcing `canAccess_(auth, classId, subjectId, 'attendance')`): upsert 1 row in `جلسات الحضور` (`ATT_SES`) keyed by `(date, classId, subjectId)` storing comma-joined present seats and total count; recompute subject `att` and `attOverall` cleanly without touching legacy `ATT`; return `{ ok: true, date, count, totalLectures }`. On success, show a toast and refresh `getTeacherDashboard`. Students never have write access to attendance.

**Add many students (NEW).** `إضافة مجموعة` opens a textarea: one student per line, name and phone separated by a comma, Arabic comma, tab or the last run of spaces before a digit sequence. The client parses into a preview table with a status per line (`جاهز`, `اسم ناقص`, `رقم غير صحيح`, `مكرر في القائمة`); the button `إضافة {n} طالبًا` sends only ready lines to `addStudents` (max 200 per call). The result table lists added students (seat, PIN, `إرسال` button per row) and skipped lines with the server reason; `إرسال بيانات الدخول للجميع` opens the WhatsApp composer with the `login` template for the added seats.

### 10.3 Exams (`t-exams`)

**List** (newest first): title, question count, `{dur} دقيقة` or `بلا وقت`, deadline, reveal mode, active switch (`saveExam({...e, active})`), counts `دخل {entered} · سلّم {submitted}`, buttons `النتائج`, `تعديل`, `إشعار واتساب`, `حذف` (two-tap → `deleteExam`; results rows are kept).

**Builder (NEW: manual questions next to the automatic draw).** Fields: `العنوان` (required, ≤ 80 chars), `المدة بالدقائق` (integer 0–300, 0 = untimed), `متاح حتى` (`datetime-local`, optional, must be in the future; send `dl` in ms and `dlTxt` = `toLocaleString('ar-EG', {weekday:'long', day:'numeric', month:'long', hour:'numeric', minute:'2-digit'})`), `عرض التصحيح` (`فور التسليم` = `now`, `بعد الموعد` = `after`, the second disabled without a deadline), `مفعّل`. The question list is an ordered array of ids (1–100) and is filled three ways that can be mixed freely:

1. **Automatic draw.** Choose lessons (chips, default all) and a count per type for the timed-exam types `tf`, `mcq`, `multi`, `ord`, `dia` (defaults 10, 5, 3, 2, 0; last values remembered in `{APP_KEY}_draw`). `اسحب` appends `wpick(pool, count)` per type, where pool = enabled items of that type and lessons not already in the list. Each drawn row has `↻` to replace that one item by another from the same lesson and type.

2. **Pick from the bank.** A searchable list of eligible items (filters: lesson, type, trap, `freq ≥ 2`), each showing the question and its answer; a checkbox adds or removes it, plus quick inline actions `تعديل` / `تعطيل` (two-tap confirm → `updateQuestion`, NEW V2.1) so the teacher can fix typos or disable a bank item without opening Google Sheets.

3. **Write a new question.** A form per type that mirrors `rowToItem_`: lesson (required); `tf`: statement, true/false, and when false a correction plus 2 wrong corrections; `mcq`: question, correct answer, at least 2 wrong answers; `multi`: question, at least 1 correct and 1 wrong option; `ord`: question and at least 2 steps written in the correct order; explanation optional. Checkbox `أضفه إلى بنك المراجعة أيضًا` sets `review`. `حفظ السؤال` calls `saveQuestion`; on success the returned item is merged into the cached Content, the cache `cv` is updated, and the id is appended to the list.

*Addendum to sections 5–6:* `saveQuestion` writes a `Q` row with `أضافه = 'الأستاذ'` and `تاريخ الإضافة = now`; `مفعّل` = `نعم` when `review` is true, `امتحان` when false. A row with `امتحان` is still in Content with `xo: true` (exam only) and every study, practice, daily, mock and draw pool filters it out with `!i.xo`, but timed exams can use it. Adding a question invalidates the content cache (new `cv`).

The selected list shows per row: order number, type badge, lesson, origin (`تلقائي` / `من البنك` / `جديد`), question text, answer; controls `↑` `↓` `✕`. Counter `{n} سؤالًا`. `حفظ` validates (title, 1–100 ids, duration range, future deadline) then calls `saveExam`. After saving, a sheet offers `إشعار واتساب` (composer, template `notice`) and `معاينة كطالب` (enters preview mode straight into this exam). The in-app notification is raised by the server (section 11).

**Manual grading (`رصد درجات يدوية` — NEW V3.7).** Accessible from `t-exams` (and as a quick action on `t-home`, including for `تلاوة` subjects). Opens a dedicated sub-view/modal where the teacher (or `owner`) selects: type (`تحريري` | `شفوي` | `تطبيق عملي`), title (`1..80` chars), date (default today), max score (`1..1000`, e.g., `20`), and enters each active student's score (`inputmode="decimal"`, Arabic/English digits normalized via `nd()`; blank = ungraded/absent, never auto-zeroed) plus an optional short per-student note (`≤ 120` chars). Displays live `رُصد: {n} من {total}` and class average `%`, an optional `إشعار الطلاب برصد الدرجات` checkbox (appends scoped `MSG` announcement), and `حفظ الدرجات` (`saveManualGrade`). Saved manual assessments list cleanly under `الدرجات اليدوية` with `تعديل`, `حذف` (two-tap → `deleteManualGrade`), and `إرسال النتائج على واتساب` (individual queue with `manualRes` template for graded students). Supervisors (`general_supervisor` / `class_supervisor`) and `assistant` view saved manual grades read-only in their scope (edit/delete buttons hidden and blocked server-side). Student profile sheets (`t-students`) also display the student's manual grades alongside timed exam results.

**Results view.** Summary: entered, submitted, not entered, mean / highest / lowest %. Table: seat, name (joined from `D.students`), status, `score / max`, %, minutes, late flag; sortable by any column. `أصعب الأسئلة`: for each question k, the mean of `details[k]` over submitted rows, ascending, with the question text. `لم يدخلوا`: names with an individual WhatsApp button and `تذكير الكل`. `إرسال النتائج`: composer with `examRes` for submitted seats. The teacher's own row (seat 0) is shown apart under `تجربة الأستاذ`, never counted, with `مسح محاولتي` (two-tap → `resetPreviewAttempt`).

### 10.4 WhatsApp composer

Opened with `(templateKey | 'custom', recipients: seat[])`. Two modes, switched by tabs at the top of the sheet:

* **`لكل طالب على حدة`** (individual). A recipients list with checkboxes; students without a valid number are listed apart as `بلا رقم صالح` and cannot be ticked. For a template the text is built per student by the section 8 builders; for `custom` the teacher writes the text with variable chips `{الاسم}` `{الاسم_الكامل}` `{رقم_الجلوس}` `{الرابط}` and it is filled with `fillVars`. A preview shows the text for the selected student. Sending is a queue: one button `افتح واتساب للطالب التالي ({k} من {n})` rendered as `<a href=waLink(...) target=_blank rel=noopener>` so each open is a real user tap (browsers block several opens from one tap). Each tap marks that seat in `{APP_KEY}_wa_{date}` and advances. The queue `{key, seats, i, text?}` is saved in `{APP_KEY}_waq` so it resumes if the page reloads after returning from WhatsApp. Labels say `فُتح` and never `أُرسل`.

* **`رسالة موحدة للمجموعة`** (NEW). One text for everyone; per-student variables are not allowed (if present, show `احذف المتغيرات الخاصة بكل طالب` and disable sending), `{الرابط}`, `{course_name}`, `{SIGN}` are allowed. Default texts: group reminder `السلام عليكم يا شباب،\nتذكير بمراجعة {course_name} على التطبيق، وتكفيكم ربع ساعة يوميًا.\nالرابط: {URL}\n\n{SIGN}` and, for an exam, the `notice` template without the greeting name. Buttons: `مشاركة على واتساب` (`waShare(text)`; WhatsApp lets the teacher pick the group), `فتح جروب المادة` (only when `wa_group_url` is set; opens the group so the teacher pastes), `نسخ النص`. Checkbox `أرسلها أيضًا داخل التطبيق` (default on) calls `postMessage({to: 'all', kind: 'msg', text})` before opening WhatsApp, which raises the in-app notification.

### 10.5 Messages (`t-msgs`)

Composer at the top: text (≤ 1000 chars, live counter), target `الكل` or chosen students (multi-select with search), kind `رسالة` (`msg`) or `توجيه مثبّت` (`pin`), optional **`إرفاق صورة`** picker (`accept="image/*"`, client-compressed via `<canvas>` to `≤ 1280px` & `≤ 250 KB`, uploaded via `uploadMedia({kind:'msg_img', ...})` with preview thumbnail & remove button before `postMessage`, V3.8), checkbox `نسخة على واتساب`. `إرسال` calls `postMessage`; then, if the checkbox is on, opens the composer in group mode (target all) or individual mode (chosen students) with the same text. Below: pinned guidance, then threads newest first. A thread = a teacher message and the student replies under it, grouped by student; unread replies are highlighted and counted; `تمييز كمقروء` calls `markRead({replyIds})`. The teacher answers one student inside a thread with `postMessage({to: seat, kind: 'msg', text, replyTo: rootId})`. Filter `غير المقروءة` / `الكل`. Replies from seat 0 are labelled `(تجربة الأستاذ)`. Hiding a message is `hideMessage` (section 11).

### 10.6 Preview as a student (`تجربة كطالب`)

Normative: the teacher must be able to live the full student experience with nothing simulated.

1. The button sets `{APP_KEY}_mode = 'preview'` and boots the student app (section 9) with the staff 4-part token plus `previewScope: { classId: SCOPE.classId, subjectId: SCOPE.subjectId }`. The server validates `canAccess_(auth, previewScope.classId, previewScope.subjectId, 'read')`, maps seat to `0` (`الأستاذ`) scoped strictly to `previewScope.classId` (never leaking other classes/teachers), and returns `preview: true`.

2. Everything works exactly as for a student: all 6 tabs, daily review, study, practice sessions with grading and SRS, mock exams, mind maps, timed exams (`startExam`, timer, auto-submit, `submitExam`, result and correction by the exam's reveal rule), the `الأستاذ` tab with replies, the bell and notifications. Progress syncs with `saveProgress` into `STATE` and `LOG` under seat 0; local keys use seat `0` (`{APP_KEY}_s_0`, `{APP_KEY}_ex_0_{examId}`, …).

3. The only differences: a sticky yellow strip under the header `وضع التجربة كطالب — تظهر باسم «الأستاذ»` with `العودة للوحة الأستاذ`; `login` counters are not touched; the result screen of a timed exam shows `مسح محاولتي وإعادة التجربة` (`resetPreviewAttempt`, then clear the local exam keys for seat 0).

4. Seat 0 is excluded from `D.students`, `D.latest`, status counts, averages, difficulty figures and every WhatsApp recipient list; its exam rows have `RES[13] = 'نعم'` and its messages `preview: true`.

5. Leaving preview: `flush()`, set the mode to `teacher`, refetch the dashboard, open `t-home`. A page reload keeps the current mode.

## 11. Messages and notifications (NEW)

### 11.1 Storage and visibility

All messages live in `MSG` (section 5). Column 3 `إلى` holds `all`, one seat, or several seats joined by commas (`12,15,18`); one row per send. Rows of kind `exam` are written by the server only and keep the exam id in column 6. Server-side helpers (normative):

```
const toList_ = to => String(to) === 'all' ? ['all'] : String(to).split(',').map(s => s.trim()).filter(Boolean);
const visibleTo_ = (m, seat, classId, activeSubjSet) => !m.hidden && (
  (m.from === 'T' && (!m.classId || m.classId === classId) && (!m.subjectId || !activeSubjSet || activeSubjSet.has(m.subjectId)) &&
    (toList_(m.to)[0] === 'all' || toList_(m.to).includes(String(seat)))) ||
  m.from === String(seat)); // strictly scoped to student's classId & active subjects

function notifsFor_(seat, msgs, exams, att, now, classId, activeSubjSet) { // derived on every read, never stored
  const out = [];
  msgs.filter(m => m.from === 'T' && m.kind !== 'pin' && visibleTo_(m, seat, classId, activeSubjSet)).forEach(m => out.push({
    id: 'n' + m.id, ts: m.ts,
    kind: m.kind === 'exam' ? 'exam' : (m.replyTo ? 'reply' : 'msg'),
    text: m.kind === 'exam' ? m.text : m.replyTo ? 'ردّ الأستاذ على رسالتك' : 'رسالة من الأستاذ: ' + m.text.slice(0, 80),
    target: m.kind === 'exam' ? 'exam:' + m.replyTo : 'msg:' + (m.replyTo || m.id) }));
  exams.filter(e => e.active && e.dl).forEach(e => {
    const done = att[e.id] && att[e.id].status === 'done';
    if (e.show === 'after' && done && now >= e.dl)
      out.push({ id: 'r' + e.id, ts: e.dl, kind: 'reveal', text: 'ظهر تصحيح امتحان «' + e.title + '»', target: 'exam:' + e.id });
    if (!done && now >= e.dl - 864e5 && now < e.dl)
      out.push({ id: 'c' + e.id, ts: e.dl - 864e5, kind: 'closing', text: 'يُغلق امتحان «' + e.title + '» ' + e.dlTxt, target: 'exam:' + e.id });
  });
  return out.filter(n => n.ts > now - 30 * 864e5).sort((a, b) => b.ts - a.ts).slice(0, 50);
}
// unread.msgs   = teacher rows visible to the seat with ts > seenMsgs   (ST[9])
// unread.notifs = notifsFor_(...) with ts > seenNotifs                  (ST[10])
// seat 0 keeps both stamps in Script Properties 'seen0_msgs', 'seen0_notifs'


```

### 11.2 Endpoint rules

* **Exam notices.** `saveExam` appends a `MSG` row `{from:'T', to:'all', kind:'exam', text:'امتحان جديد: «{title}» — {n} سؤالًا[، {dur} دقيقة][، متاح حتى {dlTxt}]', col 6: examId}` when an exam is created active or switches from inactive to active. `deleteExam` sets column 8 `نعم` on that exam's `exam` rows. Both write Script Property `EX_STAMP = now`.

* **`postMessage` by the teacher** (token `T`, kind `pin` or `msg`): text trimmed, 1–1000 chars; `to` = `'all'`, a seat, or an array of active seats (stored comma-joined); with `replyTo` it is the teacher's answer inside a student thread (then `to` must be that one seat). `alsoWhatsApp` is ignored by the server (the client opens the composer).

* **`postMessage` by a student** (or token `T` with kind `reply`, which acts as seat `0`): kind must be `reply`; `replyTo` must be the id of a teacher message visible to that seat, else `{ok:false, msg:'الرسالة غير موجودة'}`; text 1–500 chars; `to` forced to `T`; at most 10 replies per seat per hour (CacheService counter `rep_{seat}`, TTL 3600) else `أرسلت ردودًا كثيرة، حاول بعد قليل`. Students cannot start new threads.

* **`getMessages(token)`** returns the messages visible to the seat (seat `0` for `T`), each teacher message with its replies attached under it. **`getMessages(token, 'all')`** with `T` returns every non-hidden row for the teacher inbox.

* **`markRead`**: `msgs: ts` sets `ST[9] = max(ST[9], ts)`; `notifs: ts` sets `ST[10]` the same way; `replyIds` (teacher only) sets column 7 `نعم` on those reply rows. `D.unreadReplies` = non-hidden `reply` rows with column 7 ≠ `نعم`.

* **`hideMessage(token, id): {ok:true} | Err`** — teacher only; sets column 8 `نعم`. Add it to the `doPost` whitelist next to the section 7 endpoints.

* **`poll(token, since)`**: `since` is the `now` of the previous server reply. Returns `notifs` with `ts > since`, `unread`, and `exams` only when `EX_STAMP > since`.

* **Load.** Polling touches no sheet on the hot path: cache the parsed `MSG` rows under `msgs_v` and the exam list under `exams_v` (invalidate on every write to those sheets), and each seat's two seen stamps under `seen_{seat}` (write-through on `markRead`, TTL 6 h, fall back to the `ST` row).

### 11.3 Student client

* **Header bell:** count = `unread.notifs`. Tapping opens a list (newest first, unread in bold, relative time); tapping an item routes by `target` (`exam:{id}` opens that exam in the `exam` tab; `msg:{id}` opens the `teacher` tab scrolled to that thread). Opening the list calls `markRead({notifs: now})`.

* **Teacher tab badge:** `unread.msgs`. Opening the tab calls `markRead({msgs: now})`.

* **In-app banner:** on `boot` and on every `poll`, each notification of kind `exam`, `msg` or `reply` whose id is not in `{APP_KEY}_nb_{seat}` shows a banner under the header for 6 s with its text and `افتح`; several queue one after another; `navigator.vibrate?.(80)`. The id is then added to that set (keep the last 200).

* **Teacher tab layout:** pinned guidance (kind `pin`) first with a pin icon; then messages and exam notices newest first. Under each message: the student's own replies and the teacher's answers to them (`ردّ الأستاذ`), oldest first. A collapsed `ردّ` button opens a textarea (500 chars, counter) and `إرسال`; on failure the text stays and `تعذّر الإرسال، حاول مرة أخرى` shows. Text rendering pipeline (exact order to prevent XSS): 1) `esc(raw)` → 2) replace `https://[^\s<]+` with `<a href="$0" target="_blank" rel="noopener">$0</a>` → 3) replace `\n` with `<br>`. When `m.mediaId` is present (V3.8), render a clean inline image card beneath the message text (lazy-fetched via `getMedia(token, m.mediaId)` and cached client-side; tapping opens a full-screen zoomable lightbox with `✕` close).

### 11.4 Device notifications (Pages host only)

1. Offer `تفعيل التنبيهات على الجهاز` inside the bell list only when `'serviceWorker' in navigator && 'Notification' in window` and the app is not running inside Apps Script (`!window.google?.script`). `Notification.requestPermission()` is called only from that tap.

2. Register `sw.js` (section 3; it also caches the app shell). When a `poll` brings a new notification while `document.hidden` and permission is `granted`, call `registration.showNotification(app_title, {body: n.text, tag: n.id, data: {target: n.target}, icon: 'icons/icon-192.png', lang: 'ar', dir: 'rtl'})`. Never use `new Notification()` (it throws on Android).

3. `sw.js` (includes both offline `fetch` caching for app shell + `content/subjects/*.json` + `assets/*`, passing `/exec` straight to network, AND `notificationclick` routing):

```
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.pathname.endsWith('/exec')) return;
  if (u.origin === self.location.origin) {
    e.respondWith(caches.open('mti-v3').then(c => c.match(e.request).then(hit => {
      const net = fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; }).catch(() => hit);
      return hit || net;
    })));
  }
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const target = e.notification.data && e.notification.data.target || '';
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(ws => {
    const w = ws.find(c => c.url.startsWith(self.registration.scope));
    if (w) { w.postMessage({ target }); return w.focus(); }
    return clients.openWindow(self.registration.scope + '#n=' + encodeURIComponent(target));
  }));
});


```

The page routes `{target}` messages from the service worker and, on load, a `#n=` hash (then clears it with `history.replaceState`).

* **Amendment to section 9 polling:** while the page is hidden and permission is `granted`, keep polling every `max(poll_seconds, 120)` s; otherwise poll only while visible.

* **Install:** add `manifest.webmanifest` (name `app_title`, `display: standalone`, `dir: rtl`, `lang: ar`, icons 192 and 512) so the app can be installed to the home screen; on iPhone, device notifications work only for the installed app (iOS 16.4+).

* **Limit, state it in the README:** these notifications appear only while the browser keeps the page or installed app alive. Notifications to a closed app need Web Push (VAPID keys and signed requests to the push service), which is out of scope for Apps Script; WhatsApp remains the channel that reaches a student whose app is closed.

### 11.5 Teacher side

The `t-msgs` badge and a header dot follow `D.unreadReplies`. When a dashboard refresh finds `unreadReplies` higher than before while the page is hidden and permission is granted, show one device notification `ردود جديدة من الطلاب ({n})` with target `t-msgs`.

## 12. Security and data protection

| \# | Rule | Implementation | 
| ----- | ----- | ----- | 
| S1 | Secrets never in code or the repo | `SECRET` (32 random bytes, base64, created by `setup` if missing), `TEACHER_PIN` (at least 6 digits, set from the sheet menu `تعيين رقم الأستاذ` with `SpreadsheetApp.getUi().prompt`) live in Script Properties. `setup` refuses to finish while `TEACHER_PIN` is unset. | 
| S2 | Signed, expiring tokens | Format and `verify_` as in section 7, comparing the signature character by character without early exit. Students: `exp = now + token_days`; teacher: `exp = now + 7 days`, seat field `T`. Student endpoints also check that the `ST` row exists and is active (cached list `active_v`, invalidated on `ST` writes). Deleting `SECRET` and re-running `setup` logs everyone out. | 
| S3 | Identity & RBAC from token | No endpoint takes caller identity from arguments; staff endpoints require a valid 4-part staff token (live-verified via `tch_v`) and enforce `canAccess_(auth, classId, subjectId, action)`, returning `{ok:false, msg:'صلاحية غير كافية'}` on RBAC denial and `{ok:false, auth:true}` only on invalid/expired/disabled tokens. | 
| S4 | Login throttling | Section 7: 5 failures per seat (and per `T`) within 900 s. | 
| S5 | Phones and PINs stay private | They exist only in the private Sheet and in `getTeacherDashboard` replies. Never in Content, `LOG`, `Logger`, the GitHub repo, URLs or query strings. The Sheet is shared with nobody but the owner. | 
| S6 | No markup injection | Every server string reaches the DOM through `esc()` or `textContent`; message links only for `https://`. | 
| S7 | No formula injection | Every user-supplied string written to a cell (names, messages, replies, question text) that starts with `=`, `+`, `-` or `@` is written with a leading apostrophe. | 
| S8 | Size and rate limits | `doPost` rejects bodies over 200 KB (450 KB exclusively for `uploadMedia` to fit base64 overhead of a `≤ 300 KB` compressed image); `saveProgress` ≤ 500 events; `addStudents` ≤ 200 rows; replies 10 per hour per seat; message text ≤ 1000, reply ≤ 500 chars; `MEDIA_FOLDER_ID` stays private to the owner and never exposes public Drive URLs. | 
| S9 | Safe concurrent writes | Seat and PIN allocation, `RES` row creation and update, and `MSG` appends run inside `LockService.getScriptLock().tryLock(10000)`; on timeout return `{ok:false, busy:true}`; the client retries after 2 s, at most 3 times. | 
| S10 | Exam time is the server's | `startExam` stores the start; `end` per `examEnd_`; a submit later than `end + exam_grace_sec` is accepted and marked late; a second `startExam` after submission returns the attempt (`done: true`). | 
| S11 | Preview isolation | Seat 0 is excluded from every count, average, list and WhatsApp recipient set (section 10.6). | 
| S12 | Transport | Client uses `fetch(API_URL, {method:'POST', headers:{'Content-Type':'text/plain;charset=utf-8'}, body: JSON.stringify({fn, args})})` (no preflight, no cookies, so no CSRF surface). `doPost` dispatches only whitelisted names and returns `ContentService` JSON. | 

### 12.1 Exam-only questions ship without their answers

Bank items are study material, so their answers are in Content by design. A teacher-written question saved with `review: false` (`xo: true`) is a real exam question and its key must not reach a student before reveal.

```
// Content builder (server): exam-only items are masked for everyone, the preview seat included
function maskItem_(it) {
  const o = { id: it.id, l: it.l, t: it.t, q: it.q, xo: true, m: true };
  if (it.t === 'mcq')   o.opts = shuffle_([it.a, ...it.d]);
  if (it.t === 'multi') o.opts = shuffle_([...it.a, ...it.d]);
  if (it.t === 'ord')   o.opts = shuffle_(it.a.slice());
  return o;                                     // tf: the statement only
}


```

* The timed-exam runner renders masked items from `opts` (and `صح`/`خطأ` for `tf`); scoring stays on the server with the full item.

* *Addendum to section 7:* `Attempt` gains `key?: Record<string, {a, c?, e?}>` holding the answers of masked items, present only when `reveal` is true; `getTeacherDashboard` gains `bankXo: Item[]` (the unmasked exam-only items) so the builder can show their answers to the teacher.

### 12.2 Known limits (put them in the README)

* PINs are stored readable in the Sheet so the teacher can resend them; the Sheet's privacy is the protection.

* Static study banks (`content/subjects/*.json`) on GitHub Pages are public study material (never containing student PII or exam-only `xo` answers); timed exams requiring secrecy MUST use `xo: true` questions stored only in the private Sheet and masked by `maskItem_`.

## 13. Test plan

No test runs against the live Sheet. Everything runs locally under Node 18+ with Playwright, against the real `Code.gs` and `index.html`.

**Harness files** (in the build folder, never deployed):

* `test/gas-mock.js` — in-memory Apps Script: `SpreadsheetApp` (sheets as 2-D arrays; `getSheetByName`, `insertSheet`, `getRange(r,c,nr,nc).getValues/setValues/setValue/setNumberFormat`, `appendRow`, `getLastRow`, `getLastColumn`, `deleteRow`, `hideSheet`), `CacheService` (Map with TTL), `PropertiesService`, `LockService` (switchable contention), `Utilities` (`computeHmacSha256Signature` and `computeDigest` via `crypto`, `base64Encode*`, `formatDate`), `ContentService`, `HtmlService`, `Session`. A fake clock replaces `Date` inside the context (`clock.set(ms)`, `clock.add(ms)`).

* `test/load.js` — runs `Code.gs` in `vm.createContext(mock)` so every top-level function is callable; `fixture()` seeds 3 lessons, 40 items covering all 8 types (including invalid rows for T02), 6 students with phones (one inactive, one without phone), attendance for 4 lectures and settings.

* `test/unit.js` — `node:assert` tests; `node test/unit.js` exits non-zero on the first failure.

* `test/server.js` — HTTP server: `GET /` serves `index.html` with `API_URL` pointed at `/exec`; `POST /exec` passes the body to `doPost` inside the VM; `POST /clock` moves the fake clock.

* `test/e2e.js` — Playwright Chromium against `test/server.js`, viewports 390×844 and 1280×800, light and dark; saves screenshots to `test/shots/`.

| ID | Area | Steps | Expected | 
| ----- | ----- | ----- | ----- | 
| T01 | setup | run `setup` twice on an empty book | every `SH` sheet exists with `HEAD` headers; second run changes nothing; `SECRET` set once | 
| T02 | bank check | `checkBank` on the fixture | each invalid row reported with row number and reason (tf false without correction, mcq < 2 wrong, ord < 2 steps, bad JSON) | 
| T03 | content | `boot` twice; then edit one item and `refreshContent` | same `cv` twice and `content: null` the 2nd time; new `cv` after the edit; a 100 KB content survives the 40,000-char chunking | 
| T04 | login | right PIN, wrong PIN ×5, Arabic-digit seat | token on success; 6th try returns the 15-minute message even with the right PIN; Arabic digits accepted | 
| T05 | tokens | flip one sig char; move clock past `exp`; deactivate the student | each returns `{auth:true}` | 
| T06 | roles | student token on every teacher endpoint | `{auth:true}` for all | 
| T07 | add student | `addStudent` on empty `ST`; on fixture; same phone; same name; 20 calls in parallel | first seat = `first_seat`; later = max + 1; PIN has `pin_length` digits, not repeated or sequential, unique; phone stored `01xxxxxxxxx`; `dup` returned; 20 unique seats | 
| T08 | bulk add | 10 lines incl. bad phone, short name, duplicate | added + skipped with reasons; nothing half-written | 
| T09 | SRS | `grade` with r = 1, 0.6, 0.2 from each box | boxes and due days exactly per section 8 | 
| T10 | scoring | fixtures for `multiScore`, `ordScore`, `diaScore`, `scoreItem_` | expected values to 2 decimals (e.g. ord   \$$ 2,1,3,4 $$   → 0.75) | 
| T11 | mock exam | grade a full mock with known answers | sections and total match the blueprint, rounded to 0.25; total 20 when all right | 
| T12 | sync | 6 events; offline then online; two devices | flush on the 6th; queue kept offline and sent later; merge keeps the record with more attempts | 
| T13 | timed exam | start, submit in time; start, move clock past end + grace, submit; start again | `end = min(start+dur, dl)`; on time not late; late flagged; 2nd start returns `done` | 
| T14 | clock skew | client clock +10 min | countdown still follows server `end`; auto-submit at server end | 
| T15 | exam builder | auto draw 10 tf + 5 mcq; pick 2 from bank; write 1 of each type with `review:false` | counts exact, no duplicate ids; invalid forms refused with field errors; new items in the exam; absent from practice pools; masked in Content (no `a`, `c`, `d`) | 
| T16 | latest card | 6 students, 3 enter, 2 submit, teacher previews | card shows 3 / 5 active, 2 submitted, 1 started; seat 0 not counted | 
| T17 | messages | teacher to all; to seat A; A replies; B calls `getMessages`; 11 replies in an hour; `hideMessage` | B sees the to-all message only, never A's reply; 11th reply refused; hidden message gone for all | 
| T18 | notifications | activate an exam; `poll(since)`; `markRead`; clock to dl − 23 h; past dl with `after` | exam notif once; unread counts drop to 0; `closing` then `reveal` appear at those times | 
| T19 | WhatsApp | `waNum` on `01012345678`, `+20 101 234 5678`, `00201012345678`, Arabic digits, `12345`; templates; group text with `{الاسم}` | `201012345678` ×4 and `''`; templates match section 8 byte for byte; group mode blocks the per-student variable | 
| T20 | preview (e2e) | teacher logs in → `تجربة كطالب` → daily session → timed exam → reply in `الأستاذ` → back | name `الأستاذ` everywhere; exam taken and scored; `RES[13] = 'نعم'`; reply in inbox labelled preview; dashboard counts unchanged; reset allows a retake | 
| T21 | injection | name `=HYPERLINK("x")`; message `<img src=x onerror=alert(1)>`; 300 KB body | cell starts with `'`; message shown as text; body rejected | 
| T22 | UI (e2e) | every tab, both modes, 4 viewport/theme combinations | no horizontal scroll; tab bar visible; RTL; no console errors; screenshots saved | 
| T23 | migration (V3.9) | legacy V1/V2 Sheet without V3–V3.9 columns/sheets | migration adds `ST[11]` (`الفرقة`), `الفرق`, `المعلمون`, `المواد` (with `الاسم المختصر`), `إسناد المعلمين`, `جلسات الحضور` (with `تقييمات التلاوة` & `أرقام المعتذرين`), `الدرجات اليدوية`, `المرفقات`, `TREE.الدرس`, and `MSG` (with `مرفق`) if missing while preserving all existing data | 
| T24 | attendance migration | legacy V2 `الحضور` rows present when upgrading to V3 `جلسات الحضور` | `ATT_SES` is the canonical store in V3 (calculating `att` per subject and `attOverall` across class subjects); student calls to `saveAttendance` return `{ok:false, auth:true}` | 
| T25 | multi-subject (V2) | seed 2 subjects in `الدروس`/`المشجرات` vs 1 subject | 2 subjects show selector + header switcher and scope study/practice/maps/home cleanly; 1 subject bypasses selector automatically | 

All 54 tests (**T01–T54**, including §16.6) must pass before deployment, and again before every update.

## 14. Deployment procedure

The coding tool prepares the files and a `DEPLOY.md` with these steps; the owner runs the steps that need a Google sign-in or authorization. The tool never types passwords or approves OAuth screens.

### 14.1 First deployment

1. **Sheet.** Create an empty Google Sheet named `{app_title}` in the owner's Drive. Share it with nobody.

2. **Code.** Extensions → Apps Script. Replace `Code.gs` with the built `Code.gs`; add an HTML file `Index` with the built `index.html`; in Project Settings tick *Show appsscript.json* and set:

```
{ "timeZone": "Africa/Cairo", "runtimeVersion": "V8", "exceptionLogging": "STACKDRIVER",
  "webapp": { "executeAs": "USER_DEPLOYING", "access": "ANYONE_ANONYMOUS" } }


```

3. **Setup.** Reload the Sheet; menu `{app_title}` → `إعداد` (runs `setup`; the owner authorizes once, including Google Drive access for private `MEDIA_FOLDER_ID` and `BACKUP_FOLDER_ID`). Then `تعيين رقم الأستاذ` and enter the teacher PIN, and optionally click `تفعيل النسخ الاحتياطي الأسبوعي`.

4. **Content.** Fill `الإعدادات`, `الدروس`, `المصادر`, `الأسئلة`, `المشجرات`, `الصور` (section 6). Run `فحص بنك الأسئلة` until it reports no errors, then `تحديث المحتوى`.

5. **Students.** Either paste seat, name and phone into `الطلاب` and run `توليد الأرقام السرية`, or leave it empty and add students later from the teacher screen.

6. **Deploy.** Deploy → New deployment → type *Web app* → Execute as *Me* → Who has access *Anyone* → Deploy. Copy the URL ending in `/exec`.

7. **Front end.** Push the repository laid out in section 3 to a new public GitHub repository, with `const API_URL = '<the /exec URL>'` in `index.html`. It holds no student data, phones, PINs, Sheet ids or secrets. Settings → Pages → Deploy from branch `main`, folder `/`. Put the Pages URL in Settings `app_url` and run `تحديث المحتوى`.

8. **Smoke check** (on a phone): open the Pages URL → log in as a fixture student → one practice item syncs (`محفوظ`) → teacher login → the latest-exam card shows → add a test student and open the WhatsApp login message → create a 2-question exam → the student sees the bell and banner within `poll_seconds` → `تجربة كطالب` takes the exam as `الأستاذ` → reset the preview attempt → deactivate the test student.

### 14.2 Updates

1. Run the full test plan locally.

2. Owner: File → Make a copy of the Sheet (backup).

3. Paste the new `Code.gs` and `Index`; Save.

4. Deploy → **Manage deployments** → pencil on the existing deployment → Version: **New version** → Deploy. The `/exec` URL stays the same. Never create a new deployment for an update: students' saved links and the Pages `API_URL` would break.

5. Push the new `index.html` to the Pages repo (commit message names the change). Wait for the Pages build, then repeat the smoke check.

6. Server changes must be backward compatible (section 1), because students keep old pages open until they reload.

### 14.3 A new course from this one

1. File → Make a copy of the Sheet (the bound script is copied with it).

2. Clear the data rows (keep headers) of `الطلاب`, `الحضور`, `السجل`, `الحالة`, `الامتحانات التجريبية`, `الامتحانات المؤقتة`, `نتائج الامتحانات`, `الرسائل`, and replace the content sheets.

3. In the copy's Apps Script: Project Settings → Script Properties → delete `SECRET` and `TEACHER_PIN`; run `إعداد` and set a new teacher PIN.

4. Change `course_name`, `course_code`, `app_title`, `app_url`, `first_seat` in `الإعدادات`. A new `course_code` gives a new `APP_KEY`, so two courses on the same phone never share local data.

5. New deployment (a new course gets a new URL) and a new Pages repo, as in 14.1 steps 6–8. No code edit is needed.

### 14.4 Sheet menu

```
function onOpen() {
  SpreadsheetApp.getUi().createMenu(getSetting_('app_title') || 'التطبيق')
    .addItem('إعداد', 'setup')
    .addItem('تعيين رقم الأستاذ', 'setTeacherPin')      // prompt; accept /^\d{6,8}$/ only; store in Script Properties
    .addItem('فحص بنك الأسئلة', 'checkBank')
    .addItem('تحديث المحتوى', 'refreshContent')
    .addItem('توليد الأرقام السرية', 'fillPins')
    .addItem('من لم يستخدم التطبيق', 'whoHasNotUsed')
    .addItem('ترحيل بيانات الطلاب', 'migratePeople')
    .addItem('مسودة الامتحان النهائي', 'buildExamDraft')
    .addItem('نسخة احتياطية الآن', 'backupWorkbook')
    .addItem('تفعيل النسخ الاحتياطي الأسبوعي', 'setupWeeklyBackup')
    .addToUi();
}


```

## 15. Acceptance criteria

The build is accepted only when every box is ticked on the deployed app, on a real phone.

**Parity with the reference app**

* $$
  
  $$

   Login, lockout after 5 wrong tries, offline start with cached content.

* $$
  
  $$

   Home: greeting, mastery figure with goal line, daily review, 3 stats, 4 shortcuts.

* $$
  
  $$

   Study, practice (5 modes), mind maps and mock exam behave and score exactly as sections 8–9 say; progress syncs and survives a second device.

* $$
  
  $$

   Timed exams: server time, one attempt, auto-submit, late flag, reveal now or after the deadline.

* $$
  
  $$

   Teacher dashboard: statuses, attendance, mastery, WhatsApp reminder and result messages per student.

* $$
  
  $$

   Works for another course by editing only the Sheet (section 14.3); no code change.

**New features requested**

* $$
  
  $$

   The teacher adds a student by name and phone; the system generates the seat number and PIN, shows them, and opens a ready WhatsApp login message (10.2).

* $$
  
  $$

   Bulk add from pasted lines, with per-line errors (10.2).

* $$
  
  $$

   One unified WhatsApp message to the whole group through `wa.me/?text=` or the group link, with optional copy inside the app (10.4).

* $$
  
  $$

   A teacher message or a new active exam shows in every student's app as a bell count and a banner within `poll_seconds`, and as a device notification when enabled (11).

* $$
  
  $$

   The teacher builds an exam from automatic draw, bank picks and newly written questions in any mix; exam-only questions never leak their answers before reveal (10.3, 12.1).

* $$
  
  $$

   A sixth tab `الأستاذ` shows pinned guidance and messages; students reply from their apps; replies reach the teacher inbox with an unread count (9, 10.5, 11).

* $$
  
  $$

   `تجربة كطالب` gives the teacher the full student app under the name `الأستاذ`, including taking timed exams and replying to messages, without touching any student statistic (10.6).

* $$
  
  $$

   The first card on the teacher home shows how many students entered the latest exam, out of the active students, with submitted and not-yet-submitted counts (10.1).

* $$
  
  $$

   **V2 — Multi-subject:** When 2+ subjects exist in `الدروس`, students pick and switch subjects cleanly from the header; single-subject courses bypass the picker automatically.

* $$
  
  $$

   **V2 — In-app attendance:** Teacher records daily lecture attendance directly from `📋 تسجيل حضور محاضرة اليوم`; `الحضور` sheet auto-creates the date column, marks `✓`, and recalculates counts and percentages live.

* $$
  
  $$

   **V2.1 — Subject-scoped mock/SRS, quick question edit & badges:** Mock exams and daily queues filter strictly to the active subject; teacher can edit/disable an existing question via `updateQuestion`; student home displays client-side achievement badges; courses with >10 heavy images can serve them from `assets/` cached by `sw.js`.

**Quality**

* $$
  
  $$

   **T01–T54** pass (including 100-student 1-hour polling simulation); screenshots at 360×800, 390×844, and 1280×800 in light and dark show no horizontal scroll, no tab-bar distortion, and no console errors.

* $$
  
  $$

   Boot with cached content under 3 s on a mid-range phone on 4G; `poll` under 1.5 s.

* $$
  
  $$

   100 students polling every 60 s run for an hour without quota errors (simulate in the harness with 100 tokens).

* $$
  
  $$

   The public repository contains no phone, PIN, Sheet id or secret (`git grep -E '01[0125][0-9]{8}'` returns nothing).

* $$
  
  $$

   `README.md` and `DEPLOY.md` exist and state the limits in 11.4 and 12.2.

## 16. V3 Institute Layer — Multi-Teacher, Multi-Class & Term Switching (NEW V3)

This section upgrades the single-teacher V2.1 app into a unified institute platform (target scale: \~60–150 students across 4 classes on **one Google Sheet + one Apps Script + one GitHub Pages PWA**).

### 16.1 Lean Database Extensions (Google Sheets)

Add 4 new sheets and extend 6 existing sheets (avoiding Many-to-Many student-enrollment bloat by assigning each student to one `class_id`):

```
// Additional sheets in SH:
const SH_V3 = {
  CLASS:   'الفرق',            // ['class_id', 'الاسم', 'مفعّل']
  TCH:     'المعلمون',          // ['teacher_id', 'الاسم', 'الهاتف', 'الرقم السري', 'الدور', 'مفعّل']
                                // role ∈ 'owner' | 'general_supervisor' | 'class_supervisor' | 'teacher' | 'assistant'
  SUBJ:    'المواد',            // ['subject_id', 'الفرقة', 'الاسم', 'النوع', 'الفصل الدراسي', 'مفعّل', 'حجم المراجعة', 'هدف الإتقان', 'خطة التجريبي (JSON)', 'الاسم المختصر']
                                // kind (النوع) ∈ 'علمي' | 'تلاوة'
  ASSIGN:  'إسناد المعلمين',    // ['teacher_id', 'class_id', 'subject_id', 'الدور']  (use subject_id = '*' for class_supervisor)
  ATT_SES: 'جلسات الحضور',      // ['session_id', 'التاريخ', 'الفرقة', 'المادة', 'المعلم', 'أرقام الحاضرين', 'عدد الحاضرين', 'ملاحظة', 'تقييمات التلاوة (JSON)', 'أرقام المعتذرين']
  GRADES:  'الدرجات اليدوية',   // ['المعرف', 'التاريخ', 'الفرقة', 'المادة', 'المعلم', 'النوع', 'العنوان', 'الدرجة العظمى', 'الدرجات (JSON)', 'ملاحظة'] (V3.7)
  MEDIA:   'المرفقات'           // ['المعرف', 'الوقت', 'النوع', 'الفرقة', 'المادة', 'رقم الجلوس', 'المرجع', 'المعلم', 'معرف_درايف', 'التسمية', 'محذوف'] (V3.8)
                                // 1 row per lecture; 'أرقام الحاضرين' = comma-separated present seats (e.g. '1001,1002,1005')
};


```

**Columns added to existing sheets (backward-compatible at the end or via header lookup):**

* `الطلاب` (`ST`): add `الفرقة` (`class_id`, e.g., `prep`, `y1`, `y2`, `y3`). Every student automatically inherits all active (`مفعّل = نعم`) subjects of their `class_id` — no separate enrollment table needed.

* `الدروس` (`LES`): `المادة` column stores `subject_id` (matching `المواد.subject_id`).

* `المشجرات` (`TREE`): `المادة` column stores `subject_id`.

* `الأسئلة` (`Q`): add `subject_id` (or derive via `الدرس`) and `created_by` (`'البنك'` or `teacher_id`).

* `الامتحانات المؤقتة` (`EX`): add `class_id`, `subject_id`, `created_by` (`teacher_id`).

* `الرسائل` (`MSG`): add `class_id`, `subject_id`, `teacher_id` (so student replies route directly to that subject's teacher, never a shared global inbox).

**Term switching (Term 1 → Term 2) with zero data loss:**

* Each row in `المواد` has `الفصل الدراسي` (`1` or `2`) and `مفعّل` (`نعم` / `لا`).

* To switch from Term 1 to Term 2 (e.g., replacing `تزكية النفوس` with `الأربعين النووية`), the owner simply toggles `مفعّل` to `لا` on `تزكية النفوس` and `نعم` on `الأربعين النووية` and clicks `تحديث المحتوى`. Historical grades, attendance, and messages from Term 1 remain intact in the sheets for reporting.

### 16.2 Hybrid Static-CDN + Live-Sheets Architecture (Scaling to 10,000+ Questions)

To support dozens of volumes and thousands of questions across 4 classes without hitting Google Sheets read limits or Apps Script `CacheService` (100 KB/key) bottlenecks, split **static bulk content** from **live operational data**:

1. **Static Per-Subject Content on GitHub Pages (`content/subjects/{subject_id}.json`):**

   * `content/build.py` validates every subject's Excel/JSON bank and outputs:

     * `content/manifest.json` — maps each `subject_id` to `{ v: "<md5-12>", lessons, count, url: "content/subjects/<subject_id>.json" }`.

     * `content/subjects/{subject_id}.json` — self-contained JSON for that single subject (`lessons`, `src`, `trees`, `items`, `images`).

   * Heavy images (>10 per subject) live in `assets/{subject_id}/` and are referenced by relative URL, cached by `sw.js` for full offline use.

   * **Lazy loading on client:** When a student or teacher selects a subject, the client fetches **only** `content/subjects/{subject_id}.json` from GitHub Pages CDN (fast, zero Apps Script quota), caches it in `localStorage` / Cache API keyed by `{APP_KEY}_subj_{subject_id}_{v}`, and works offline thereafter.

2. **Live Delta & Operational Data in One Google Sheet (Apps Script):**

   * Google Sheets stores only lightweight live records: the \~60 students (`ST`), teachers (`TCH`), classes (`CLASS`), subjects (`SUBJ`), assignments (`ASSIGN`), attendance sessions (`ATT_SES`), progress (`STATE`/`LOG`), timed exams (`EX`/`RES`), messages (`MSG`), and **live question deltas** (stored in the `الأسئلة` sheet when running in hybrid mode — holding only teacher-added `saveQuestion` rows, `updateQuestion` overrides/disables, and secret `xo: true` exam-only items that are never committed to GitHub).

   * On subject load, the client merges `staticItems` (from GitHub JSON) with `deltaItems` returned by `boot`/`getTeacherDashboard` for that `subject_id` (edits/disables override by `id`; new items append; `xo: true` items remain masked by `maskItem_` until reveal).

   * For small courses (<1,000 total items), the server automatically falls back to reading `الأسئلة` directly from Sheets with per-class caching `c_{classId}_0..N`.

### 16.3 Multi-Teacher Authentication & Server-Side RBAC

* **Login:** `teacherLogin(codeOrPhone, pin)` looks up `codeOrPhone` (matching `teacher_id` or normalized `الهاتف`) in `المعلمون`, verifies `مفعّل !== 'لا'` and PIN match (with the same 5-attempt / 900 s throttle per `teacher_id`).

  * *Backward compatibility:* if called with 1 argument `teacherLogin(pin)` matching Script Property `TEACHER_PIN`, authenticate as the `owner` account.

* **Token format:** `teacherId|role|expMs|sig` (signed with HMAC-SHA256 using `SECRET`, 7-day expiry).

* **Mandatory server-side RBAC helper `canAccess_(auth, classId, subjectId, action)`** (`action ∈ 'read' | 'attendance' | 'message' | 'exam_q' | 'student_edit' | 'admin'`):

  * `owner` (مالك / مدير النظام): allowed for all actions across all classes, subjects, teachers, supervisors, and students.

  * `general_supervisor` (مشرف عام): allowed for `read`, `attendance`, and `message` (including WhatsApp reminders & reports) across **all classes and all subjects**; rejected with `{ok:false, msg:'صلاحية غير كافية'}` on `exam_q` (creating/editing/deleting exams or questions) and `admin` (managing teachers/subjects/assignments).

  * `class_supervisor` (مشرف فرقة): assigned in `إسناد المعلمين` with `(teacher_id, class_id, subject_id = '*')`; allowed for `read`, `attendance`, `message`, and adding/updating students (`student_edit`) **strictly within their assigned `class_id` across all of its subjects**; cannot view other classes and rejected on `exam_q` and `admin`.

  * `teacher` (معلم مادة): allowed for `read`, `attendance`, `message`, and `exam_q` **only** when `(auth.teacherId, classId, subjectId)` exists in `إسناد المعلمين`; cannot view or modify another teacher's exams, questions, attendance, or messages.

  * `assistant` (مساعد معلم): allowed for `read` and `attendance` only on assigned `(class_id, subject_id)`; rejected on `exam_q`, `student_edit`, `message`, and `admin`.

* **Teacher endpoints updated to accept `{ classId, subjectId }`:**

  * `getTeacherDashboard(token, scope?: { classId?: string; subjectId?: string })`: returns `assignments` (list of `{classId, className, subjectId, subjectName, kind}`) plus dashboard metrics filtered strictly to the active `(classId, subjectId)`.

  * `saveAttendance(token, p: { date: string; classId: string; subjectId: string; seats: (number|string)[]; note?: string })`: writes or updates 1 row in `جلسات الحضور` keyed by `(date, classId, subjectId)` inside `LockService`; attendance `%` is computed **per subject** (and overall across all class subjects for the owner).

  * `saveExam`, `deleteExam`, `saveQuestion`, `updateQuestion`, `saveManualGrade`, `deleteManualGrade`, `uploadMedia`, `deleteMedia`, `postMessage`, `getMessages`, `markRead`, `hideMessage`: all enforce `canAccess_` (`getMedia` enforces per-seat / `visibleTo_` / staff-scope authorization).

* **Owner-only management endpoints (whitelisted in `doPost`):**

  * `saveTeacher(token, t)` — create/update/disable teacher or reset PIN.

  * `saveSubject(token, s)` — create/update subject, toggle `مفعّل` for term switches, edit `mock_blueprint`.

  * `saveAssignment(token, a)` — assign/unassign `(teacher_id, class_id, subject_id, role)`.

  * `promoteClass(token, p: { fromClassId: string; toClassId: string; excludeSeats?: number[] }): { ok: true; promoted: number } | Err` (V3.9) — atomically promotes active students of `fromClassId` (excluding `excludeSeats`) to `toClassId` (e.g., `prep → y1`, `y3 → grad`) inside `LockService` while preserving all historical attendance, exam results, manual grades, and uploaded files.

### 16.4 Teacher & Student UX Adjustments

* **One App, One Icon:** Teachers who teach multiple classes or subjects (e.g., `تمهيدي` + `أولى` + `ثانية`) log in once and switch context via a sticky top selector pill `الفرقة — المادة`. All dashboard cards, student lists, latest exam card, attendance modal, exams, and messages update immediately to that context.

* **Recitation / Practical Subject Mode (`النوع = 'تلاوة'`):**

  * Used for Quran recitation / Tajweed (`تصحيح التلاوة والقرآن`).

  * On the teacher dashboard: highlights **تسجيل حضور المحاضرة** + weekly note per session + optional inline per-student recitation log (`المقدار` + quick rating `ممتاز` / `جيد جدًا` / `يُعاد`, V3.6) + messages + optional Tajweed cards, hiding timed-exam pressure if no exam items exist.

  * On the student screen: shows attendance summary, a read-only **«سجل التلاوة»** card (last 12 rated sessions for that seat, V3.6), Tajweed review cards (if any), and teacher messages/guidance cleanly without empty-exam warnings.

* **Role-Scoped Help Guide Button (V3.6):** When `Settings.guide_student_url`, `guide_teacher_url`, or `guide_supervisor_url` is set, display a compact `? دليل الاستخدام` button inside the profile menu (and login screen when public) opening the user's role-appropriate guide URL in a new tab (`rel="noopener"`). Hide the button cleanly when unset.

* **Student Isolation:** Students only see active subjects of their `class_id`. Replies in the `الأستاذ` tab show the teacher's name and subject tag and route exclusively to that teacher's inbox.

* **Role-Adaptive Dashboard & Owner Admin Drawer (`الإدارة`):** Hide disallowed action buttons cleanly in UI (while keeping server RBAC as the source of truth): `general_supervisor` sees an institute-wide class/subject switcher for monitoring, attendance, and messaging; `class_supervisor` sees all subjects of their assigned class(es) plus student/attendance/messaging tools; `owner` additionally sees the **`الإدارة`** drawer to add/edit/disable teachers, supervisors, subjects, terms, and assignments without opening Google Sheets.

### 16.5 Reference Seed Configuration — معهد ابن مسعود (الفصل التمهيدي)

Pre-configured seed rows for the inaugural Preparatory Class (`prep`, 25 students):

| subject_id | الفرقة | اسم المادة | الاسم المختصر | النوع | الفصل الدراسي | مفعّل (ترم 1) | المعلم المسند |
| ----- | ----- | ----- | ----- | ----- | ----- | ----- | ----- |
| `prep_fiqh` | `prep` | الفقه الميسر | الفقه | `علمي` | 1 و 2 | `نعم` | د. محمد القاضي (`T01`) |
| `prep_aqeedah` | `prep` | اختصار شرح المنة في العقيدة | العقيدة | `علمي` | 1 و 2 | `نعم` | د. عمر مصطفى (`T02`) |
| `prep_qadaya` | `prep` | قضية السلفية قواعد وأصول | السلفية | `علمي` | 1 و 2 | `نعم` | د. محمد القاضي (`T01`) |
| `prep_tazkiyah` | `prep` | تزكية النفوس (د. أحمد فريد) | التزكية | `علمي` | 1 | `نعم` *(يُعطَّل ترم 2)* | د. هشام فاروق (`T03`) |
| `prep_nawawi` | `prep` | الأربعون النووية | الأربعون | `علمي` | 2 | `لا` *(يُفعَّل ترم 2)* | د. هشام فاروق (`T03`, role: `teacher`) |
| `prep_tilawah` | `prep` | تصحيح التلاوة والقرآن | التلاوة | `تلاوة` | 1 و 2 | `نعم` | الشيخ عبيد عبدالمنعم (`T04`) | 

Additional classes (`y1` أولى، `y2` ثانية، `y3` ثالثة) are added simply by appending rows to `الفرق`, `المواد`, and `إسناد المعلمين` with zero code changes.

### 16.6 Additional V3 & Hardening Tests (T26–T54)

All 54 tests (T01–T54) must pass before deployment:

| ID | Area | Steps | Expected | 
| ----- | ----- | ----- | ----- | 
| T26 | teacher isolation | `T01` (Fiqh) calls `getTeacherDashboard` / `saveExam` for `prep_aqeedah` | rejected with `{ok:false, msg:'صلاحية غير كافية'}` (never `auth:true`, so the teacher is not logged out); `T01` sees only `prep_fiqh` and `prep_qadaya` | 
| T27 | multi-class switcher | `T01` assigned to `prep_fiqh` and `y1_fiqh` switches scope | dashboard students, latest exam, and attendance reflect only the selected class and subject | 
| T28 | assistant role | assistant calls `saveAttendance` vs `deleteExam` / `updateQuestion` | `saveAttendance` succeeds; destructive/edit calls rejected | 
| T29 | subject attendance | record attendance for `prep_fiqh` and `prep_aqeedah` on the same date | 2 separate rows in `جلسات الحضور`; each subject calculates its own `%` independently | 
| T30 | term switch | toggle `prep_tazkiyah` `مفعّل = لا` and `prep_nawawi` `مفعّل = نعم`, refresh cache | student sees `prep_nawawi` immediately; `prep_tazkiyah` disappears from active tabs while historical grades remain in `RES`/`STATE` | 
| T31 | message routing | student replies to a `prep_aqeedah` message | reply visible in `T02` inbox and `owner` inbox only; invisible to `T01`, `T03`, `T04` | 
| T32 | deactivated teacher | `owner` sets `T03` `مفعّل = لا` | `T03` login fails and existing `T03` token is immediately rejected with `{auth:true}` | 
| T33 | hybrid static + delta | serve 1,000+ items from `content/subjects/prep_fiqh.json` + 2 teacher `saveQuestion` rows (1 review, 1 `xo:true`) + 1 `updateQuestion` disable | client lazy-loads only `prep_fiqh.json`, merges delta overrides cleanly (disabled item hidden, new review item visible, `xo:true` masked), and never fetches other classes' JSON | 
| T34 | supervisor roles | `general_supervisor` and `class_supervisor` (`prep`, `*`) call dashboard, `saveAttendance`, `postMessage`, `saveExam`, `saveTeacher`, and another class `y1` | `general_supervisor` reads/records attendance across all classes but is blocked on `saveExam`/`saveTeacher`; `class_supervisor` sees all `prep` subjects and records attendance/messages for `prep`, but is blocked on `y1`, `saveExam`, and `saveTeacher` | 
| T35 | tf exam scoring | `scoreItem_` with `a = 'صح'`, `a = 'خطأ'`, `a = true`, `a = false` | both Arabic strings and booleans score 1 when matching `it.a` and 0 otherwise | 
| T36 | xo toggle safety | disable an `xo: true` item via `updateQuestion({active:false})` then re-enable via `updateQuestion({active:true})` | row transitions `'امتحان'` → `'لا_امتحان'` → `'امتحان'`; item never enters `freshList` and its answer never leaks into `Content` | 
| T37 | student class isolation | `y1` student calls `boot` and `startExam` for a `prep` exam | `boot` omits `prep` exams; `startExam`/`submitExam` rejects with `{ok:false, msg}` | 
| T38 | scoped broadcast | `prep_fiqh` teacher calls `postMessage({to:'all', classId:'prep', subjectId:'prep_fiqh'})` | visible to `prep` students under `prep_fiqh`, never visible to `y1` students or unrelated subjects | 
| T39 | idempotent startExam | student calls `startExam` twice before submitting; also calls on inactive or expired exam | second call returns the original `startedAt` and `end`; inactive or past-deadline exam is rejected | 
| T40 | multi-device merge | two devices call `saveProgress` with disjoint item attempts | server merges by max `n` inside lock; zero progress lost | 
| T41 | token security (V3.6) | `verify_` on 4-part V3 staff token, 3-part student token, and legacy 3-part `'T'` token | 4-part V3 staff token and 3-part student token pass and map to the right role/seat; legacy 3-part `'T'` token is **rejected** with `{ok:false, auth:true}` per §7 | 
| T42 | navigation & modals (e2e) | open `t-home` → tap `متوقف` chip → tap a student → press browser Back twice; tap active `t-students` tab | 1st Back closes student sheet keeping scroll position; 2nd Back returns cleanly; tapping active tab clears the `متوقف` filter; picker modals auto-close on selection | 
| T43 | instant boot & optimistic rollback | render cached dashboard offline (verify no raw PINs in `localStorage`), trigger `saveAttendance` with simulated network failure | dashboard renders in < 100 ms with PINs stripped from `localStorage`; failed optimistic attendance rolls back cleanly with error toast; `logout` wipes `{APP_KEY}_tdash_v3` | 
| T44 | icon & button consistency (e2e) | inspect bounding boxes of all visible buttons, icon controls, and SVG icons across 390×844 and 1280×800 | every primary/secondary/icon button meets `≥ 44px` tap target (chips `≥ 36px`); every UI SVG icon is within `16–28px`; every bottom tab renders both icon and non-truncated Arabic label with zero overlap | 
| T45 | lesson drip unlock (V3.5) | mark lessons 1–2 `مفتوح = نعم` and lessons 3–6 `مفتوح = لا`, then call `setLessonUnlocked(lesson 3, true)` as assigned teacher vs another teacher | student `dailyQueue`, `mock`, `study`, and `overall` % include only lessons 1–2 (3–6 show locked `🔒`); after unlock, lesson 3 becomes immediately active without rebuilding static JSON; unassigned teacher is rejected with `{ok:false, msg}` |
| T46 | mind map drip lock (V3.6) | seed 2 trees: Tree A with `الدرس = 4` (locked) and Tree B with empty `الدرس`; then call `setLessonUnlocked(4, true)` | Tree B is visible immediately; Tree A renders locked (`🔒`) until lesson 4 is unlocked, then becomes interactive immediately without rebuilding static JSON |
| T47 | shortName & lesson WA (V3.6) | seed `prep_aqeedah` with `الاسم المختصر = العقيدة` and trigger `lessonOpen` WhatsApp share after unlocking lesson 3 | header pill renders `تمهيدي — العقيدة ▾` with zero truncation at 360 px; `buildWaText('lessonOpen', ...)` matches §8 byte for byte |
| T48 | recitation log (V3.6) | `T04` calls `saveAttendance` on `prep_tilawah` with `recitation: { '6611': { p: 'الملك ١-١٥', g: 'ممتاز' } }`; seats `6611` and `6612` call `boot` | seat `6611` receives its own `recitationLog` entry; seat `6612` never sees `6611`'s rating; `علمي` subjects omit recitation UI cleanly |
| T49 | tab bar geometry (e2e, V3.6) | inspect all 6 student tabs and 4 teacher tabs at `360×800`, `390×844`, and `1280×800` (RTL, light & dark) | equal CSS Grid column widths (`maxDiff ≤ 1px`), each tab's SVG icon and Arabic label horizontally centered (`|icon.centerX - label.centerX| ≤ 2px`), zero wrapping, zero overlap, zero clipping |
| T50 | manual grades (V3.7) | assigned teacher calls `saveManualGrade` (`kind: 'شفوي'`, `max: 20`, Arabic score `'١٨.٥'` for seat `6611`, invalid `'25'` rejected); unassigned teacher & `class_supervisor` call `saveManualGrade`; seats `6611` & `6612` call `boot`; teacher calls `deleteManualGrade` | valid score normalized to `18.5` (`92.5%`), out-of-range rejected; unauthorized callers rejected with `{ok:false, msg:'صلاحية غير كافية'}`; `boot` returns grade strictly to `6611` (hidden from `6612`); `buildWaText('manualRes', ...)` matches §8; delete removes cleanly |
| T51 | media uploads & privacy (V3.8) | teacher uploads compressed JPEG `student_file` for seat `6611` and `msg_img` attached to a `prep_fiqh` message; seats `6611`, `6612`, and a `y1` student call `getMedia`; attempt >300 KB upload and `text/html` MIME; teacher calls `deleteMedia` | `6611` retrieves both images; `6612` retrieves `msg_img` only and is rejected (`{ok:false, msg:'صلاحية غير كافية'}`) on `6611`'s `student_file`; `y1` student rejected on both; oversized & non-image uploads rejected; `deleteMedia` hides metadata row and trashes Drive file |
| T52 | compact STATE scale (V3.9) | serialize & merge a student `S.it` with 2,000 items in compact `[b,d,n,c,l,w]` format vs legacy object format | serialized JSON stays < 49,000 chars; legacy object rows decode seamlessly without progress loss; multi-device merge preserves max `n` |
| T53 | excused absence & media cache (V3.9) | record attendance with `seats: [6611]`, `excused: [6612]`; call `getMedia` twice on a `< 90 KB` `msg_img` | `6612` marked `بعذر` (distinct from unexcused absent); second `getMedia` serves from `CacheService` without hitting `DriveApp` |
| T54 | class promotion & backup (V3.9) | `owner` calls `promoteClass({fromClassId:'prep', toClassId:'y1', excludeSeats:[6613]})`; non-owner calls `promoteClass`; run `backupWorkbook()` | `6611`/`6612` move to `y1` while `6613` stays in `prep` and all historical `RES`/`GRADES`/`ATT_SES` remain intact; non-owner rejected with `{ok:false, msg:'صلاحية غير كافية'}`; backup creates a copy in `BACKUP_FOLDER_ID` and prunes copies beyond 8 | 

### 16.7 Smooth Mobile Navigation Stack & Instant-Speed UX Contract (NEW V3.2)

To eliminate SPA navigation friction (trapped modals, broken phone back button, sticky filters) and Google Apps Script latency (1.5–3.5 s round-trips), implement both contracts below with their mandatory safety guards:

#### A. Native-Feel Navigation & Modal Stack

1. **Browser/Hardware Back Integration (`history.pushState` / `popstate`):**

   * Every opened modal, bottom sheet, or sub-view (lesson detail, student sheet, exam results, exam builder, attendance modal) pushes a lightweight state entry `{ modal?, view?, tab, scrollY }`.

   * Pressing the Android hardware/gesture back button or iOS edge-swipe pops **one layer**: closes the topmost modal if open, otherwise returns to the previous sub-view/tab at its saved `scrollY` position — never exiting the app unexpectedly or forcing a detour through `home`.

2. **Auto-Dismiss Modals & Ergonomic Close:**

   * Selection/picker modals (subject/class switcher, quick actions, attendance save) close automatically upon selection or submission.

   * Every modal supports closing via backdrop tap, `Escape` key, and a `44×44 px` `✕` button.

3. **Zero Trapped Filters & Tap-Active-Tab-to-Reset:**

   * Any active filter (e.g., `المتأخرون` / `متوقف` / `لم يدخل`) renders a clear dismissible pill above the list: `التصفية: {label} ✕`.

   * Tapping the **already-active** bottom navigation tab clears active sub-views/filters for that tab and smoothly scrolls to the top.

4. **Sticky `← رجوع` Sub-View Header:**

   * Every sub-view displays a sticky `← رجوع` button wired to `history.back()` (with fallback to the previous tab), returning to the exact originating screen.

#### B. Instant-Speed Architecture (with Security & Integrity Guards)

1. **Stale-While-Revalidate Instant Boot (< 100 ms perceived open):**

   * On launch, render the cached student state or teacher dashboard snapshot (`{APP_KEY}_tdash_v3`) immediately while revalidating silently from the server in the background.

   * **Privacy guard:** Strip BOTH raw student `pin` AND `phone` values before saving `{APP_KEY}_tdash_v3` to `localStorage` (sensitive fields are kept strictly in memory from fresh server responses), and unconditionally wipe `{APP_KEY}_tdash_v3` on `logout` or any `{auth:true}` error.

2. **Safe Optimistic UI (Reversible Actions Only):**

   * Apply immediate UI updates + modal auto-close with a subtle header `جارٍ الحفظ...` indicator **only** for safe, reversible actions: `saveAttendance`, `markRead`, `hideMessage`, `updateStudent({active})`, and `postMessage` replies. On server error, roll back the local UI state and show a retry toast.

   * **Integrity guard:** Never use optimistic completion for `submitExam` (must confirm server receipt with retry screen) or `addStudent`/`addStudents` (must await server-generated seat & PIN).

3. **Budget-Safe Server Caching (Staying Well Under Apps Script's 1 MB Script Cache Limit):**

   * Instead of caching 100+ per-role dashboard blobs, cache **8 compact shared indices** (`tch_v`, `active_v`, `subj_v`, `exams_v`, `msgs_v`, `att_idx`, `grades_v`, `media_v`, total < 300 KB) and assemble the scoped dashboard in memory in < 150 ms. Do **not** invalidate on `saveProgress` (let `state_idx` refresh every 60 s); invalidate `tch_v`/`subj_v`/`exams_v`/`msgs_v`/`att_idx`/`grades_v`/`media_v` synchronously on their respective writes.

4. **Precomputed Client Indices & Targeted DOM Updates:**

   * Build `BY_LESSON` and `SUBJ_LESSONS` once per subject load; debounce search inputs (`120 ms`) and re-render only the filtered list container rather than rebuilding the full page shell.

### 16.8 Unified Visual Identity, Icon & Button Consistency System (NEW V3.3)

To guarantee an Apple-Design-Award level of visual polish and prevent oversized icons, hidden/tiny controls, or mismatched button layouts:

1. **Consistent Inline SVG Icon Set (No Mixed Raw Emojis in Chrome/Buttons):**

   * Replace raw system emojis in navigation bars, headers, KPI cards, and buttons with a single clean inline SVG stroke icon set (`stroke-width: 1.75`, `stroke-linecap: round`, `stroke-linejoin: round`, `fill: none`).

   * Strictly enforce **3 standard icon sizes**:

     * `18px` inside buttons, form labels, and inline badges (`حفظ`, `بحث`, `إغلاق`, `تعديل`).

     * `22px` in the sticky top header (`الجرس`, `رجوع`, `المبدّل`) and bottom tab bar.

     * `26px` max inside subject cards and hero KPI tiles (no icon > `28px` anywhere in UI chrome).

2. **Strict 3-Tier Button Hierarchy & Grid Symmetry:**

   * **Primary CTA (max 1 per screen):** solid `#0F5132` (`--g`) fill with `#FFFFFF` text (or warm antique gold `#C89B3C` accent for key student start actions), `min-height: 48px`, `border-radius: 12px`, `font-weight: 700`.

   * **Secondary Action:** soft tinted `#F1F6F3` fill with `1px solid #DCE6E0` border and `#0F5132` text, `min-height: 44px`, `border-radius: 12px`. Action groups use equal-width CSS grids (`grid-template-columns: repeat(2, 1fr)`, `gap: 10px`) so neighboring buttons always match in height and proportion.

   * **Icon / Close / Header Buttons:** minimum tap target **`44×44px`** (never hidden or low-contrast), subtle visible border/surface pill on hover/rest, and contrast ratio ≥ `4.5:1` (WCAG AA) in both light and dark modes.

3. **Predictable Fixed Placement (Zero Hidden Controls):**

   * **Sticky Top Header (`56px`):** RTL right = brand or sticky `← رجوع` button; center = prominent class/subject switcher pill using `shortName || name` (`تمهيدي — الفقه ▾`, max-width constrained with `text-overflow: ellipsis` so 360 px screens never overflow); RTL left = notification bell (with high-contrast gold/red unread badge) + profile/mode button.

   * **Fixed Bottom Tab Bar (`62px`, Anti-Distortion Grid Contract — V3.6):**
     * Container MUST use equal-width CSS Grid (`display: grid; grid-template-columns: repeat(6, minmax(0, 1fr))` for student, `repeat(4, minmax(0, 1fr))` for teacher/supervisor; `padding: 0 4px env(safe-area-inset-bottom)`) — **never** `justify-content: space-around` flex layouts that shift icon spacing when Arabic labels vary in width.
     * Each tab button MUST use `display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px; min-width: 0; height: 62px; position: relative`.
     * Each icon MUST sit inside a fixed `22×22px` centered box (`flex-shrink: 0; display: block`) with a crisp Arabic label (`font-size: 11px; line-height: 1.2; text-align: center; white-space: nowrap; max-width: 100%; overflow: hidden; text-overflow: ellipsis`) directly beneath it.
     * The active top indicator pill (`width: 24px; height: 3px; border-radius: 999px`) MUST be centered cleanly (`left: 50%; transform: translateX(-50%); top: 0`) so it never drifts in RTL; unread badges anchor strictly to the icon wrapper (`22×22px`), never the outer tab cell.
     * Active tab highlighted in `#0F5132` (dark: `#3FCF95`), inactive tabs at ≥ `4.5:1` contrast (never faint/invisible). Verified automatically by **T49**.

4. **Cohesive Palette & Spacing Scale (Ibn Masoud V3 Identity):**

   * **Light:** `--bg: #FAFBF9`, `--card: #FFFFFF`, `--g: #0F5132`, `--gold: #C89B3C`, `--ink: #13201A`, `--mut: #52635A`, `--line: #DCE6E0`.

   * **Dark:** `--bg: #0C1310`, `--card: #121C17`, `--g: #3FCF95`, `--gold: #F6C935`, `--ink: #E6EFE9`, `--mut: #9CB0A5`, `--line: #24342C`.

   * **Spacing & Radii:** strict `4px` scale (`8, 12, 16, 20px`); cards `border-radius: 16px`, buttons/inputs `12px`, pills `999px`; subtle `0 2px 10px rgba(15,81,50,0.06)` card elevation in light mode.

### 16.9 Progressive Lesson Unlocking — Drip Control by Teacher (NEW V3.5)

Allows uploading the entire syllabus (thousands of questions) up front while keeping untaught lessons locked until the teacher covers them in class:

1. **Schema (`الدروس` / `LES`):** Add column `مفتوح` (`'نعم' | 'لا'`, default `'نعم'` for legacy migration and `'لا'` for newly seeded future lessons).

2. **Server Endpoint (`setLessonUnlocked` — whitelisted in `doPost`):**

   * `setLessonUnlocked(token, p: { classId: string; subjectId: string; lessonN: number; unlocked: boolean; notify?: boolean }): { ok: true; unlockedLessons: number[] } | Err`

   * Enforces `canAccess_(auth, classId, subjectId, 'exam_q')` (allowed for `owner` and the assigned `teacher` of that subject).

   * Updates `الدروس.مفتوح` inside `LockService`, synchronously invalidates `subj_v` / `content_`, and when `unlocked && notify`, appends a scoped announcement to `MSG` (`فُتح الدرس {n}: {name} في مادة {subjectName}`).

3. **Boot Payload (`boot`):** Includes `unlockedLessons: number[]` per active subject (derived from `الدروس` where `مفتوح !== 'لا'`), so even with static JSON files on GitHub Pages (`content/subjects/{id}.json`), locking/unlocking takes effect immediately without rebuilding static files!

4. **Client Enforcement (Student View):**

   * `studyItems()` filters strictly to `UNLOCKED_SET.has(i.l)` (alongside `!i.xo` and active `SUBJ_ID`).

   * Consequently, **Daily Review (`dailyQueue`), Practice modes (Traps, Frequent, Mistakes, Custom), Mock Exams (`wpick`), and Mastery % (`overall`, `mastered`, `seen`)** all compute strictly over **unlocked lessons only** — preventing students from seeing untaught questions or seeing artificially depressed mastery percentages early in the term.

   * In **`ذاكر`**, locked lessons appear muted with a `🔒` icon and caption `يُفتح بعد شرح الدرس في المعهد` (non-clickable). In **`المشجرات`**, any tree with a numeric `الدرس` (`tree.l`) not in `UNLOCKED_SET` renders with the same locked state; trees with an empty `الدرس` remain always accessible (V3.6).

5. **Teacher UI:** Inside the teacher dashboard for the active `(classId, subjectId)`, a compact **«الدروس المفتوحة»** drawer/card lists all lessons of that subject with a one-tap toggle switch per lesson (`مفتوح` / `مغلق`), an optional `إشعار الطلاب عند الفتح` checkbox (in-app bell notification), and a one-tap **`مشاركة إشعار الفتح على واتساب`** button (`waShare(buildWaText('lessonOpen', ...))`, V3.6) so students with closed browsers are notified immediately.