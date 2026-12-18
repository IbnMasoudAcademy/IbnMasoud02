/**
 * Ibn Masoud Academy Platform (V3.9) — Google Apps Script Backend
 * Implements Technical-Spec-Institute-V3.9.md (Sections 1–16, Tests T01–T54).
 * Multi-teacher, multi-class, hybrid CDN+Sheets, drip lesson/tree unlocking,
 * manual grading, private Drive media with dual cache, compact STATE,
 * 3-state attendance + recitation log, weekly backup, and year-end class promotion.
 */

var SH = {
  SET: 'الإعدادات', LES: 'الدروس', SRC: 'المصادر', TREE: 'المشجرات',
  Q: 'الأسئلة', IMG: 'الصور', ST: 'الطلاب', ATT: 'الحضور', ATT_SES: 'جلسات الحضور',
  LOG: 'السجل', STATE: 'الحالة', MOCK: 'الامتحانات التجريبية', EX: 'الامتحانات المؤقتة',
  RES: 'نتائج الامتحانات', MSG: 'الرسائل', DASH: 'المتابعة',
  CLASS: 'الفرق', TCH: 'المعلمون', SUBJ: 'المواد', ASSIGN: 'إسناد المعلمين',
  GRADES: 'الدرجات اليدوية', MEDIA: 'المرفقات', REQ: 'طلبات الانضمام'
};

var HEAD = {
  SET:     ['key', 'value'],
  CLASS:   ['class_id', 'الاسم', 'مفعّل'],
  TCH:     ['teacher_id', 'الاسم', 'الهاتف', 'الرقم السري', 'الدور', 'مفعّل'],
  SUBJ:    ['subject_id', 'الفرقة', 'الاسم', 'النوع', 'الفصل الدراسي', 'مفعّل', 'حجم المراجعة', 'هدف الإتقان', 'خطة التجريبي (JSON)', 'الاسم المختصر', 'رابط الكتاب'],
  ASSIGN:  ['teacher_id', 'class_id', 'subject_id', 'الدور'],
  LES:     ['الرقم', 'الاسم', 'المادة', 'مفتوح', 'رابط الصوت', 'رابط الملزمة'],
  SRC:     ['الرمز', 'الاسم'],
  TREE:    ['المعرف', 'العنوان', 'الشجرة (JSON)', 'المادة', 'الدرس'],
  Q:       ['المعرف', 'الدرس', 'النوع', 'السؤال', 'الإجابة', 'التصويب', 'بدائل خاطئة',
            'الشرح', 'المصدر', 'فخ', 'مفعّل', 'بيانات', 'أضافه', 'تاريخ الإضافة', 'المادة'],
  IMG:     ['المفتاح', 'العرض', 'الارتفاع', 'الجزء 1', 'الجزء 2'],
  ST:      ['رقم الجلوس', 'الاسم', 'الرقم السري', 'مفعّل', 'آخر دخول', 'مرات الدخول', 'رقم الهاتف',
            'تاريخ الإضافة', 'أضيف من', 'آخر اطلاع على الرسائل', 'آخر اطلاع على الإشعارات', 'الفرقة'],
  ATT:     ['رقم الجلوس', 'الاسم', 'عدد مرات الحضور', 'نسبة الحضور'],
  ATT_SES: ['session_id', 'التاريخ', 'الفرقة', 'المادة', 'المعلم', 'أرقام الحاضرين', 'عدد الحاضرين', 'ملاحظة', 'تقييمات التلاوة (JSON)', 'أرقام المعتذرين'],
  LOG:     ['الوقت', 'رقم الجلوس', 'الاسم', 'السؤال', 'الدرس', 'النوع', 'النتيجة (0-1)', 'الوضع'],
  STATE:   ['رقم الجلوس', 'الاسم', 'آخر مزامنة', 'أسئلة شوهدت', 'أسئلة متقنة', 'نسبة الإتقان',
            'أيام المذاكرة', 'أيام متتالية', 'بيانات التقدم'],
  MOCK:    ['الوقت', 'رقم الجلوس', 'الاسم', 'المعرف', 'الدرجة', 'الدقائق'],
  EX:      ['المعرف', 'العنوان', 'الأسئلة', 'المدة (دقيقة)', 'متاح حتى', 'موعد الإغلاق (ms)', 'عرض التصحيح', 'مفعّل', 'أنشئ في', 'الفرقة', 'المادة', 'أنشأه'],
  RES:     ['الامتحان', 'العنوان', 'رقم الجلوس', 'الاسم', 'بدأ', 'سلّم', 'الدرجة', 'من', 'النسبة', 'الدقائق',
            'الحالة', 'تفاصيل الأسئلة', 'الإجابات', 'تجربة الأستاذ'],
  MSG:     ['المعرف', 'الوقت', 'من', 'إلى', 'النوع', 'النص', 'رد على', 'قرأه الأستاذ', 'محذوف', 'الفرقة', 'المادة', 'المعلم', 'معرف العميل', 'مرفق'],
  GRADES:  ['المعرف', 'التاريخ', 'الفرقة', 'المادة', 'المعلم', 'النوع', 'العنوان', 'الدرجة العظمى', 'الدرجات (JSON)', 'ملاحظة'],
  MEDIA:   ['المعرف', 'الوقت', 'النوع', 'الفرقة', 'المادة', 'رقم الجلوس', 'المرجع', 'المعلم', 'معرف_درايف', 'التسمية', 'محذوف'],
  REQ:     ['المعرف', 'الوقت', 'النوع', 'الاسم', 'الهاتف', 'الفرقة', 'المادة', 'ملاحظة', 'الحالة', 'راجعه']
};

var TYPE_AR = {
  'صح وخطأ': 'tf', 'اختيار': 'mcq', 'أكمل': 'multi', 'بطاقة': 'card',
  'مقارنة': 'cmp', 'رسم': 'dia', 'ترتيب': 'ord', 'مقالي': 'sc'
};
var TYPE_EN = {
  tf: 'صح وخطأ', mcq: 'اختيار', multi: 'أكمل', card: 'بطاقة',
  cmp: 'مقارنة', dia: 'رسم', ord: 'ترتيب', sc: 'مقالي'
};

var VALID_ROLES = {
  owner: true,
  general_supervisor: true,
  class_supervisor: true,
  teacher: true,
  assistant: true
};

var VALID_GRADE_KINDS = {
  'تحريري': true,
  'شفوي': true,
  'تطبيق عملي': true
};

var VALID_MEDIA_MIME = {
  'image/jpeg': true,
  'image/webp': true,
  'image/png': true
};

var DEFAULT_SETTINGS = {
  course_name: 'أكاديمية ابن مسعود للعلوم الشرعية',
  course_code: 'IMS',
  app_title: 'أكاديمية ابن مسعود',
  teacher_name: 'أستاذ المادة',
  signature: 'إدارة أكاديمية ابن مسعود للعلوم الشرعية',
  app_url: '',
  wa_group_url: '',
  admin_wa_phone: '',
  show_leaderboard: 'نعم',
  first_seat: '1001',
  pin_length: '4',
  token_days: '30',
  daily_size: '15',
  mastery_goal: '0.8',
  stale_days: '7',
  remind_idle_days: '3',
  poll_seconds: '60',
  exam_grace_sec: '90',
  home_figure: 'peaks',
  manifest_url: '',
  guide_student_url: '',
  guide_teacher_url: '',
  guide_supervisor_url: '',
  mock_blueprint: JSON.stringify({
    total: 20, minutes: 120,
    sections: [
      { key: 'q1', title: 'السؤال الأول: صح أو خطأ مع التصويب', parts: [{ type: 'tf', count: 10, marks: 5 }] },
      { key: 'q2', title: 'السؤال الثاني: أكمل', parts: [{ type: 'multi', count: 10, marks: 5 }] },
      { key: 'q3', title: 'السؤال الثالث', parts: [{ type: 'cmp', count: 3, marks: 3 }, { type: 'dia', count: 1, marks: 2 }] },
      { key: 'q4', title: 'السؤال الرابع: مقالي', parts: [{ type: 'sc', count: 1, marks: 5 }] }
    ]
  })
};

/* ==================== CORE UTILITIES ==================== */

function nd(s) {
  return String(s == null ? '' : s).trim()
    .replace(/[٠-٩]/g, function(d) { return '٠١٢٣٤٥٦٧٨٩'.indexOf(d); })
    .replace(/[۰-۹]/g, function(d) { return '۰۱۲۳۴۵۶۷۸۹'.indexOf(d); });
}

function normName_(s) {
  return String(s == null ? '' : s).trim().replace(/\s+/g, ' ');
}

function safeCell_(v) {
  if (typeof v !== 'string') return v;
  if (/^[=+\-@]/.test(v)) return "'" + v;
  return v;
}

function phoneOk(p) {
  return /^01[0125]\d{8}$/.test(nd(p).replace(/\D/g, ''));
}

function normPhone_(p) {
  var d = nd(p).replace(/\D/g, '');
  if (d.startsWith('0020')) d = '0' + d.slice(4);
  else if (d.startsWith('20') && d.length === 12) d = '0' + d.slice(2);
  else if (d.length === 10 && d[0] === '1') d = '0' + d;
  return d;
}

function round2_(x) {
  return Math.round(Number(x || 0) * 100) / 100;
}

function shuffle_(arr) {
  var a = arr.slice();
  for (var i = a.length - 1; i > 0; i--) {
    var j = Math.floor(Math.random() * (i + 1));
    var t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}

function ss_() { return SpreadsheetApp.getActiveSpreadsheet(); }
function sheet_(name) { return ss_().getSheetByName(name); }
function props_() { return PropertiesService.getScriptProperties(); }
function cache_() { return CacheService.getScriptCache(); }

function secret_() {
  var p = props_();
  var s = p.getProperty('SECRET');
  if (!s) {
    s = Utilities.getUuid() + Utilities.getUuid();
    p.setProperty('SECRET', s);
  }
  return s;
}

function constTimeEq_(a, b) {
  a = String(a || '');
  b = String(b || '');
  var diff = a.length ^ b.length;
  var len = Math.max(a.length, b.length);
  for (var i = 0; i < len; i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

function hmacSign_(payload) {
  return Utilities.base64EncodeWebSafe(
    Utilities.computeHmacSha256Signature(payload, secret_())
  ).replace(/=+$/, '');
}

function signStudentToken_(seat, expMs) {
  var payload = String(seat) + '|' + String(expMs);
  return payload + '|' + hmacSign_(payload);
}

function signStaffToken_(teacherId, role, expMs) {
  var payload = String(teacherId) + '|' + String(role) + '|' + String(expMs);
  return payload + '|' + hmacSign_(payload);
}

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    return { ok: false, busy: true, msg: 'الخادم مشغول، أعد المحاولة بعد قليل' };
  }
  try {
    return fn();
  } finally {
    try { lock.releaseLock(); } catch (e) {}
  }
}

function todayStr_(ms) {
  var d = ms ? new Date(ms) : new Date();
  return Utilities.formatDate(d, Session.getScriptTimeZone() || 'Africa/Cairo', 'yyyy-MM-dd');
}

function parseJsonSafe_(raw, def) {
  if (!raw) return def;
  try { return JSON.parse(String(raw)); } catch (e) { return def; }
}

/* ==================== CACHE INDICES (Section 16.7 B3) ==================== */

function getCacheJson_(key) {
  try {
    var raw = cache_().get(key);
    if (raw) return JSON.parse(raw);
  } catch (e) {}
  return null;
}

function putCacheJson_(key, obj, ttl) {
  try {
    var s = JSON.stringify(obj);
    if (s.length < 95000) cache_().put(key, s, ttl || 600);
  } catch (e) {}
}

function delCache_(keys) {
  try {
    var arr = Array.isArray(keys) ? keys : [keys];
    var c = cache_();
    for (var i = 0; i < arr.length; i++) c.remove(arr[i]);
  } catch (e) {}
}

function invalidateActive_() { delCache_('active_v'); }
function invalidateTch_() { delCache_('tch_v'); }
function invalidateSubj_() { delCache_('subj_v'); clearContentCache_(); }
function invalidateExams_() {
  delCache_('exams_v');
  props_().setProperty('EX_STAMP', String(Date.now()));
}
function invalidateMsgs_() { delCache_('msgs_v'); }
function invalidateAtt_() { delCache_('att_idx'); }
function invalidateGrades_() { delCache_('grades_v'); }
function invalidateMedia_() { delCache_('media_v'); }

/* ==================== SETTINGS & INSTITUTE METADATA ==================== */

function getSettings_() {
  var out = {};
  for (var k in DEFAULT_SETTINGS) out[k] = DEFAULT_SETTINGS[k];
  var sh = sheet_(SH.SET);
  if (sh && sh.getLastRow() >= 2) {
    var vals = sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues();
    for (var i = 0; i < vals.length; i++) {
      var key = String(vals[i][0] || '').trim();
      if (key) out[key] = String(vals[i][1] == null ? '' : vals[i][1]).trim();
    }
  }
  return out;
}

function getSetting_(key) {
  return getSettings_()[key] || '';
}

function numSetting_(settings, key, def) {
  var v = Number(nd(settings[key]));
  return isFinite(v) && v > 0 ? v : def;
}

function parseBlueprint_(raw) {
  var bp = parseJsonSafe_(raw, null);
  if (bp && Array.isArray(bp.sections)) return bp;
  return JSON.parse(DEFAULT_SETTINGS.mock_blueprint);
}

function getInstituteMeta_() {
  var hit = getCacheJson_('subj_v');
  if (hit) return hit;

  var settings = getSettings_();
  var classes = [];
  var classMap = {};
  var cSh = sheet_(SH.CLASS);
  if (cSh && cSh.getLastRow() >= 2) {
    var cVals = cSh.getRange(2, 1, cSh.getLastRow() - 1, Math.max(3, cSh.getLastColumn())).getValues();
    for (var i = 0; i < cVals.length; i++) {
      var cid = String(cVals[i][0] || '').trim();
      if (!cid) continue;
      var cObj = { id: cid, name: String(cVals[i][1] || cid).trim(), active: String(cVals[i][2] || 'نعم').trim() !== 'لا' };
      classes.push(cObj);
      classMap[cid] = cObj;
    }
  }
  if (!classes.length) {
    var defC = { id: 'default', name: settings.course_name || 'الفرقة الأساسية', active: true };
    classes.push(defC);
    classMap['default'] = defC;
  }

  var subjects = [];
  var subjMap = {};
  var sSh = sheet_(SH.SUBJ);
  if (sSh && sSh.getLastRow() >= 2) {
    var sVals = sSh.getRange(2, 1, sSh.getLastRow() - 1, Math.max(11, sSh.getLastColumn())).getValues();
    for (var j = 0; j < sVals.length; j++) {
      var sid = String(sVals[j][0] || '').trim();
      if (!sid) continue;
      var sClass = String(sVals[j][1] || classes[0].id).trim();
      var sName = String(sVals[j][2] || sid).trim();
      var kind = String(sVals[j][3] || 'علمي').trim() === 'تلاوة' ? 'تلاوة' : 'علمي';
      var term = String(sVals[j][4] || '1').trim();
      var active = String(sVals[j][5] || 'نعم').trim() !== 'لا';
      var dSize = Number(nd(sVals[j][6])) || numSetting_(settings, 'daily_size', 15);
      var mGoal = Number(nd(sVals[j][7])) || Number(nd(settings.mastery_goal)) || 0.8;
      var bpRaw = String(sVals[j][8] || '').trim();
      var bp = bpRaw ? parseJsonSafe_(bpRaw, null) : parseBlueprint_(settings.mock_blueprint);
      var shortName = String(sVals[j][9] || '').trim() || sName;
      var bookUrl = String(sVals[j][10] || '').trim();
      var sObj = {
        id: sid, classId: sClass, name: sName, shortName: shortName,
        kind: kind, term: term, active: active,
        dailySize: dSize, masteryGoal: mGoal, blueprint: bp, bookUrl: bookUrl
      };
      subjects.push(sObj);
      subjMap[sid] = sObj;
    }
  }

  var lessons = [];
  var unlockedBySubj = {};
  var lessonSubjMap = {};
  var lSh = sheet_(SH.LES);
  if (lSh && lSh.getLastRow() >= 2) {
    var lVals = lSh.getRange(2, 1, lSh.getLastRow() - 1, Math.max(6, lSh.getLastColumn())).getValues();
    for (var k = 0; k < lVals.length; k++) {
      var ln = Number(nd(lVals[k][0]));
      var lname = String(lVals[k][1] || '').trim();
      if (!ln || !lname) continue;
      var lSubj = String(lVals[k][2] || '').trim();
      var unlocked = String(lVals[k][3] || 'نعم').trim() !== 'لا';
      var audioUrl = String(lVals[k][4] || '').trim();
      var pdfUrl = String(lVals[k][5] || '').trim();
      lessons.push({ n: ln, name: lname, subj: lSubj, unlocked: unlocked, audioUrl: audioUrl, pdfUrl: pdfUrl });
      lessonSubjMap[ln] = lSubj;
      if (lSubj) {
        if (!unlockedBySubj[lSubj]) unlockedBySubj[lSubj] = [];
        if (unlocked) unlockedBySubj[lSubj].push(ln);
      }
    }
  }
  lessons.sort(function(a, b) { return a.n - b.n; });

  // Synthesize subjects from lessons for legacy single/dual-subject V2 sheets without المواد rows
  if (!subjects.length) {
    var seenS = {};
    var defClassId = classes[0].id;
    for (var li = 0; li < lessons.length; li++) {
      var ls = lessons[li].subj || 'main';
      if (!seenS[ls]) {
        seenS[ls] = true;
        var syn = {
          id: ls, classId: defClassId, name: ls === 'main' ? settings.course_name : ls,
          shortName: ls === 'main' ? (settings.app_title || settings.course_name) : ls,
          kind: 'علمي', term: '1', active: true,
          dailySize: numSetting_(settings, 'daily_size', 15),
          masteryGoal: Number(nd(settings.mastery_goal)) || 0.8,
          blueprint: parseBlueprint_(settings.mock_blueprint)
        };
        subjects.push(syn);
        subjMap[ls] = syn;
      }
    }
    if (!subjects.length) {
      var fallbackSubj = {
        id: 'main', classId: defClassId, name: settings.course_name, shortName: settings.app_title || settings.course_name,
        kind: 'علمي', term: '1', active: true,
        dailySize: numSetting_(settings, 'daily_size', 15),
        masteryGoal: Number(nd(settings.mastery_goal)) || 0.8,
        blueprint: parseBlueprint_(settings.mock_blueprint)
      };
      subjects.push(fallbackSubj);
      subjMap['main'] = fallbackSubj;
    }
  }

  // Ensure unlockedBySubj has entries for every subject
  for (var si = 0; si < subjects.length; si++) {
    var sbId = subjects[si].id;
    if (!unlockedBySubj[sbId]) {
      unlockedBySubj[sbId] = [];
      for (var lj = 0; lj < lessons.length; lj++) {
        if ((lessons[lj].subj === sbId || (!lessons[lj].subj && sbId === 'main')) && lessons[lj].unlocked) {
          unlockedBySubj[sbId].push(lessons[lj].n);
        }
      }
    }
  }

  var meta = {
    classes: classes,
    classMap: classMap,
    subjects: subjects,
    subjMap: subjMap,
    lessons: lessons,
    lessonSubjMap: lessonSubjMap,
    unlockedBySubj: unlockedBySubj
  };
  putCacheJson_('subj_v', meta, 600);
  return meta;
}

/* ==================== STAFF, STUDENTS & RBAC ==================== */

function getStaffIndex_() {
  var hit = getCacheJson_('tch_v');
  if (hit) return hit;

  var teachers = {};
  var byPhone = {};
  var sh = sheet_(SH.TCH);
  if (sh && sh.getLastRow() >= 2) {
    var vals = sh.getRange(2, 1, sh.getLastRow() - 1, Math.max(6, sh.getLastColumn())).getValues();
    for (var i = 0; i < vals.length; i++) {
      var tid = String(vals[i][0] || '').trim();
      if (!tid) continue;
      var phone = normPhone_(vals[i][2]);
      var role = String(vals[i][4] || 'teacher').trim();
      if (!VALID_ROLES[role]) role = 'teacher';
      var rec = {
        id: tid,
        name: String(vals[i][1] || tid).trim(),
        phone: phone,
        pin: nd(vals[i][3]),
        role: role,
        active: String(vals[i][5] || 'نعم').trim() !== 'لا',
        assignments: []
      };
      teachers[tid] = rec;
      if (phone) byPhone[phone] = tid;
    }
  }

  var aSh = sheet_(SH.ASSIGN);
  if (aSh && aSh.getLastRow() >= 2) {
    var aVals = aSh.getRange(2, 1, aSh.getLastRow() - 1, Math.max(4, aSh.getLastColumn())).getValues();
    for (var j = 0; j < aVals.length; j++) {
      var atid = String(aVals[j][0] || '').trim();
      var acid = String(aVals[j][1] || '').trim();
      var asid = String(aVals[j][2] || '').trim();
      var arole = String(aVals[j][3] || '').trim();
      if (!atid || !acid || !asid) continue;
      if (teachers[atid]) {
        teachers[atid].assignments.push({ classId: acid, subjectId: asid, role: arole || teachers[atid].role });
      }
    }
  }

  var idx = { teachers: teachers, byPhone: byPhone };
  putCacheJson_('tch_v', idx, 60);
  return idx;
}

function getActiveStudentsIndex_() {
  var hit = getCacheJson_('active_v');
  if (hit) return hit;

  var meta = getInstituteMeta_();
  var defClass = meta.classes.length ? meta.classes[0].id : 'default';
  var map = {};
  var sh = sheet_(SH.ST);
  if (sh && sh.getLastRow() >= 2) {
    var vals = sh.getRange(2, 1, sh.getLastRow() - 1, Math.max(12, sh.getLastColumn())).getValues();
    for (var i = 0; i < vals.length; i++) {
      var seat = nd(vals[i][0]);
      if (!seat) continue;
      var active = String(vals[i][3] || 'نعم').trim() !== 'لا';
      if (active) {
        map[seat] = {
          seat: Number(seat),
          name: String(vals[i][1] || '').trim(),
          classId: String(vals[i][11] || '').trim() || defClass
        };
      }
    }
  }
  putCacheJson_('active_v', map, 600);
  return map;
}

function verify_(token) {
  if (!token || typeof token !== 'string') return null;
  var parts = token.split('|');

  // Student token: 3 parts (seat|expMs|sig). Legacy 3-part 'T' tokens are STRICTLY REJECTED (T41).
  if (parts.length === 3) {
    var seat = parts[0];
    if (!seat || seat === 'T') return null;
    var expMs = Number(parts[1]);
    var sig = parts[2];
    if (!isFinite(expMs) || expMs < Date.now()) return null;
    var expected = hmacSign_(seat + '|' + parts[1]);
    if (!constTimeEq_(sig, expected)) return null;
    var activeMap = getActiveStudentsIndex_();
    var stu = activeMap[seat];
    if (!stu) return null;
    return { kind: 'student', seat: stu.seat, seatStr: seat, name: stu.name, classId: stu.classId };
  }

  // V3 Staff token: 4 parts (teacherId|role|expMs|sig)
  if (parts.length === 4) {
    var tid = parts[0];
    var role = parts[1];
    var sExp = Number(parts[2]);
    var sSig = parts[3];
    if (!tid || !role || !isFinite(sExp) || sExp < Date.now()) return null;
    var sExpected = hmacSign_(tid + '|' + role + '|' + parts[2]);
    if (!constTimeEq_(sSig, sExpected)) return null;

    if (tid === 'OWNER' && role === 'owner') {
      return { kind: 'staff', teacherId: 'OWNER', name: 'الإدارة', role: 'owner', assignments: [] };
    }
    var staffIdx = getStaffIndex_();
    var rec = staffIdx.teachers[tid];
    if (!rec || !rec.active) return null;
    // Live role from sheet overrides token role for immediate security
    return {
      kind: 'staff',
      teacherId: rec.id,
      name: rec.name,
      role: rec.role,
      assignments: rec.assignments || []
    };
  }

  return null;
}

function canAccess_(auth, classId, subjectId, action) {
  if (!auth || auth.kind !== 'staff') return false;
  var role = auth.role;
  if (role === 'owner') return true;
  if (action === 'admin') return false;

  if (role === 'general_supervisor') {
    return action === 'read' || action === 'attendance' || action === 'message';
  }

  var assigns = auth.assignments || [];
  var meta = getInstituteMeta_();

  if (role === 'class_supervisor') {
    if (action !== 'read' && action !== 'attendance' && action !== 'message' && action !== 'student_edit') return false;
    if (!classId) return assigns.length > 0;
    var hasClass = false;
    for (var i = 0; i < assigns.length; i++) {
      if (assigns[i].classId === classId && (assigns[i].subjectId === '*' || !subjectId || assigns[i].subjectId === subjectId)) {
        hasClass = true;
        break;
      }
    }
    if (!hasClass) return false;
    if (subjectId && subjectId !== '*') {
      var sb = meta.subjMap[subjectId];
      if (sb && sb.classId !== classId) return false;
    }
    return true;
  }

  if (role === 'teacher') {
    if (action !== 'read' && action !== 'attendance' && action !== 'message' && action !== 'exam_q') return false;
    for (var j = 0; j < assigns.length; j++) {
      var a = assigns[j];
      if (a.classId === classId && (a.subjectId === subjectId || a.subjectId === '*')) return true;
    }
    return false;
  }

  if (role === 'assistant') {
    if (action !== 'read' && action !== 'attendance') return false;
    for (var k = 0; k < assigns.length; k++) {
      var as = assigns[k];
      if (as.classId === classId && (as.subjectId === subjectId || as.subjectId === '*')) return true;
    }
    return false;
  }

  return false;
}

function getStaffScopes_(auth) {
  var meta = getInstituteMeta_();
  var out = [];
  var seen = {};
  var pushScope = function(cid, sid) {
    var key = cid + '::' + sid;
    if (seen[key]) return;
    var c = meta.classMap[cid];
    var s = meta.subjMap[sid];
    if (!c || !s) return;
    seen[key] = true;
    out.push({
      classId: c.id,
      className: c.name,
      subjectId: s.id,
      subjectName: s.name,
      shortName: s.shortName || s.name,
      kind: s.kind,
      active: s.active,
      term: s.term
    });
  };

  if (auth.role === 'owner' || auth.role === 'general_supervisor') {
    for (var i = 0; i < meta.subjects.length; i++) {
      var s = meta.subjects[i];
      if (s.active || auth.role === 'owner') pushScope(s.classId, s.id);
    }
    return out;
  }

  var assigns = auth.assignments || [];
  for (var j = 0; j < assigns.length; j++) {
    var a = assigns[j];
    if (a.subjectId === '*') {
      for (var k = 0; k < meta.subjects.length; k++) {
        if (meta.subjects[k].classId === a.classId && meta.subjects[k].active) {
          pushScope(a.classId, meta.subjects[k].id);
        }
      }
    } else {
      pushScope(a.classId, a.subjectId);
    }
  }
  return out;
}

function canAccessStudentExam_(caller, exam, activeSubjSet) {
  if (!caller || !exam) return false;
  if (exam.classId && caller.classId && exam.classId !== caller.classId) return false;
  if (exam.subjectId && activeSubjSet && !activeSubjSet[exam.subjectId]) return false;
  return true;
}

/* ==================== SHEET SETUP & MIGRATION (T01, T23) ==================== */

function styleHeader_(sh, cols) {
  try {
    sh.setRightToLeft(true);
    sh.setFrozenRows(1);
    var r = sh.getRange(1, 1, 1, cols);
    r.setFontWeight('bold').setFontColor('#ffffff').setBackground('#0f5132');
  } catch (e) {}
}

function ensureSheet_(name, headers, hide) {
  var ss = ss_();
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    if (headers && headers.length) {
      sh.getRange(1, 1, 1, headers.length).setValues([headers]);
      styleHeader_(sh, headers.length);
    }
    if (hide) { try { sh.hideSheet(); } catch (e) {} }
  }
  return sh;
}

function ensureTrailingHeaders_(sheetName, expectedHeaders) {
  var sh = sheet_(sheetName);
  if (!sh) return;
  var lastCol = Math.max(sh.getLastColumn(), 1);
  var row1 = sh.getRange(1, 1, 1, lastCol).getValues()[0];
  var existing = {};
  for (var i = 0; i < row1.length; i++) existing[String(row1[i] || '').trim()] = i + 1;
  var added = 0;
  for (var j = 0; j < expectedHeaders.length; j++) {
    var h = expectedHeaders[j];
    if (!existing[h]) {
      var colIdx = lastCol + added + 1;
      sh.getRange(1, colIdx).setValue(h);
      added++;
    }
  }
  if (added > 0) styleHeader_(sh, lastCol + added);
}

function migrateSchema_() {
  var metaBefore = null;
  // Ensure all V3–V3.9 sheets exist without altering existing rows
  ensureSheet_(SH.CLASS, HEAD.CLASS, false);
  ensureSheet_(SH.TCH, HEAD.TCH, false);
  ensureSheet_(SH.SUBJ, HEAD.SUBJ, false);
  ensureSheet_(SH.ASSIGN, HEAD.ASSIGN, false);
  ensureSheet_(SH.ATT_SES, HEAD.ATT_SES, false);
  ensureSheet_(SH.GRADES, HEAD.GRADES, false);
  ensureSheet_(SH.MEDIA, HEAD.MEDIA, false);
  ensureSheet_(SH.REQ, HEAD.REQ, false);

  // Add missing trailing columns on existing sheets (T23)
  ensureTrailingHeaders_(SH.LES, HEAD.LES);
  ensureTrailingHeaders_(SH.TREE, HEAD.TREE);
  ensureTrailingHeaders_(SH.Q, HEAD.Q);
  ensureTrailingHeaders_(SH.ST, HEAD.ST);
  ensureTrailingHeaders_(SH.EX, HEAD.EX);
  ensureTrailingHeaders_(SH.MSG, HEAD.MSG);
  ensureTrailingHeaders_(SH.SUBJ, HEAD.SUBJ);
  ensureTrailingHeaders_(SH.ATT_SES, HEAD.ATT_SES);

  // Fill default 'نعم' for LES.مفتوح when blank on legacy rows
  var lSh = sheet_(SH.LES);
  if (lSh && lSh.getLastRow() >= 2) {
    var lr = lSh.getLastRow() - 1;
    var lv = lSh.getRange(2, 1, lr, 4).getValues();
    var changed = false;
    for (var i = 0; i < lv.length; i++) {
      if (lv[i][0] && !String(lv[i][3] || '').trim()) {
        lv[i][3] = 'نعم';
        changed = true;
      }
    }
    if (changed) lSh.getRange(2, 1, lr, 4).setValues(lv);
  }

  // Ensure default class exists if CLASS is empty and students exist
  var cSh = sheet_(SH.CLASS);
  var defClass = 'prep';
  if (cSh && cSh.getLastRow() >= 2) {
    defClass = String(cSh.getRange(2, 1).getValue() || 'prep').trim() || 'prep';
  } else if (cSh) {
    cSh.getRange(2, 1, 1, 3).setValues([[defClass, 'الفرقة الأساسية', 'نعم']]);
  }

  // Backfill ST[11] (الفرقة) on legacy student rows
  var stSh = sheet_(SH.ST);
  if (stSh && stSh.getLastRow() >= 2) {
    var sr = stSh.getLastRow() - 1;
    var sv = stSh.getRange(2, 1, sr, 12).getValues();
    var stChanged = false;
    for (var j = 0; j < sv.length; j++) {
      if (sv[j][0] && !String(sv[j][11] || '').trim()) {
        sv[j][11] = defClass;
        stChanged = true;
      }
    }
    if (stChanged) stSh.getRange(2, 1, sr, 12).setValues(sv);
  }

  invalidateActive_();
  invalidateSubj_();
  invalidateTch_();
  return { ok: true };
}

function colLetter_(n) {
  var s = '';
  while (n > 0) {
    var m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function rebuildDashboard_(lesCount, staleDays) {
  var ss = ss_();
  var sh = ss.getSheetByName(SH.DASH);
  if (!sh) sh = ss.insertSheet(SH.DASH);
  sh.clear();
  var head = ['رقم الجلوس', 'الاسم', 'الحالة', 'مرات الدخول', 'آخر دخول', 'نسبة الحضور',
    'آخر إجابة', 'أيام المذاكرة', 'الإجابات', 'الدقة', 'شوهدت', 'متقنة', 'الإتقان', 'أفضل تجريبي', 'التجريبية'];
  for (var i = 1; i <= lesCount; i++) head.push('الدرس ' + i);
  sh.getRange(1, 1, 1, head.length).setValues([head]);
  styleHeader_(sh, head.length);
}

function ensurePrivateDriveFolder_(propKey, folderName) {
  var p = props_();
  var fid = p.getProperty(propKey);
  if (fid) {
    try {
      var existing = DriveApp.getFolderById(fid);
      if (existing && !existing.isTrashed()) return existing;
    } catch (e) {}
  }
  try {
    var folder = DriveApp.createFolder(folderName);
    try { folder.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE); } catch (e) {}
    p.setProperty(propKey, folder.getId());
    return folder;
  } catch (e) {
    return null;
  }
}

function setup() {
  var allKeys = [
    'SET', 'CLASS', 'TCH', 'SUBJ', 'ASSIGN', 'LES', 'SRC', 'TREE', 'Q', 'IMG',
    'ST', 'ATT', 'ATT_SES', 'LOG', 'STATE', 'MOCK', 'EX', 'RES', 'MSG', 'GRADES', 'MEDIA', 'REQ'
  ];
  for (var i = 0; i < allKeys.length; i++) {
    var k = allKeys[i];
    ensureSheet_(SH[k], HEAD[k], k === 'IMG');
  }

  // Seed default settings only if SET sheet is empty
  var setSh = sheet_(SH.SET);
  if (setSh.getLastRow() < 2) {
    var sRows = [];
    for (var sk in DEFAULT_SETTINGS) sRows.push([sk, DEFAULT_SETTINGS[sk]]);
    setSh.getRange(2, 1, sRows.length, 2).setValues(sRows);
  }

  migrateSchema_();
  secret_();

  var meta = getInstituteMeta_();
  var settings = getSettings_();
  rebuildDashboard_(meta.lessons.length || 1, numSetting_(settings, 'stale_days', 7));

  // Ensure private Drive media folder if DriveApp is available
  try {
    if (typeof DriveApp !== 'undefined') {
      ensurePrivateDriveFolder_('MEDIA_FOLDER_ID', (settings.app_title || 'IbnMasoud') + '_Media_Private');
    }
  } catch (e) {}

  clearContentCache_();
  var hasPin = !!props_().getProperty('TEACHER_PIN');
  if (!hasPin) {
    try {
      SpreadsheetApp.getUi().alert('تم إنشاء الأوراق، لكن يجب تعيين الرقم السري للأستاذ من القائمة «تعيين رقم الأستاذ» قبل النشر.');
    } catch (e) {}
  }
  return { ok: true, needsPin: !hasPin };
}

function onOpen() {
  try {
    SpreadsheetApp.getUi().createMenu(getSetting_('app_title') || 'أكاديمية ابن مسعود')
      .addItem('إعداد', 'setup')
      .addItem('تعيين رقم الأستاذ', 'setTeacherPin')
      .addItem('فحص بنك الأسئلة', 'checkBank')
      .addItem('تحديث المحتوى', 'refreshContent')
      .addItem('توليد الأرقام السرية', 'fillPins')
      .addItem('من لم يستخدم التطبيق', 'whoHasNotUsed')
      .addItem('ترحيل بيانات الطلاب', 'migratePeople')
      .addItem('مسودة الامتحان النهائي', 'buildExamDraft')
      .addItem('نسخة احتياطية الآن', 'backupWorkbook')
      .addItem('تفعيل النسخ الاحتياطي الأسبوعي', 'setupWeeklyBackup')
      .addToUi();
  } catch (e) {}
}

function setTeacherPin() {
  var ui = SpreadsheetApp.getUi();
  var res = ui.prompt('تعيين رقم الأستاذ', 'أدخل الرقم السري للمالك (6 إلى 8 أرقام):', ui.ButtonSet.OK_CANCEL);
  if (res.getSelectedButton() !== ui.Button.OK) return;
  var pin = nd(res.getResponseText());
  if (!/^\d{6,8}$/.test(pin)) {
    ui.alert('يجب أن يكون الرقم السري من 6 إلى 8 أرقام.');
    return;
  }
  props_().setProperty('TEACHER_PIN', pin);
  ui.alert('تم حفظ الرقم السري بنجاح.');
}

function onEdit(e) {
  try {
    if (!e || !e.range) return;
    var name = e.range.getSheet().getName();
    if (name === SH.SET || name === SH.LES || name === SH.SRC || name === SH.TREE ||
        name === SH.Q || name === SH.IMG || name === SH.SUBJ || name === SH.CLASS) {
      invalidateSubj_();
    } else if (name === SH.TCH || name === SH.ASSIGN) {
      invalidateTch_();
      invalidateSubj_();
    } else if (name === SH.ST) {
      invalidateActive_();
    }
  } catch (err) {}
}

/* ==================== CONTENT MODEL & CACHING (Sections 6, 12.1, 16.2) ==================== */

function splitPipe_(s) {
  return String(s == null ? '' : s).split('|').map(function(x) { return x.trim(); }).filter(Boolean);
}

function rowToItem_(row, validLessonsMap, seenIds, rowNum) {
  var id = String(row[0] == null ? '' : row[0]).trim();
  var en = String(row[10] == null ? 'نعم' : row[10]).trim() || 'نعم';
  if (!id || en === 'لا' || en === 'لا_امتحان') return { skip: true, id: id, disabled: (en === 'لا' || en === 'لا_امتحان'), subj: String(row[14] || '').trim() };
  if (seenIds[id]) return { err: 'الصف ' + rowNum + ' (' + id + '): المعرف مكرر' };
  seenIds[id] = true;

  var l = Number(nd(row[1]));
  if (!l || !validLessonsMap[l]) return { err: 'الصف ' + rowNum + ' (' + id + '): رقم الدرس غير صحيح' };

  var typeAr = String(row[2] || '').trim();
  var t = TYPE_AR[typeAr];
  if (!t) return { err: 'الصف ' + rowNum + ' (' + id + '): نوع السؤال غير معروف' };

  var q = String(row[3] || '').trim();
  if (!q) return { err: 'الصف ' + rowNum + ' (' + id + '): نص السؤال فارغ' };

  var ans = String(row[4] == null ? '' : row[4]).trim();
  var corr = String(row[5] == null ? '' : row[5]).trim();
  var wrong = String(row[6] == null ? '' : row[6]).trim();
  var exp = String(row[7] == null ? '' : row[7]).trim();
  var srcStr = String(row[8] == null ? '' : row[8]).trim();
  var trap = String(row[9] == null ? '' : row[9]).trim() === 'نعم';
  var dataRaw = String(row[11] == null ? '' : row[11]).trim();
  var addedBy = String(row[12] == null ? '' : row[12]).trim() || 'البنك';
  var subj = String(row[14] == null ? '' : row[14]).trim() || validLessonsMap[l];

  var data = {};
  if (dataRaw) {
    try { data = JSON.parse(dataRaw); }
    catch (err) { return { err: 'الصف ' + rowNum + ' (' + id + '): بيانات JSON غير صالحة' }; }
  }

  var it = { id: id, l: l, t: t, q: q, s: srcStr ? srcStr.split(/\s+/).filter(Boolean) : [] };
  if (trap) it.trap = true;
  if (en === 'امتحان') it.xo = true;
  if (subj) it.subj = subj;
  if (addedBy && addedBy !== 'البنك') it.by = addedBy;

  if (t === 'tf') {
    if (ans !== 'صح' && ans !== 'خطأ') return { err: 'الصف ' + rowNum + ' (' + id + '): إجابة صح وخطأ غير صحيحة' };
    it.a = ans === 'صح';
    if (!it.a) {
      var dtf = splitPipe_(wrong);
      if (!corr || dtf.length < 2) return { err: 'الصف ' + rowNum + ' (' + id + '): عبارة خطأ بدون تصويب أو بديلين' };
      it.c = corr;
      it.d = dtf;
    }
    if (exp) it.e = exp;
  } else if (t === 'mcq') {
    var dmcq = splitPipe_(wrong);
    if (!ans || dmcq.length < 2) return { err: 'الصف ' + rowNum + ' (' + id + '): اختيار بدون إجابة أو بديلين' };
    it.a = ans;
    it.d = dmcq;
    if (data.img) it.img = data.img;
    if (exp) it.e = exp;
  } else if (t === 'multi') {
    var am = splitPipe_(ans);
    var dm = splitPipe_(wrong);
    if (am.length < 1 || dm.length < 1) return { err: 'الصف ' + rowNum + ' (' + id + '): أكمل يحتاج إجابة وبديلًا' };
    it.a = am;
    it.d = dm;
    if (exp) it.e = exp;
  } else if (t === 'card') {
    if (!ans) return { err: 'الصف ' + rowNum + ' (' + id + '): بطاقة بدون إجابة' };
    it.a = ans;
    it.k = data.k || 'فكرة';
    if (Array.isArray(data.flow) && data.flow.length) it.flow = data.flow;
    if (exp) it.note = exp;
  } else if (t === 'cmp') {
    if (!Array.isArray(data.h) || data.h.length !== 2 || !Array.isArray(data.rows) || data.rows.length < 1) {
      return { err: 'الصف ' + rowNum + ' (' + id + '): مقارنة ناقصة' };
    }
    it.h = data.h;
    it.rows = data.rows;
  } else if (t === 'dia') {
    if (!data.img || !Array.isArray(data.spots) || data.spots.length < 2 || !data.name) {
      return { err: 'الصف ' + rowNum + ' (' + id + '): رسم ناقص البيانات' };
    }
    it.img = data.img;
    it.spots = data.spots;
    it.name = data.name;
    it.name_d = Array.isArray(data.name_d) ? data.name_d : [];
    if (data.use) it.use = data.use;
    if (Array.isArray(data.extra) && data.extra.length) it.extra = data.extra;
    if (data.printed) it.printed = true;
    if (exp) it.note = exp;
  } else if (t === 'ord') {
    var ao = splitPipe_(ans);
    if (ao.length < 2) return { err: 'الصف ' + rowNum + ' (' + id + '): ترتيب يحتاج خطوتين على الأقل' };
    it.a = ao;
    if (exp) it.e = exp;
  } else if (t === 'sc') {
    var pts = splitPipe_(ans);
    if (pts.length < 2 || !data.tree) return { err: 'الصف ' + rowNum + ' (' + id + '): مقالي يحتاج نقطتين ومشجرة' };
    it.pts = pts;
    it.tree = data.tree;
  }

  return { item: it };
}

function maskItem_(it) {
  var o = { id: it.id, l: it.l, t: it.t, q: it.q, xo: true, m: true };
  if (it.subj) o.subj = it.subj;
  if (it.t === 'mcq') o.opts = shuffle_([it.a].concat(it.d));
  if (it.t === 'multi') o.opts = shuffle_(it.a.concat(it.d));
  if (it.t === 'ord') o.opts = shuffle_(it.a.slice());
  return o;
}

function buildContentBundle_() {
  var settings = getSettings_();
  var meta = getInstituteMeta_();
  var validLessonsMap = {};
  var subjectsList = [];
  var seenSubj = {};
  for (var i = 0; i < meta.lessons.length; i++) {
    var ls = meta.lessons[i];
    validLessonsMap[ls.n] = ls.subj || 'main';
    if (ls.subj && !seenSubj[ls.subj]) { seenSubj[ls.subj] = true; subjectsList.push(ls.subj); }
  }

  var src = {};
  var srcSh = sheet_(SH.SRC);
  if (srcSh && srcSh.getLastRow() >= 2) {
    var sVals = srcSh.getRange(2, 1, srcSh.getLastRow() - 1, 2).getValues();
    for (var si = 0; si < sVals.length; si++) {
      var code = String(sVals[si][0] || '').trim();
      if (code) src[code] = String(sVals[si][1] || code).trim();
    }
  }

  var trees = {};
  var tSh = sheet_(SH.TREE);
  if (tSh && tSh.getLastRow() >= 2) {
    var tVals = tSh.getRange(2, 1, tSh.getLastRow() - 1, Math.max(5, tSh.getLastColumn())).getValues();
    for (var ti = 0; ti < tVals.length; ti++) {
      var tid = String(tVals[ti][0] || '').trim();
      if (!tid) continue;
      var parsed = parseJsonSafe_(tVals[ti][2], null);
      if (!parsed) continue;
      if (tVals[ti][3]) parsed.subj = String(tVals[ti][3]).trim();
      var tl = Number(nd(tVals[ti][4]));
      if (tl > 0) parsed.l = tl;
      trees[tid] = parsed;
    }
  }

  var images = {};
  var imgSh = sheet_(SH.IMG);
  if (imgSh && imgSh.getLastRow() >= 2) {
    var imgCols = Math.max(5, imgSh.getLastColumn());
    var iVals = imgSh.getRange(2, 1, imgSh.getLastRow() - 1, imgCols).getValues();
    for (var ii = 0; ii < iVals.length; ii++) {
      var ik = String(iVals[ii][0] || '').trim();
      if (!ik) continue;
      var chunks = '';
      for (var c = 3; c < imgCols; c++) chunks += String(iVals[ii][c] || '');
      if (chunks) images[ik] = { w: Number(iVals[ii][1]) || 0, h: Number(iVals[ii][2]) || 0, src: chunks };
    }
  }

  var publicItems = [];
  var fullMap = {};
  var xoItems = [];
  var deltaBySubj = {};
  var errors = [];
  var seenIds = {};

  var qSh = sheet_(SH.Q);
  if (qSh && qSh.getLastRow() >= 2) {
    var qCols = Math.max(15, qSh.getLastColumn());
    var qVals = qSh.getRange(2, 1, qSh.getLastRow() - 1, qCols).getValues();
    for (var qi = 0; qi < qVals.length; qi++) {
      var res = rowToItem_(qVals[qi], validLessonsMap, seenIds, qi + 2);
      if (res.skip) {
        if (res.disabled && res.id) {
          var dSubj = res.subj || validLessonsMap[Number(nd(qVals[qi][1]))] || 'main';
          if (!deltaBySubj[dSubj]) deltaBySubj[dSubj] = { upserts: [], disabled: [] };
          deltaBySubj[dSubj].disabled.push(res.id);
        }
        continue;
      }
      if (res.err) { errors.push(res.err); continue; }
      var item = res.item;
      fullMap[item.id] = item;
      var pub = item.xo ? maskItem_(item) : item;
      publicItems.push(pub);
      if (item.xo) xoItems.push(item);

      var iSubj = item.subj || validLessonsMap[item.l] || 'main';
      if (item.by || item.xo || String(qVals[qi][12] || '').trim() !== 'البنك') {
        if (!deltaBySubj[iSubj]) deltaBySubj[iSubj] = { upserts: [], disabled: [] };
        deltaBySubj[iSubj].upserts.push(pub);
      }
    }
  }

  var contentObj = {
    v: 1,
    course: {
      name: settings.course_name,
      code: settings.course_code,
      title: settings.app_title,
      teacher: settings.teacher_name,
      signature: settings.signature,
      appUrl: settings.app_url,
      waGroup: settings.wa_group_url
    },
    subjects: subjectsList,
    lessons: meta.lessons.map(function(l) { return { n: l.n, name: l.name, subj: l.subj, unlocked: l.unlocked }; }),
    src: src,
    trees: trees,
    blueprint: parseBlueprint_(settings.mock_blueprint),
    items: publicItems,
    images: images,
    errors: errors
  };

  return { content: contentObj, fullMap: fullMap, xoItems: xoItems, deltaBySubj: deltaBySubj };
}

function clearContentCache_() {
  var c = cache_();
  var cn = Number(c.get('cn') || 0);
  var keys = ['cv', 'cn', 'delta_v'];
  for (var i = 0; i < Math.max(cn, 12); i++) keys.push('c' + i);
  delCache_(keys);
}

function content_() {
  var c = cache_();
  var cv = c.get('cv');
  var cn = Number(c.get('cn') || 0);
  if (cv && cn > 0) {
    var parts = [];
    var ok = true;
    for (var i = 0; i < cn; i++) {
      var chunk = c.get('c' + i);
      if (chunk == null) { ok = false; break; }
      parts.push(chunk);
    }
    if (ok) {
      var deltaCached = getCacheJson_('delta_v') || {};
      return { cv: cv, json: parts.join(''), delta: deltaCached };
    }
  }

  var bundle = buildContentBundle_();
  var json = JSON.stringify(bundle.content);
  var digest = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, json, Utilities.Charset.UTF_8);
  var newCv = Utilities.base64EncodeWebSafe(digest).replace(/=+$/, '').slice(0, 12);

  var chunkSize = 40000;
  var count = Math.ceil(json.length / chunkSize) || 1;
  var toPut = { cv: newCv, cn: String(count) };
  for (var j = 0; j < count; j++) {
    toPut['c' + j] = json.slice(j * chunkSize, (j + 1) * chunkSize);
  }
  try {
    c.putAll(toPut, 21600);
    putCacheJson_('delta_v', bundle.deltaBySubj, 21600);
  } catch (e) {}
  return { cv: newCv, json: json, delta: bundle.deltaBySubj };
}

function fullItemsMap_() {
  return buildContentBundle_();
}

function checkBank() {
  var bundle = buildContentBundle_();
  var msg = bundle.content.errors.length
    ? 'وُجدت ' + bundle.content.errors.length + ' أخطاء:\n' + bundle.content.errors.slice(0, 30).join('\n')
    : 'بنك الأسئلة سليم تمامًا (' + bundle.content.items.length + ' سؤالًا، 0 أخطاء).';
  try { SpreadsheetApp.getUi().alert(msg); } catch (e) {}
  return { ok: bundle.content.errors.length === 0, count: bundle.content.items.length, errors: bundle.content.errors };
}

function refreshContent() {
  invalidateSubj_();
  invalidateTch_();
  invalidateActive_();
  var res = content_();
  try { SpreadsheetApp.getUi().alert('تم تحديث المحتوى بنجاح (الإصدار: ' + res.cv + ')'); } catch (e) {}
  return { ok: true, cv: res.cv };
}

/* ==================== SCORING ALGORITHMS (Section 8, T10, T35) ==================== */

function multiScore_(it, selSet) {
  var ok = 0;
  for (var i = 0; i < it.a.length; i++) {
    if (selSet[it.a[i]]) ok++;
  }
  var bad = 0;
  for (var k in selSet) {
    if (selSet[k] && it.a.indexOf(k) === -1) bad++;
  }
  var dLen = Math.max(1, (it.d && it.d.length) ? it.d.length : 1);
  return Math.max(0, (ok / it.a.length) - (bad / dLen));
}

function lisLen_(a) {
  var t = [];
  for (var i = 0; i < a.length; i++) {
    var x = a[i];
    var lo = 0, hi = t.length;
    while (lo < hi) {
      var m = (lo + hi) >> 1;
      if (t[m] < x) lo = m + 1; else hi = m;
    }
    t[lo] = x;
  }
  return t.length;
}

function ordScore_(it, picked) {
  if (!Array.isArray(picked) || !it.a || !it.a.length) return 0;
  var seen = {};
  var idxs = [];
  for (var i = 0; i < picked.length; i++) {
    var val = picked[i];
    if (seen[val]) continue;
    seen[val] = true;
    var idx = it.a.indexOf(val);
    if (idx >= 0) idxs.push(idx);
  }
  return lisLen_(idxs) / it.a.length;
}

function diaScore_(it, v) {
  if (!v || typeof v !== 'object') return 0;
  var spots = v.spots || {};
  var right = 0;
  for (var i = 0; i < it.spots.length; i++) {
    var sp = it.spots[i];
    if (spots[sp.n] === sp.lab || spots[String(sp.n)] === sp.lab) right++;
  }
  if (v.name === it.name) right++;
  return right / (it.spots.length + 1);
}

function scoreItem_(it, a) {
  if (!it || a === null || a === undefined || a === '') return 0;
  if (it.t === 'tf') {
    var v = (a === true || a === 'صح') ? true : (a === false || a === 'خطأ') ? false : null;
    return v === null ? 0 : (v === it.a ? 1 : 0);
  }
  if (it.t === 'mcq') return a === it.a ? 1 : 0;
  if (it.t === 'multi') {
    var sel = {};
    if (Array.isArray(a)) for (var i = 0; i < a.length; i++) sel[a[i]] = true;
    return multiScore_(it, sel);
  }
  if (it.t === 'ord') return ordScore_(it, a || []);
  if (it.t === 'dia') return diaScore_(it, a);
  return 0;
}

function examEnd_(e, start) {
  var end = e.dur ? start + e.dur * 60000 : 0;
  if (e.dl) end = end ? Math.min(end, e.dl) : e.dl;
  return end;
}

/* ==================== COMPACT STATE ENCODING & MERGE (V3.9, T40, T52) ==================== */

function decodeItMap_(rawIt, ep) {
  var base = Number(ep) || 0;
  var out = {};
  if (!rawIt || typeof rawIt !== 'object') return out;
  for (var id in rawIt) {
    var v = rawIt[id];
    if (Array.isArray(v)) {
      out[id] = {
        b: Number(v[0]) || 0,
        d: (Number(v[1]) || 0) + base,
        n: Number(v[2]) || 0,
        c: Number(v[3]) || 0,
        l: (Number(v[4]) || 0) + base,
        w: v.length > 5 && v[5] != null ? Number(v[5]) : 0
      };
    } else if (v && typeof v === 'object') {
      out[id] = {
        b: Number(v.b) || 0,
        d: Number(v.d) || 0,
        n: Number(v.n) || 0,
        c: Number(v.c) || 0,
        l: Number(v.l) || 0,
        w: v.w != null ? Number(v.w) : 0
      };
    }
  }
  return out;
}

function computeEpoch_(itMap) {
  var maxL = 0;
  for (var id in itMap) {
    var l = Number(itMap[id] && itMap[id].l) || 0;
    if (l > maxL) maxL = l;
  }
  return maxL >= 1000 ? maxL : 0;
}

function encodeItCompact_(itMap, ep) {
  var base = Number(ep) || 0;
  var out = {};
  for (var id in itMap) {
    var s = itMap[id];
    if (!s) continue;
    out[id] = [
      Number(s.b) || 0,
      (Number(s.d) || 0) - base,
      Number(s.n) || 0,
      round2_(s.c),
      (Number(s.l) || 0) - base,
      round2_(s.w)
    ];
  }
  return out;
}

function mergeStates_(existingObj, incomingObj) {
  var a = existingObj && typeof existingObj === 'object' ? existingObj : {};
  var b = incomingObj && typeof incomingObj === 'object' ? incomingObj : {};
  var aIt = decodeItMap_(a.it, a.ep);
  var bIt = decodeItMap_(b.it, b.ep);
  var mergedIt = {};
  var id;
  for (id in aIt) mergedIt[id] = aIt[id];
  for (id in bIt) {
    var inc = bIt[id];
    var cur = mergedIt[id];
    if (!cur || inc.n > cur.n || (inc.n === cur.n && inc.l >= cur.l)) {
      mergedIt[id] = inc;
    }
  }

  var mergedDays = {};
  var dk;
  if (a.days) for (dk in a.days) mergedDays[dk] = Number(a.days[dk]) || 0;
  if (b.days) for (dk in b.days) mergedDays[dk] = Math.max(mergedDays[dk] || 0, Number(b.days[dk]) || 0);

  var mockMap = {};
  var mList = (Array.isArray(a.mocks) ? a.mocks : []).concat(Array.isArray(b.mocks) ? b.mocks : []);
  for (var i = 0; i < mList.length; i++) {
    if (mList[i] && mList[i].id) mockMap[mList[i].id] = mList[i];
  }
  var mergedMocks = [];
  for (var mk in mockMap) mergedMocks.push(mockMap[mk]);
  mergedMocks.sort(function(x, y) { return (Number(x.ts) || 0) - (Number(y.ts) || 0); });

  var ep = computeEpoch_(mergedIt);
  var res = {
    v: 2,
    u: b.u || a.u || '',
    it: encodeItCompact_(mergedIt, ep),
    days: mergedDays,
    mocks: mergedMocks
  };
  if (ep) res.ep = ep;
  return res;
}

/* ==================== ACCOUNT HELPERS ==================== */

function nextSeat_(rows, firstSeat) {
  var maxS = 0;
  for (var i = 0; i < rows.length; i++) {
    var n = Number(nd(rows[i][0]));
    if (n > maxS) maxS = n;
  }
  return maxS > 0 ? Math.max(firstSeat, maxS + 1) : firstSeat;
}

function newPin_(used, len) {
  var lo = Math.pow(10, len - 1);
  for (var k = 0; k < 500; k++) {
    var p = String(lo + Math.floor(Math.random() * 9 * lo));
    if (!used[p] && !/^(\d)\1+$/.test(p) && '0123456789'.indexOf(p) === -1 && '9876543210'.indexOf(p) === -1) {
      return p;
    }
  }
  throw new Error('تعذّر توليد رقم سري فريد');
}

/* ==================== CACHED READERS: EXAMS, MSGS, ATT, GRADES, MEDIA ==================== */

function readExams_() {
  var hit = getCacheJson_('exams_v');
  if (hit) return hit;
  var out = [];
  var sh = sheet_(SH.EX);
  if (sh && sh.getLastRow() >= 2) {
    var cols = Math.max(12, sh.getLastColumn());
    var vals = sh.getRange(2, 1, sh.getLastRow() - 1, cols).getValues();
    for (var i = 0; i < vals.length; i++) {
      var id = String(vals[i][0] || '').trim();
      if (!id) continue;
      var activeStr = String(vals[i][7] || '').trim();
      var deleted = activeStr === 'محذوف';
      out.push({
        id: id,
        title: String(vals[i][1] || '').trim(),
        ids: String(vals[i][2] || '').split(',').map(function(x) { return x.trim(); }).filter(Boolean),
        dur: Number(nd(vals[i][3])) || 0,
        dlTxt: String(vals[i][4] || '').trim(),
        dl: Number(nd(vals[i][5])) || 0,
        show: String(vals[i][6] || '').trim() === 'بعد الموعد' ? 'after' : 'now',
        active: activeStr === 'نعم',
        deleted: deleted,
        created: vals[i][8] instanceof Date ? vals[i][8].getTime() : Number(vals[i][8] || 0),
        classId: String(vals[i][9] || '').trim(),
        subjectId: String(vals[i][10] || '').trim(),
        createdBy: String(vals[i][11] || '').trim()
      });
    }
  }
  putCacheJson_('exams_v', out, 600);
  return out;
}

function readMsgs_() {
  var hit = getCacheJson_('msgs_v');
  if (hit) return hit;
  var out = [];
  var sh = sheet_(SH.MSG);
  if (sh && sh.getLastRow() >= 2) {
    var cols = Math.max(14, sh.getLastColumn());
    var vals = sh.getRange(2, 1, sh.getLastRow() - 1, cols).getValues();
    for (var i = 0; i < vals.length; i++) {
      var id = String(vals[i][0] || '').trim();
      if (!id) continue;
      var fromVal = String(vals[i][2] || '').trim();
      var m = {
        id: id,
        ts: vals[i][1] instanceof Date ? vals[i][1].getTime() : Number(vals[i][1] || 0),
        from: fromVal,
        to: String(vals[i][3] || '').trim(),
        kind: String(vals[i][4] || 'msg').trim(),
        text: String(vals[i][5] || ''),
        replyTo: String(vals[i][6] || '').trim(),
        readByTeacher: String(vals[i][7] || '').trim() === 'نعم',
        hidden: String(vals[i][8] || '').trim() === 'نعم',
        classId: String(vals[i][9] || '').trim(),
        subjectId: String(vals[i][10] || '').trim(),
        teacherId: String(vals[i][11] || '').trim(),
        clientMsgId: String(vals[i][12] || '').trim(),
        mediaId: String(vals[i][13] || '').trim()
      };
      if (fromVal === '0') m.preview = true;
      out.push(m);
    }
  }
  putCacheJson_('msgs_v', out, 600);
  return out;
}

function toList_(to) {
  return String(to) === 'all' ? ['all'] : String(to || '').split(',').map(function(s) { return s.trim(); }).filter(Boolean);
}

function visibleTo_(m, seat, classId, activeSubjSet) {
  if (m.hidden) return false;
  var seatStr = String(seat);
  if (m.from === seatStr) return true;
  if (m.from === 'T') {
    if (m.classId && classId && m.classId !== classId) return false;
    if (m.subjectId && activeSubjSet && !activeSubjSet[m.subjectId]) return false;
    var tl = toList_(m.to);
    return tl[0] === 'all' || tl.indexOf(seatStr) !== -1;
  }
  return false;
}

function notifsFor_(seat, msgs, exams, att, now, classId, activeSubjSet) {
  var out = [];
  for (var i = 0; i < msgs.length; i++) {
    var m = msgs[i];
    if (m.from === 'T' && m.kind !== 'pin' && visibleTo_(m, seat, classId, activeSubjSet)) {
      out.push({
        id: 'n' + m.id,
        ts: m.ts,
        kind: m.kind === 'exam' ? 'exam' : (m.replyTo ? 'reply' : 'msg'),
        text: m.kind === 'exam' ? m.text : (m.replyTo ? 'ردّ الأستاذ على رسالتك' : 'رسالة من الأستاذ: ' + m.text.slice(0, 80)),
        target: m.kind === 'exam' ? 'exam:' + m.replyTo : 'msg:' + (m.replyTo || m.id)
      });
    }
  }
  for (var j = 0; j < exams.length; j++) {
    var e = exams[j];
    if (!e.active || !e.dl) continue;
    var done = att[e.id] && att[e.id].status === 'done';
    if (e.show === 'after' && done && now >= e.dl) {
      out.push({ id: 'r' + e.id, ts: e.dl, kind: 'reveal', text: 'ظهر تصحيح امتحان «' + e.title + '»', target: 'exam:' + e.id });
    }
    if (!done && now >= e.dl - 864e5 && now < e.dl) {
      out.push({ id: 'c' + e.id, ts: e.dl - 864e5, kind: 'closing', text: 'يُغلق امتحان «' + e.title + '» ' + e.dlTxt, target: 'exam:' + e.id });
    }
  }
  return out
    .filter(function(n) { return n.ts > now - 30 * 864e5; })
    .sort(function(a, b) { return b.ts - a.ts; })
    .slice(0, 50);
}

function getSeen_(seatStr) {
  if (seatStr === '0') {
    var p = props_();
    return {
      msgs: Number(p.getProperty('seen0_msgs') || 0),
      notifs: Number(p.getProperty('seen0_notifs') || 0)
    };
  }
  var hit = getCacheJson_('seen_' + seatStr);
  if (hit) return hit;
  var out = { msgs: 0, notifs: 0 };
  var sh = sheet_(SH.ST);
  if (sh && sh.getLastRow() >= 2) {
    var vals = sh.getRange(2, 1, sh.getLastRow() - 1, Math.max(11, sh.getLastColumn())).getValues();
    for (var i = 0; i < vals.length; i++) {
      if (nd(vals[i][0]) === seatStr) {
        out.msgs = Number(vals[i][9] || 0);
        out.notifs = Number(vals[i][10] || 0);
        break;
      }
    }
  }
  putCacheJson_('seen_' + seatStr, out, 21600);
  return out;
}

function readAttendanceSessions_() {
  var hit = getCacheJson_('att_idx');
  if (hit) return hit;
  var out = [];
  var sh = sheet_(SH.ATT_SES);
  if (sh && sh.getLastRow() >= 2) {
    var cols = Math.max(10, sh.getLastColumn());
    var vals = sh.getRange(2, 1, sh.getLastRow() - 1, cols).getValues();
    for (var i = 0; i < vals.length; i++) {
      var sid = String(vals[i][0] || '').trim();
      var dt = vals[i][1] instanceof Date ? todayStr_(vals[i][1].getTime()) : String(vals[i][1] || '').trim();
      if (!sid && !dt) continue;
      var seatsArr = String(vals[i][5] || '').split(',').map(function(x) { return nd(x); }).filter(Boolean);
      var excusedArr = String(vals[i][9] || '').split(',').map(function(x) { return nd(x); }).filter(Boolean);
      var recObj = parseJsonSafe_(vals[i][8], {});
      out.push({
        id: sid,
        date: dt,
        classId: String(vals[i][2] || '').trim(),
        subjectId: String(vals[i][3] || '').trim(),
        teacherId: String(vals[i][4] || '').trim(),
        seats: seatsArr,
        count: Number(vals[i][6]) || seatsArr.length,
        note: String(vals[i][7] || '').trim(),
        recitation: recObj && typeof recObj === 'object' ? recObj : {},
        excused: excusedArr
      });
    }
  }
  putCacheJson_('att_idx', out, 600);
  return out;
}

function computeStudentAttendance_(seatStr, classId, activeSubjects) {
  var sessions = readAttendanceSessions_();
  var bySubject = {};
  var recLog = {};
  var totalAll = 0;
  var attendedAll = 0;
  var excusedAll = 0;

  var subjKindMap = {};
  for (var i = 0; i < activeSubjects.length; i++) {
    subjKindMap[activeSubjects[i].id] = activeSubjects[i].kind;
    bySubject[activeSubjects[i].id] = { pct: 0, attended: 0, excused: 0, total: 0 };
  }

  for (var j = 0; j < sessions.length; j++) {
    var s = sessions[j];
    if (classId && s.classId && s.classId !== classId) continue;
    var sb = s.subjectId;
    if (sb && !bySubject[sb]) bySubject[sb] = { pct: 0, attended: 0, excused: 0, total: 0 };
    if (sb) bySubject[sb].total++;
    totalAll++;
    var isPresent = s.seats.indexOf(seatStr) !== -1;
    var isExcused = !isPresent && s.excused && s.excused.indexOf(seatStr) !== -1;
    if (isPresent) {
      if (sb) bySubject[sb].attended++;
      attendedAll++;
    } else if (isExcused) {
      if (sb) bySubject[sb].excused++;
      excusedAll++;
    }
    if (sb && subjKindMap[sb] === 'تلاوة' && s.recitation && s.recitation[seatStr]) {
      if (!recLog[sb]) recLog[sb] = [];
      var r = s.recitation[seatStr];
      recLog[sb].push({ date: s.date, p: r.p || '', g: r.g || '', note: r.note || s.note || '' });
    }
  }

  for (var k in bySubject) {
    var b = bySubject[k];
    b.pct = b.total ? Math.round((b.attended / b.total) * 100) : 0;
  }
  for (var rk in recLog) {
    recLog[rk].sort(function(a, b) { return String(b.date).localeCompare(String(a.date)); });
    recLog[rk] = recLog[rk].slice(0, 12);
  }

  return {
    studentAtt: {
      overall: totalAll ? Math.round((attendedAll / totalAll) * 100) : 0,
      attended: attendedAll,
      excused: excusedAll,
      total: totalAll,
      bySubject: bySubject
    },
    recitationLog: recLog
  };
}

function readManualGrades_() {
  var hit = getCacheJson_('grades_v');
  if (hit) return hit;
  var out = [];
  var sh = sheet_(SH.GRADES);
  if (sh && sh.getLastRow() >= 2) {
    var vals = sh.getRange(2, 1, sh.getLastRow() - 1, Math.max(10, sh.getLastColumn())).getValues();
    for (var i = 0; i < vals.length; i++) {
      var id = String(vals[i][0] || '').trim();
      if (!id) continue;
      var dt = vals[i][1] instanceof Date ? todayStr_(vals[i][1].getTime()) : String(vals[i][1] || '').trim();
      out.push({
        id: id,
        date: dt,
        classId: String(vals[i][2] || '').trim(),
        subjectId: String(vals[i][3] || '').trim(),
        teacherId: String(vals[i][4] || '').trim(),
        kind: String(vals[i][5] || 'تحريري').trim(),
        title: String(vals[i][6] || '').trim(),
        max: Number(nd(vals[i][7])) || 100,
        scores: parseJsonSafe_(vals[i][8], {}),
        note: String(vals[i][9] || '').trim()
      });
    }
  }
  putCacheJson_('grades_v', out, 600);
  return out;
}

function readMediaList_() {
  var hit = getCacheJson_('media_v');
  if (hit) return hit;
  var out = [];
  var sh = sheet_(SH.MEDIA);
  if (sh && sh.getLastRow() >= 2) {
    var vals = sh.getRange(2, 1, sh.getLastRow() - 1, Math.max(11, sh.getLastColumn())).getValues();
    for (var i = 0; i < vals.length; i++) {
      var id = String(vals[i][0] || '').trim();
      if (!id) continue;
      if (String(vals[i][10] || '').trim() === 'نعم') continue;
      out.push({
        id: id,
        ts: vals[i][1] instanceof Date ? vals[i][1].getTime() : Number(vals[i][1] || 0),
        kind: String(vals[i][2] || '').trim(),
        classId: String(vals[i][3] || '').trim(),
        subjectId: String(vals[i][4] || '').trim(),
        seat: vals[i][5] !== '' && vals[i][5] != null ? Number(nd(vals[i][5])) : undefined,
        refId: String(vals[i][6] || '').trim() || undefined,
        teacherId: String(vals[i][7] || '').trim(),
        driveId: String(vals[i][8] || '').trim(),
        caption: String(vals[i][9] || '').trim() || undefined
      });
    }
  }
  putCacheJson_('media_v', out, 600);
  return out;
}

function publicMediaMeta_(m) {
  var o = {
    id: m.id, ts: m.ts, kind: m.kind, classId: m.classId,
    subjectId: m.subjectId, teacherId: m.teacherId
  };
  if (m.seat !== undefined) o.seat = m.seat;
  if (m.refId) o.refId = m.refId;
  if (m.caption) o.caption = m.caption;
  return o;
}

function readSeatAttempts_(seatStr, examsMap, now, includeKeys) {
  var out = {};
  var sh = sheet_(SH.RES);
  if (!sh || sh.getLastRow() < 2) return out;
  var vals = sh.getRange(2, 1, sh.getLastRow() - 1, Math.max(14, sh.getLastColumn())).getValues();
  var fullMap = null;
  for (var i = 0; i < vals.length; i++) {
    if (nd(vals[i][2]) !== seatStr) continue;
    var eid = String(vals[i][0] || '').trim();
    var ex = examsMap[eid];
    if (!ex) continue;
    var stTxt = String(vals[i][10] || '').trim();
    var done = stTxt === 'سلّم' || stTxt === 'سلّم (متأخر)';
    var startedAt = vals[i][4] instanceof Date ? vals[i][4].getTime() : Number(vals[i][4] || 0);
    var reveal = done && (ex.show === 'now' || (ex.dl && now >= ex.dl));
    var att = {
      status: done ? 'done' : 'started',
      startedAt: startedAt,
      score: Number(vals[i][6] || 0),
      max: Number(vals[i][7] || ex.ids.length || 1),
      pct: Number(vals[i][8] || 0),
      mins: Number(vals[i][9] || 0),
      late: stTxt === 'سلّم (متأخر)',
      reveal: !!reveal
    };
    if (reveal) {
      att.details = parseJsonSafe_(vals[i][11], []);
      att.answers = parseJsonSafe_(vals[i][12], {});
      if (includeKeys) {
        if (!fullMap) fullMap = fullItemsMap_().fullMap;
        var keyObj = {};
        var hasK = false;
        for (var k = 0; k < ex.ids.length; k++) {
          var it = fullMap[ex.ids[k]];
          if (it && it.xo) {
            var ko = { a: it.a };
            if (it.c) ko.c = it.c;
            if (it.e) ko.e = it.e;
            keyObj[it.id] = ko;
            hasK = true;
          }
        }
        if (hasK) att.key = keyObj;
      }
    }
    out[eid] = att;
  }
  return out;
}

/* ==================== AUTH ENDPOINTS (Section 7 & 16.3) ==================== */

function login(seat, pin) {
  var sStr = nd(seat);
  var pStr = nd(pin);
  if (!/^\d{1,8}$/.test(sStr) || !/^\d{4,8}$/.test(pStr)) {
    return { ok: false, msg: 'اكتب رقم الجلوس والرقم السري بالأرقام' };
  }

  var c = cache_();
  var failKey = 'fail_' + sStr;
  var fails = Number(c.get(failKey) || 0);
  if (fails >= 5) {
    return { ok: false, msg: 'محاولات خاطئة كثيرة، حاول بعد ربع ساعة' };
  }

  var sh = sheet_(SH.ST);
  if (!sh || sh.getLastRow() < 2) {
    c.put(failKey, String(fails + 1), 900);
    return { ok: false, msg: 'رقم الجلوس أو الرقم السري غير صحيح' };
  }

  var cols = Math.max(12, sh.getLastColumn());
  var vals = sh.getRange(2, 1, sh.getLastRow() - 1, cols).getValues();
  var foundIdx = -1;
  for (var i = 0; i < vals.length; i++) {
    if (nd(vals[i][0]) === sStr) { foundIdx = i; break; }
  }
  if (foundIdx === -1) {
    c.put(failKey, String(fails + 1), 900);
    return { ok: false, msg: 'رقم الجلوس أو الرقم السري غير صحيح' };
  }

  var row = vals[foundIdx];
  if (String(row[3] || 'نعم').trim() === 'لا') {
    return { ok: false, msg: 'هذا الحساب موقوف، راجع إدارة المعهد' };
  }
  if (!constTimeEq_(nd(row[2]), pStr)) {
    c.put(failKey, String(fails + 1), 900);
    return { ok: false, msg: 'رقم الجلوس أو الرقم السري غير صحيح' };
  }

  c.remove(failKey);
  var now = new Date();
  var logins = (Number(row[5]) || 0) + 1;
  sh.getRange(foundIdx + 2, 5, 1, 2).setValues([[now, logins]]);

  var settings = getSettings_();
  var tokenDays = numSetting_(settings, 'token_days', 30);
  var expMs = Date.now() + tokenDays * 864e5;
  var meta = getInstituteMeta_();
  var classId = String(row[11] || '').trim() || (meta.classes[0] ? meta.classes[0].id : 'default');
  var subIds = meta.subjects.filter(function(s) { return s.active && s.classId === classId; }).map(function(s) { return s.id; });

  return {
    ok: true,
    token: signStudentToken_(sStr, expMs),
    seat: Number(sStr),
    name: String(row[1] || '').trim(),
    role: 's',
    classId: classId,
    subjects: subIds
  };
}

function teacherLogin(codeOrPhone, pin) {
  var argCode, argPin;
  if (arguments.length === 1) {
    // Backward compatibility: teacherLogin(pin) -> owner bootstrap
    argCode = 'OWNER';
    argPin = nd(codeOrPhone);
  } else {
    argCode = String(codeOrPhone == null ? '' : codeOrPhone).trim();
    argPin = nd(pin);
  }

  if (!/^\d{6,8}$/.test(argPin)) {
    return { ok: false, msg: 'الرقم السري يجب أن يكون من 6 إلى 8 أرقام' };
  }

  var c = cache_();
  var staffIdx = getStaffIndex_();
  var ownerPin = nd(props_().getProperty('TEACHER_PIN'));

  // Resolve target staff record
  var target = null;
  var lookupUpper = argCode.toUpperCase();
  if (!argCode || lookupUpper === 'OWNER' || lookupUpper === 'ADMIN') {
    target = { id: 'OWNER', name: 'الإدارة', role: 'owner', pin: ownerPin, active: true };
  } else {
    // Match by teacher_id (case-insensitive) or normalized phone
    var normP = normPhone_(argCode);
    for (var tid in staffIdx.teachers) {
      if (tid.toUpperCase() === lookupUpper) { target = staffIdx.teachers[tid]; break; }
    }
    if (!target && normP && staffIdx.byPhone[normP]) {
      target = staffIdx.teachers[staffIdx.byPhone[normP]];
    }
  }

  var throttleId = target ? target.id : (normPhone_(argCode) || lookupUpper || 'UNKNOWN');
  var failKey = 'fail_T_' + throttleId;
  var fails = Number(c.get(failKey) || 0);
  if (fails >= 5) {
    return { ok: false, msg: 'محاولات خاطئة كثيرة، حاول بعد ربع ساعة' };
  }

  if (!target || !target.active) {
    c.put(failKey, String(fails + 1), 900);
    return { ok: false, msg: target && !target.active ? 'حساب المعلم موقوف' : 'بيانات الدخول غير صحيحة' };
  }

  if (!target.pin || !constTimeEq_(target.pin, argPin)) {
    c.put(failKey, String(fails + 1), 900);
    return { ok: false, msg: 'بيانات الدخول غير صحيحة' };
  }

  c.remove(failKey);
  var expMs = Date.now() + 7 * 864e5;
  return {
    ok: true,
    token: signStaffToken_(target.id, target.role, expMs),
    teacherId: target.id,
    name: target.name,
    role: target.role
  };
}

/* ==================== STUDENT ENDPOINTS (Sections 7, 9, 11, 16) ==================== */

function resolveStudentOrPreview_(token, previewScope) {
  var auth = verify_(token);
  if (!auth) return null;
  if (auth.kind === 'student') return auth;
  // Staff preview mode as seat 0 ('الأستاذ')
  var meta = getInstituteMeta_();
  var scopes = getStaffScopes_(auth);
  var cid = (previewScope && previewScope.classId) || (scopes[0] ? scopes[0].classId : (meta.classes[0] ? meta.classes[0].id : 'default'));
  var sid = (previewScope && previewScope.subjectId) || (scopes[0] ? scopes[0].subjectId : '');
  if (!canAccess_(auth, cid, sid || null, 'read')) return { denied: true };
  return {
    kind: 'preview',
    seat: 0,
    seatStr: '0',
    name: 'الأستاذ',
    classId: cid,
    previewSubjectId: sid,
    preview: true,
    staffAuth: auth
  };
}

function boot(token, cv, previewScope) {
  var caller = resolveStudentOrPreview_(token, previewScope);
  if (!caller) return { ok: false, auth: true, msg: 'انتهت الجلسة، سجّل الدخول مجددًا' };
  if (caller.denied) return { ok: false, msg: 'صلاحية غير كافية' };

  var now = Date.now();
  var settings = getSettings_();
  var meta = getInstituteMeta_();
  var activeSubjects = meta.subjects.filter(function(s) {
    return s.active && s.classId === caller.classId;
  });
  var activeSubjSet = {};
  var unlockedLessons = {};
  for (var i = 0; i < activeSubjects.length; i++) {
    var sb = activeSubjects[i];
    activeSubjSet[sb.id] = true;
    unlockedLessons[sb.id] = meta.unlockedBySubj[sb.id] || [];
  }

  var cont = content_();
  var manifestUrl = settings.manifest_url ? String(settings.manifest_url).trim() : null;
  var contentOut = null;
  if (!manifestUrl) {
    contentOut = (cv && cv === cont.cv) ? null : cont.json;
  }

  // Filter delta strictly to active subjects
  var scopedDelta = {};
  for (var sid in activeSubjSet) {
    if (cont.delta && cont.delta[sid]) scopedDelta[sid] = cont.delta[sid];
  }

  // Student progress state
  var stateJson = null;
  var stSh = sheet_(SH.STATE);
  if (stSh && stSh.getLastRow() >= 2) {
    var sCols = stSh.getLastColumn();
    var sVals = stSh.getRange(2, 1, stSh.getLastRow() - 1, sCols).getValues();
    for (var r = 0; r < sVals.length; r++) {
      if (nd(sVals[r][0]) === caller.seatStr) {
        var rawS = String(sVals[r][sCols - 1] || '').trim();
        if (rawS) stateJson = rawS;
        break;
      }
    }
  }

  // Exams scoped to caller's class & active subjects (or attempted by this seat)
  var allExams = readExams_();
  var examsMap = {};
  for (var ei = 0; ei < allExams.length; ei++) examsMap[allExams[ei].id] = allExams[ei];
  var att = readSeatAttempts_(caller.seatStr, examsMap, now, true);
  var exams = allExams.filter(function(e) {
    if (att[e.id]) return true;
    if (e.deleted || !e.active) return false;
    return canAccessStudentExam_(caller, e, activeSubjSet);
  });

  // Attendance & recitation log
  var attRes = computeStudentAttendance_(caller.seatStr, caller.classId, activeSubjects);

  // Manual grades strictly for this seat (V3.7 / T50)
  var allGrades = readManualGrades_();
  var myGrades = [];
  for (var gi = 0; gi < allGrades.length; gi++) {
    var g = allGrades[gi];
    if (g.classId && g.classId !== caller.classId) continue;
    if (g.subjectId && !activeSubjSet[g.subjectId]) continue;
    var scEntry = g.scores && g.scores[caller.seatStr];
    if (scEntry && scEntry.s != null && scEntry.s !== '') {
      var numS = Number(scEntry.s);
      myGrades.push({
        id: g.id, date: g.date, subjectId: g.subjectId, kind: g.kind, title: g.title,
        score: numS, max: g.max, pct: round2_((numS / (g.max || 1)) * 100),
        note: scEntry.n || g.note || ''
      });
    }
  }
  myGrades.sort(function(a, b) { return String(b.date).localeCompare(String(a.date)); });

  // Student's own uploaded exam/file photos (V3.8 / T51)
  var allMedia = readMediaList_();
  var myFiles = [];
  for (var mi = 0; mi < allMedia.length; mi++) {
    var m = allMedia[mi];
    if (m.kind === 'student_file' && String(m.seat) === caller.seatStr && (!m.classId || m.classId === caller.classId)) {
      myFiles.push(publicMediaMeta_(m));
    }
  }

  // Notifications & unread counts
  var msgs = readMsgs_();
  var seen = getSeen_(caller.seatStr);
  var notifs = notifsFor_(caller.seatStr, msgs, exams, att, now, caller.classId, activeSubjSet);
  var unreadMsgs = 0;
  for (var k = 0; k < msgs.length; k++) {
    if (msgs[k].from === 'T' && visibleTo_(msgs[k], caller.seatStr, caller.classId, activeSubjSet) && msgs[k].ts > seen.msgs) {
      unreadMsgs++;
    }
  }
  var unreadNotifs = 0;
  for (var ni = 0; ni < notifs.length; ni++) {
    if (notifs[ni].ts > seen.notifs) unreadNotifs++;
  }

  var guideUrl = caller.preview
    ? (settings.guide_teacher_url || settings.guide_student_url || '')
    : (settings.guide_student_url || '');

  var res = {
    ok: true,
    seat: caller.seat,
    name: caller.name,
    classId: caller.classId,
    className: (meta.classMap[caller.classId] && meta.classMap[caller.classId].name) || caller.classId,
    cv: cont.cv,
    course: {
      name: settings.course_name,
      code: settings.course_code,
      title: settings.app_title,
      teacher: settings.teacher_name,
      signature: settings.signature,
      appUrl: settings.app_url,
      waGroup: settings.wa_group_url,
      adminWaPhone: settings.admin_wa_phone || '',
      showLeaderboard: settings.show_leaderboard === 'نعم',
      pollSeconds: numSetting_(settings, 'poll_seconds', 60),
      homeFigure: settings.home_figure || 'peaks',
      masteryGoal: Number(nd(settings.mastery_goal)) || 0.8
    },
    subjects: activeSubjects.map(function(s) {
      return {
        id: s.id, name: s.name, shortName: s.shortName || s.name,
        kind: s.kind, term: s.term, dailySize: s.dailySize,
        masteryGoal: s.masteryGoal, blueprint: s.blueprint, bookUrl: s.bookUrl || ''
      };
    }),
    lessonMedia: (function() {
      var lm = {};
      for (var lx = 0; lx < meta.lessons.length; lx++) {
        var lo = meta.lessons[lx];
        if (lo.audioUrl || lo.pdfUrl) lm[lo.n] = { audioUrl: lo.audioUrl || '', pdfUrl: lo.pdfUrl || '' };
      }
      return lm;
    })(),
    leaderboard: settings.show_leaderboard === 'نعم' ? computeClassLeaderboard_(caller.classId) : [],
    unlockedLessons: unlockedLessons,
    manifestUrl: manifestUrl,
    delta: scopedDelta,
    content: contentOut,
    state: stateJson,
    exams: exams,
    att: att,
    studentAtt: attRes.studentAtt,
    recitationLog: attRes.recitationLog,
    manualGrades: myGrades,
    studentFiles: myFiles,
    guideUrl: guideUrl,
    notifs: notifs,
    unread: { msgs: unreadMsgs, notifs: unreadNotifs },
    now: now
  };
  if (caller.preview) res.preview = true;
  return res;
}

function poll(token, since) {
  var caller = resolveStudentOrPreview_(token);
  if (!caller) return { ok: false, auth: true, msg: 'انتهت الجلسة' };
  if (caller.denied) return { ok: false, msg: 'صلاحية غير كافية' };

  var now = Date.now();
  var sinceMs = Number(since) || 0;
  var meta = getInstituteMeta_();
  var activeSubjSet = {};
  for (var i = 0; i < meta.subjects.length; i++) {
    if (meta.subjects[i].active && meta.subjects[i].classId === caller.classId) {
      activeSubjSet[meta.subjects[i].id] = true;
    }
  }

  var allExams = readExams_();
  var examsMap = {};
  for (var j = 0; j < allExams.length; j++) examsMap[allExams[j].id] = allExams[j];
  var att = readSeatAttempts_(caller.seatStr, examsMap, now, false);
  var scopedExams = allExams.filter(function(e) {
    if (att[e.id]) return true;
    return !e.deleted && e.active && canAccessStudentExam_(caller, e, activeSubjSet);
  });

  var msgs = readMsgs_();
  var seen = getSeen_(caller.seatStr);
  var allNotifs = notifsFor_(caller.seatStr, msgs, scopedExams, att, now, caller.classId, activeSubjSet);
  var newNotifs = allNotifs.filter(function(n) { return n.ts > sinceMs; });

  var unreadMsgs = 0;
  for (var k = 0; k < msgs.length; k++) {
    if (msgs[k].from === 'T' && visibleTo_(msgs[k], caller.seatStr, caller.classId, activeSubjSet) && msgs[k].ts > seen.msgs) {
      unreadMsgs++;
    }
  }
  var unreadNotifs = 0;
  for (var ni = 0; ni < allNotifs.length; ni++) {
    if (allNotifs[ni].ts > seen.notifs) unreadNotifs++;
  }

  var exStamp = Number(props_().getProperty('EX_STAMP') || 0);
  return {
    ok: true,
    now: now,
    notifs: newNotifs,
    exams: exStamp > sinceMs ? scopedExams : null,
    unread: { msgs: unreadMsgs, notifs: unreadNotifs }
  };
}

function saveProgress(token, p) {
  var caller = resolveStudentOrPreview_(token);
  if (!caller) return { ok: false, auth: true, msg: 'انتهت الجلسة' };
  if (caller.denied) return { ok: false, msg: 'صلاحية غير كافية' };
  if (!p || typeof p !== 'object') return { ok: false, msg: 'بيانات غير صالحة' };

  var events = Array.isArray(p.events) ? p.events : [];
  if (events.length > 500) return { ok: false, msg: 'عدد الأحداث يتجاوز الحد المسموح (500)' };
  var mocks = Array.isArray(p.mocks) ? p.mocks : [];

  return withLock_(function() {
    var now = new Date();
    // 1. Append LOG events
    if (events.length) {
      var logSh = ensureSheet_(SH.LOG, HEAD.LOG, false);
      var logRows = [];
      for (var i = 0; i < events.length; i++) {
        var ev = events[i];
        logRows.push([
          ev.ts ? new Date(ev.ts) : now,
          caller.seat,
          safeCell_(caller.name),
          String(ev.id || ''),
          Number(ev.l || 0),
          String(ev.t || ''),
          round2_(ev.r),
          String(ev.m || '')
        ]);
      }
      logSh.getRange(logSh.getLastRow() + 1, 1, logRows.length, 8).setValues(logRows);
    }

    // 2. Append deduplicated MOCK results
    if (mocks.length) {
      var mSh = ensureSheet_(SH.MOCK, HEAD.MOCK, false);
      var existingIds = {};
      if (mSh.getLastRow() >= 2) {
        var mv = mSh.getRange(2, 4, mSh.getLastRow() - 1, 1).getValues();
        for (var mi = 0; mi < mv.length; mi++) existingIds[String(mv[mi][0])] = true;
      }
      var mHead = mSh.getRange(1, 1, 1, mSh.getLastColumn()).getValues()[0];
      var secKeys = [];
      for (var hc = 5; hc < mHead.length - 1; hc++) secKeys.push(String(mHead[hc]));
      var mRows = [];
      for (var j = 0; j < mocks.length; j++) {
        var mk = mocks[j];
        if (!mk || !mk.id || existingIds[mk.id]) continue;
        existingIds[mk.id] = true;
        var row = [mk.ts ? new Date(mk.ts) : now, caller.seat, safeCell_(caller.name), String(mk.id), Number(mk.total || mk.score || 0)];
        for (var sk = 0; sk < secKeys.length; sk++) row.push(Number((mk.sec && mk.sec[secKeys[sk]]) || 0));
        row.push(Number(mk.mins || 0));
        mRows.push(row);
      }
      if (mRows.length) {
        mSh.getRange(mSh.getLastRow() + 1, 1, mRows.length, mRows[0].length).setValues(mRows);
      }
    }

    // 3. Merge STATE inside LockService using max(n) & compact [b,d,n,c,l,w] format (T40, T52)
    var meta = getInstituteMeta_();
    var lesCount = meta.lessons.length;
    var expectedCols = 6 + lesCount + 3;
    var stSh = ensureSheet_(SH.STATE, HEAD.STATE, false);
    if (stSh.getLastColumn() < expectedCols) {
      var stHead = ['رقم الجلوس', 'الاسم', 'آخر مزامنة', 'أسئلة شوهدت', 'أسئلة متقنة', 'نسبة الإتقان'];
      for (var ln = 1; ln <= lesCount; ln++) stHead.push('الدرس ' + ln);
      stHead.push('أيام المذاكرة', 'أيام متتالية', 'بيانات التقدم');
      stSh.getRange(1, 1, 1, stHead.length).setValues([stHead]);
      styleHeader_(stSh, stHead.length);
    }

    var stateCols = stSh.getLastColumn();
    var foundRow = -1;
    var existingStateObj = null;
    if (stSh.getLastRow() >= 2) {
      var sVals = stSh.getRange(2, 1, stSh.getLastRow() - 1, stateCols).getValues();
      for (var r = 0; r < sVals.length; r++) {
        if (nd(sVals[r][0]) === caller.seatStr) {
          foundRow = r + 2;
          existingStateObj = parseJsonSafe_(sVals[r][stateCols - 1], null);
          break;
        }
      }
    }

    var incomingObj = typeof p.state === 'string' ? parseJsonSafe_(p.state, {}) : (p.state || {});
    var merged = mergeStates_(existingStateObj, incomingObj);
    var mergedStr = JSON.stringify(merged);
    if (mergedStr.length > 49500) {
      // Trim oldest mock history if ever near cell limit
      merged.mocks = (merged.mocks || []).slice(-10);
      mergedStr = JSON.stringify(merged);
    }

    var sum = p.sum || {};
    var sumLessons = Array.isArray(sum.lessons) ? sum.lessons : [];
    var stRow = [
      caller.seat,
      safeCell_(caller.name),
      now,
      Number(sum.seen || 0),
      Number(sum.mastered || 0),
      round2_(sum.overall || 0)
    ];
    for (var li = 0; li < stateCols - 9; li++) {
      stRow.push(round2_(sumLessons[li] || 0));
    }
    stRow.push(Number(sum.days || Object.keys(merged.days || {}).length || 0));
    stRow.push(Number(sum.streak || 0));
    stRow.push(mergedStr);

    if (foundRow > 0) stSh.getRange(foundRow, 1, 1, stRow.length).setValues([stRow]);
    else stSh.getRange(stSh.getLastRow() + 1, 1, 1, stRow.length).setValues([stRow]);

    return { ok: true, state: mergedStr };
  });
}

function startExam(token, examId) {
  var caller = resolveStudentOrPreview_(token);
  if (!caller) return { ok: false, auth: true, msg: 'انتهت الجلسة، سجّل الدخول مجددًا' };
  if (caller.denied) return { ok: false, msg: 'صلاحية غير كافية' };

  var now = Date.now();
  var meta = getInstituteMeta_();
  var activeSubjSet = {};
  for (var si = 0; si < meta.subjects.length; si++) {
    if (meta.subjects[si].active && meta.subjects[si].classId === caller.classId) {
      activeSubjSet[meta.subjects[si].id] = true;
    }
  }

  var allExams = readExams_();
  var ex = null;
  for (var i = 0; i < allExams.length; i++) if (allExams[i].id === examId) { ex = allExams[i]; break; }
  if (!ex || ex.deleted) return { ok: false, msg: 'الامتحان غير موجود' };
  if (!canAccessStudentExam_(caller, ex, activeSubjSet)) {
    return { ok: false, msg: 'هذا الامتحان غير متاح لفرقتك أو مادتك' };
  }

  return withLock_(function() {
    var sh = ensureSheet_(SH.RES, HEAD.RES, false);
    var vals = sh.getLastRow() >= 2 ? sh.getRange(2, 1, sh.getLastRow() - 1, Math.max(14, sh.getLastColumn())).getValues() : [];
    for (var r = 0; r < vals.length; r++) {
      if (String(vals[r][0]) === examId && nd(vals[r][2]) === caller.seatStr) {
        var stTxt = String(vals[r][10] || '').trim();
        if (stTxt === 'سلّم' || stTxt === 'سلّم (متأخر)') {
          var map = {}; map[ex.id] = ex;
          var att = readSeatAttempts_(caller.seatStr, map, now, true)[ex.id];
          return { ok: true, done: true, att: att, now: now };
        }
        var startedAt = vals[r][4] instanceof Date ? vals[r][4].getTime() : Number(vals[r][4] || now);
        return { ok: true, startedAt: startedAt, end: examEnd_(ex, startedAt), now: now };
      }
    }

    if (!ex.active) return { ok: false, msg: 'الامتحان غير متاح حاليًا' };
    if (ex.dl && now > ex.dl) return { ok: false, msg: 'انتهى موعد الامتحان' };

    var newRow = [
      ex.id, safeCell_(ex.title), caller.seat, safeCell_(caller.name),
      new Date(now), '', 0, ex.ids.length, 0, 0,
      'بدأ ولم يسلّم', '', '', caller.preview ? 'نعم' : ''
    ];
    sh.getRange(sh.getLastRow() + 1, 1, 1, 14).setValues([newRow]);
    return { ok: true, startedAt: now, end: examEnd_(ex, now), now: now };
  });
}

function submitExam(token, examId, answers) {
  var caller = resolveStudentOrPreview_(token);
  if (!caller) return { ok: false, auth: true, msg: 'انتهت الجلسة، سجّل الدخول مجددًا' };
  if (caller.denied) return { ok: false, msg: 'صلاحية غير كافية' };

  var now = Date.now();
  var meta = getInstituteMeta_();
  var activeSubjSet = {};
  for (var si = 0; si < meta.subjects.length; si++) {
    if (meta.subjects[si].active && meta.subjects[si].classId === caller.classId) {
      activeSubjSet[meta.subjects[si].id] = true;
    }
  }

  var allExams = readExams_();
  var ex = null;
  for (var i = 0; i < allExams.length; i++) if (allExams[i].id === examId) { ex = allExams[i]; break; }
  if (!ex || ex.deleted) return { ok: false, msg: 'الامتحان غير موجود' };
  if (!canAccessStudentExam_(caller, ex, activeSubjSet)) {
    return { ok: false, msg: 'هذا الامتحان غير متاح لفرقتك أو مادتك' };
  }

  var ansObj = answers && typeof answers === 'object' ? answers : {};
  var graceMs = numSetting_(getSettings_(), 'exam_grace_sec', 90) * 1000;

  return withLock_(function() {
    var sh = ensureSheet_(SH.RES, HEAD.RES, false);
    var vals = sh.getLastRow() >= 2 ? sh.getRange(2, 1, sh.getLastRow() - 1, Math.max(14, sh.getLastColumn())).getValues() : [];
    var rowIdx = -1;
    var startedAt = now;
    for (var r = 0; r < vals.length; r++) {
      if (String(vals[r][0]) === examId && nd(vals[r][2]) === caller.seatStr) {
        var stTxt = String(vals[r][10] || '').trim();
        if (stTxt === 'سلّم' || stTxt === 'سلّم (متأخر)') {
          var map = {}; map[ex.id] = ex;
          var existingAtt = readSeatAttempts_(caller.seatStr, map, now, true)[ex.id];
          return { ok: true, att: existingAtt, now: now };
        }
        rowIdx = r + 2;
        startedAt = vals[r][4] instanceof Date ? vals[r][4].getTime() : Number(vals[r][4] || now);
        break;
      }
    }

    var end = examEnd_(ex, startedAt);
    if (end && now > end + 15 * 60000) {
      return { ok: false, msg: 'انتهى وقت التسليم' };
    }

    var fullMap = fullItemsMap_().fullMap;
    var details = [];
    var sumScore = 0;
    var keyObj = {};
    var hasKey = false;
    for (var k = 0; k < ex.ids.length; k++) {
      var id = ex.ids[k];
      var it = fullMap[id];
      var sc = round2_(scoreItem_(it, ansObj[id]));
      details.push(sc);
      sumScore += sc;
      if (it && it.xo) {
        var ko = { a: it.a };
        if (it.c) ko.c = it.c;
        if (it.e) ko.e = it.e;
        keyObj[id] = ko;
        hasKey = true;
      }
    }

    var score = round2_(sumScore);
    var max = ex.ids.length || 1;
    var pct = round2_((score / max) * 100);
    var mins = round2_(Math.max(0, (now - startedAt) / 60000));
    var late = !!(end && now > end + graceMs);
    var statusTxt = late ? 'سلّم (متأخر)' : 'سلّم';
    var ansStr = JSON.stringify(ansObj);
    if (ansStr.length > 45000) ansStr = '';

    var rowData = [
      ex.id, safeCell_(ex.title), caller.seat, safeCell_(caller.name),
      new Date(startedAt), new Date(now), score, max, pct, mins,
      statusTxt, JSON.stringify(details), ansStr, caller.preview ? 'نعم' : ''
    ];
    if (rowIdx > 0) sh.getRange(rowIdx, 1, 1, 14).setValues([rowData]);
    else sh.getRange(sh.getLastRow() + 1, 1, 1, 14).setValues([rowData]);

    var reveal = ex.show === 'now' || (ex.dl && now >= ex.dl);
    var att = {
      status: 'done', startedAt: startedAt, score: score, max: max, pct: pct,
      mins: mins, late: late, reveal: !!reveal
    };
    if (reveal) {
      att.details = details;
      att.answers = ansObj;
      if (hasKey) att.key = keyObj;
    }
    return { ok: true, att: att, now: now };
  });
}

/* ==================== MESSAGES ENDPOINTS (Section 11, T17, T31, T38) ==================== */

function getMessages(token, mode, scope) {
  var auth = verify_(token);
  if (!auth) return { ok: false, auth: true, msg: 'انتهت الجلسة' };
  var all = readMsgs_();

  if (mode === 'all') {
    if (auth.kind !== 'staff') return { ok: false, auth: true, msg: 'صلاحية الأستاذ مطلوبة' };
    var cid = scope && scope.classId ? String(scope.classId).trim() : '';
    var sid = scope && scope.subjectId ? String(scope.subjectId).trim() : '';
    if (cid && !canAccess_(auth, cid, sid || null, 'read')) {
      return { ok: false, msg: 'صلاحية غير كافية' };
    }
    var out = all.filter(function(m) {
      if (m.hidden) return false;
      if (cid && m.classId && m.classId !== cid) return false;
      if (sid && m.subjectId && m.subjectId !== sid) return false;
      if (auth.role === 'owner' || auth.role === 'general_supervisor') return true;
      // Strict routing for teachers / class_supervisors (T31)
      if (m.classId || m.subjectId) {
        return canAccess_(auth, m.classId, m.subjectId, 'read');
      }
      return !m.teacherId || m.teacherId === auth.teacherId;
    });
    return { ok: true, messages: out };
  }

  // Student or preview mode
  var caller = resolveStudentOrPreview_(token, scope);
  if (!caller || caller.denied) return { ok: false, auth: true, msg: 'انتهت الجلسة' };
  var meta = getInstituteMeta_();
  var activeSubjSet = {};
  for (var i = 0; i < meta.subjects.length; i++) {
    if (meta.subjects[i].active && meta.subjects[i].classId === caller.classId) {
      activeSubjSet[meta.subjects[i].id] = true;
    }
  }
  var vis = all.filter(function(m) { return visibleTo_(m, caller.seatStr, caller.classId, activeSubjSet); });
  return { ok: true, messages: vis };
}

function postMessage(token, m) {
  var auth = verify_(token);
  if (!auth) return { ok: false, auth: true, msg: 'انتهت الجلسة' };
  if (!m || typeof m !== 'object') return { ok: false, msg: 'بيانات الرسالة غير صالحة' };

  var kind = String(m.kind || 'msg').trim();
  var text = String(m.text || '').trim();
  var replyTo = String(m.replyTo || '').trim();
  var clientMsgId = String(m.clientMsgId || '').trim();
  var mediaId = String(m.mediaId || '').trim();

  var isStudentReply = auth.kind === 'student' || (auth.kind === 'staff' && kind === 'reply');

  if (isStudentReply) {
    if (kind !== 'reply') return { ok: false, msg: 'غير مسموح للطلاب ببدء محادثة جديدة' };
    if (!text || text.length > 500) return { ok: false, msg: 'الرد يجب أن يكون بين 1 و500 حرف' };
    var caller = resolveStudentOrPreview_(token, { classId: m.classId, subjectId: m.subjectId });
    if (!caller || caller.denied) return { ok: false, auth: true, msg: 'انتهت الجلسة' };

    var meta = getInstituteMeta_();
    var activeSubjSet = {};
    for (var i = 0; i < meta.subjects.length; i++) {
      if (meta.subjects[i].active && meta.subjects[i].classId === caller.classId) activeSubjSet[meta.subjects[i].id] = true;
    }

    var all = readMsgs_();
    var parent = null;
    for (var j = 0; j < all.length; j++) {
      if (all[j].id === replyTo && all[j].from === 'T' && visibleTo_(all[j], caller.seatStr, caller.classId, activeSubjSet)) {
        parent = all[j];
        break;
      }
    }
    if (!parent) return { ok: false, msg: 'الرسالة غير موجودة' };

    // Rate limit: 10 replies per hour per seat (T17, S8)
    var c = cache_();
    var rk = 'rep_' + caller.seatStr;
    var rCount = Number(c.get(rk) || 0);
    if (rCount >= 10) return { ok: false, msg: 'أرسلت ردودًا كثيرة، حاول بعد قليل' };

    return withLock_(function() {
      if (clientMsgId) {
        var curMsgs = readMsgs_();
        for (var k = 0; k < curMsgs.length; k++) {
          if (curMsgs[k].clientMsgId && curMsgs[k].clientMsgId === clientMsgId) {
            return { ok: true, message: curMsgs[k] };
          }
        }
      }
      var id = 'm' + Date.now() + Math.floor(Math.random() * 1000);
      var now = Date.now();
      var sh = ensureSheet_(SH.MSG, HEAD.MSG, false);
      var row = [
        id, new Date(now), caller.seatStr, 'T', 'reply', safeCell_(text),
        parent.id, '', '', parent.classId || caller.classId, parent.subjectId || '', parent.teacherId || '', clientMsgId, ''
      ];
      sh.getRange(sh.getLastRow() + 1, 1, 1, 14).setValues([row]);
      c.put(rk, String(rCount + 1), 3600);
      invalidateMsgs_();
      var msgObj = {
        id: id, ts: now, from: caller.seatStr, to: 'T', kind: 'reply', text: text,
        replyTo: parent.id, readByTeacher: false, classId: parent.classId || caller.classId,
        subjectId: parent.subjectId || '', teacherId: parent.teacherId || '', clientMsgId: clientMsgId
      };
      if (caller.preview) msgObj.preview = true;
      return { ok: true, message: msgObj };
    });
  }

  // Staff sending 'pin' or 'msg'
  if (kind !== 'pin' && kind !== 'msg') return { ok: false, msg: 'نوع الرسالة غير معروف' };
  if (!text || text.length > 1000) return { ok: false, msg: 'الرسالة يجب أن تكون بين 1 و1000 حرف' };

  var classId = String(m.classId || '').trim();
  var subjectId = String(m.subjectId || '').trim();
  if (!classId) {
    var scopes = getStaffScopes_(auth);
    if (scopes.length) { classId = scopes[0].classId; if (!subjectId) subjectId = scopes[0].subjectId; }
  }
  if (!canAccess_(auth, classId, subjectId, 'message')) {
    return { ok: false, msg: 'صلاحية غير كافية' };
  }

  // Verify optional mediaId (V3.8)
  if (mediaId) {
    var mList = readMediaList_();
    var mFound = null;
    for (var mi = 0; mi < mList.length; mi++) if (mList[mi].id === mediaId) { mFound = mList[mi]; break; }
    if (!mFound || mFound.kind !== 'msg_img' || (mFound.classId && mFound.classId !== classId)) {
      return { ok: false, msg: 'المرفق غير صالح لهذه الرسالة' };
    }
  }

  var toStr = 'all';
  if (Array.isArray(m.to)) {
    toStr = m.to.map(function(x) { return nd(x); }).filter(Boolean).join(',');
    if (!toStr) return { ok: false, msg: 'اختر طالبًا واحدًا على الأقل' };
  } else if (m.to && String(m.to) !== 'all') {
    toStr = nd(m.to);
  }
  if (replyTo && (toStr === 'all' || toStr.indexOf(',') !== -1)) {
    return { ok: false, msg: 'الرد داخل المحادثة يجب أن يوجّه لطالب واحد' };
  }

  return withLock_(function() {
    if (clientMsgId) {
      var curMsgs = readMsgs_();
      for (var k = 0; k < curMsgs.length; k++) {
        if (curMsgs[k].clientMsgId && curMsgs[k].clientMsgId === clientMsgId) {
          return { ok: true, message: curMsgs[k] };
        }
      }
    }
    var id = 'm' + Date.now() + Math.floor(Math.random() * 1000);
    var now = Date.now();
    var sh = ensureSheet_(SH.MSG, HEAD.MSG, false);
    var row = [
      id, new Date(now), 'T', toStr, kind, safeCell_(text),
      replyTo, 'نعم', '', classId, subjectId, auth.teacherId, clientMsgId, mediaId
    ];
    sh.getRange(sh.getLastRow() + 1, 1, 1, 14).setValues([row]);
    invalidateMsgs_();
    return {
      ok: true,
      message: {
        id: id, ts: now, from: 'T', to: toStr, kind: kind, text: text,
        replyTo: replyTo || undefined, classId: classId, subjectId: subjectId,
        teacherId: auth.teacherId, clientMsgId: clientMsgId || undefined, mediaId: mediaId || undefined
      }
    };
  });
}

function markRead(token, r) {
  var auth = verify_(token);
  if (!auth) return { ok: false, auth: true, msg: 'انتهت الجلسة' };
  if (!r || typeof r !== 'object') return { ok: true };

  if (Array.isArray(r.replyIds) && r.replyIds.length) {
    if (auth.kind !== 'staff') return { ok: false, auth: true, msg: 'صلاحية الأستاذ مطلوبة' };
    var idSet = {};
    for (var i = 0; i < r.replyIds.length; i++) idSet[String(r.replyIds[i])] = true;
    return withLock_(function() {
      var sh = sheet_(SH.MSG);
      if (sh && sh.getLastRow() >= 2) {
        var vals = sh.getRange(2, 1, sh.getLastRow() - 1, Math.max(12, sh.getLastColumn())).getValues();
        for (var j = 0; j < vals.length; j++) {
          if (idSet[String(vals[j][0])]) {
            var mCid = String(vals[j][9] || '').trim();
            var mSid = String(vals[j][10] || '').trim();
            if (!mCid || canAccess_(auth, mCid, mSid, 'read')) {
              sh.getRange(j + 2, 8).setValue('نعم');
            }
          }
        }
        invalidateMsgs_();
      }
      return { ok: true };
    });
  }

  var seatStr = auth.kind === 'student' ? auth.seatStr : '0';
  var seen = getSeen_(seatStr);
  var changed = false;
  if (Number(r.msgs) > seen.msgs) { seen.msgs = Number(r.msgs); changed = true; }
  if (Number(r.notifs) > seen.notifs) { seen.notifs = Number(r.notifs); changed = true; }
  if (!changed) return { ok: true };

  if (seatStr === '0') {
    props_().setProperty('seen0_msgs', String(seen.msgs));
    props_().setProperty('seen0_notifs', String(seen.notifs));
    return { ok: true };
  }

  putCacheJson_('seen_' + seatStr, seen, 21600);
  var sh = sheet_(SH.ST);
  if (sh && sh.getLastRow() >= 2) {
    var sVals = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
    for (var k = 0; k < sVals.length; k++) {
      if (nd(sVals[k][0]) === seatStr) {
        sh.getRange(k + 2, 10, 1, 2).setValues([[seen.msgs, seen.notifs]]);
        break;
      }
    }
  }
  return { ok: true };
}

function hideMessage(token, id) {
  var auth = verify_(token);
  if (!auth || auth.kind !== 'staff') return { ok: false, auth: true, msg: 'صلاحية الأستاذ مطلوبة' };
  return withLock_(function() {
    var sh = sheet_(SH.MSG);
    if (!sh || sh.getLastRow() < 2) return { ok: false, msg: 'الرسالة غير موجودة' };
    var vals = sh.getRange(2, 1, sh.getLastRow() - 1, Math.max(12, sh.getLastColumn())).getValues();
    for (var i = 0; i < vals.length; i++) {
      if (String(vals[i][0]) === String(id)) {
        var cid = String(vals[i][9] || '').trim();
        var sid = String(vals[i][10] || '').trim();
        if (cid && !canAccess_(auth, cid, sid, 'message')) {
          return { ok: false, msg: 'صلاحية غير كافية' };
        }
        sh.getRange(i + 2, 9).setValue('نعم');
        invalidateMsgs_();
        return { ok: true };
      }
    }
    return { ok: false, msg: 'الرسالة غير موجودة' };
  });
}

/* ==================== MEDIA ENDPOINTS (V3.8 / V3.9, T51, T53) ==================== */

function uploadMedia(token, m) {
  var auth = verify_(token);
  if (!auth || auth.kind !== 'staff') return { ok: false, auth: true, msg: 'صلاحية الأستاذ مطلوبة' };
  if (!m || typeof m !== 'object') return { ok: false, msg: 'بيانات المرفق غير صالحة' };

  var kind = String(m.kind || '').trim();
  if (kind !== 'student_file' && kind !== 'msg_img') {
    return { ok: false, msg: 'نوع المرفق غير صحيح' };
  }
  var classId = String(m.classId || '').trim();
  var subjectId = String(m.subjectId || '').trim();
  var reqAction = kind === 'student_file' ? 'exam_q' : 'message';
  if (!canAccess_(auth, classId, subjectId, reqAction)) {
    return { ok: false, msg: 'صلاحية غير كافية' };
  }

  var mime = String(m.mime || '').trim().toLowerCase();
  if (!VALID_MEDIA_MIME[mime]) {
    return { ok: false, msg: 'يُسمح فقط بملفات الصور (JPEG / WebP / PNG)' };
  }

  var b64 = String(m.b64 || '').replace(/^data:[^;]+;base64,/, '').trim();
  if (!b64) return { ok: false, msg: 'محتوى الصورة فارغ' };

  var bytes;
  try { bytes = Utilities.base64Decode(b64); }
  catch (e) { return { ok: false, msg: 'ترميز الصورة غير صالح' }; }

  if (bytes.length > 300 * 1024) {
    return { ok: false, msg: 'حجم الصورة يتجاوز الحد المسموح (300 كيلوبايت)' };
  }

  var seatNum = m.seat != null && m.seat !== '' ? Number(nd(m.seat)) : undefined;
  if (kind === 'student_file' && !seatNum) {
    return { ok: false, msg: 'رقم جلوس الطالب مطلوب لملفات الطلاب' };
  }

  var caption = String(m.caption || '').trim().slice(0, 120);
  var refId = String(m.refId || '').trim();

  return withLock_(function() {
    var settings = getSettings_();
    var folder = ensurePrivateDriveFolder_('MEDIA_FOLDER_ID', (settings.app_title || 'IbnMasoud') + '_Media_Private');
    if (!folder) return { ok: false, msg: 'تعذّر الوصول لمجلد المرفقات على Drive' };

    var id = 'med' + Date.now() + Math.floor(Math.random() * 1000);
    var ext = mime === 'image/png' ? 'png' : (mime === 'image/webp' ? 'webp' : 'jpg');
    var blob = Utilities.newBlob(bytes, mime, id + '.' + ext);
    var file = folder.createFile(blob);
    try { file.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE); } catch (e) {}

    var now = Date.now();
    var sh = ensureSheet_(SH.MEDIA, HEAD.MEDIA, false);
    var row = [
      id, new Date(now), kind, classId, subjectId,
      seatNum != null ? seatNum : '', refId, auth.teacherId,
      file.getId(), safeCell_(caption), ''
    ];
    sh.getRange(sh.getLastRow() + 1, 1, 1, 11).setValues([row]);
    invalidateMedia_();

    // Warm CacheService for small msg_img (< 90 KB)
    if (kind === 'msg_img' && b64.length < 90 * 1024) {
      putCacheJson_('med_' + id, { mime: mime, b64: b64, caption: caption }, 21600);
    }

    var metaOut = {
      id: id, ts: now, kind: kind, classId: classId, subjectId: subjectId,
      teacherId: auth.teacherId
    };
    if (seatNum != null) metaOut.seat = seatNum;
    if (refId) metaOut.refId = refId;
    if (caption) metaOut.caption = caption;
    return { ok: true, media: metaOut };
  });
}

function getMedia(token, mediaId) {
  var auth = verify_(token);
  if (!auth) return { ok: false, auth: true, msg: 'انتهت الجلسة' };
  var mid = String(mediaId || '').trim();
  if (!mid) return { ok: false, msg: 'المرفق غير موجود' };

  var list = readMediaList_();
  var meta = null;
  for (var i = 0; i < list.length; i++) if (list[i].id === mid) { meta = list[i]; break; }
  if (!meta) return { ok: false, msg: 'المرفق غير موجود' };

  if (auth.kind === 'student') {
    if (meta.classId && meta.classId !== auth.classId) {
      return { ok: false, msg: 'صلاحية غير كافية' };
    }
    if (meta.kind === 'student_file') {
      if (String(meta.seat) !== auth.seatStr) {
        return { ok: false, msg: 'صلاحية غير كافية' };
      }
    } else if (meta.kind === 'msg_img') {
      var inst = getInstituteMeta_();
      var activeSubjSet = {};
      for (var si = 0; si < inst.subjects.length; si++) {
        if (inst.subjects[si].active && inst.subjects[si].classId === auth.classId) activeSubjSet[inst.subjects[si].id] = true;
      }
      if (meta.subjectId && !activeSubjSet[meta.subjectId]) {
        return { ok: false, msg: 'صلاحية غير كافية' };
      }
      // If attached to a targeted message, verify visibleTo_
      var msgs = readMsgs_();
      var linkedMsg = null;
      for (var mi = 0; mi < msgs.length; mi++) {
        if (msgs[mi].mediaId === mid && !msgs[mi].hidden) { linkedMsg = msgs[mi]; break; }
      }
      if (linkedMsg && !visibleTo_(linkedMsg, auth.seatStr, auth.classId, activeSubjSet)) {
        return { ok: false, msg: 'صلاحية غير كافية' };
      }
    }
  } else {
    if (!canAccess_(auth, meta.classId, meta.subjectId, 'read')) {
      return { ok: false, msg: 'صلاحية غير كافية' };
    }
  }

  // V3.9 dual-layer server cache for msg_img < 90 KB (T53)
  if (meta.kind === 'msg_img') {
    var cached = getCacheJson_('med_' + mid);
    if (cached && cached.b64) {
      return { ok: true, mime: cached.mime, b64: cached.b64, caption: meta.caption || cached.caption || '', cached: true };
    }
  }

  try {
    var file = DriveApp.getFileById(meta.driveId);
    var blob = file.getBlob();
    var mime = blob.getContentType() || 'image/jpeg';
    var b64 = Utilities.base64Encode(blob.getBytes());
    if (meta.kind === 'msg_img' && b64.length < 90 * 1024) {
      putCacheJson_('med_' + mid, { mime: mime, b64: b64, caption: meta.caption || '' }, 21600);
    }
    return { ok: true, mime: mime, b64: b64, caption: meta.caption || '' };
  } catch (e) {
    return { ok: false, msg: 'تعذّر قراءة الصورة من Drive' };
  }
}

function deleteMedia(token, mediaId) {
  var auth = verify_(token);
  if (!auth || auth.kind !== 'staff') return { ok: false, auth: true, msg: 'صلاحية الأستاذ مطلوبة' };
  var mid = String(mediaId || '').trim();
  return withLock_(function() {
    var sh = sheet_(SH.MEDIA);
    if (!sh || sh.getLastRow() < 2) return { ok: false, msg: 'المرفق غير موجود' };
    var vals = sh.getRange(2, 1, sh.getLastRow() - 1, Math.max(11, sh.getLastColumn())).getValues();
    for (var i = 0; i < vals.length; i++) {
      if (String(vals[i][0]) === mid) {
        var kind = String(vals[i][2] || '').trim();
        var cid = String(vals[i][3] || '').trim();
        var sid = String(vals[i][4] || '').trim();
        var driveId = String(vals[i][8] || '').trim();
        var reqAction = kind === 'student_file' ? 'exam_q' : 'message';
        if (!canAccess_(auth, cid, sid, reqAction)) {
          return { ok: false, msg: 'صلاحية غير كافية' };
        }
        sh.getRange(i + 2, 11).setValue('نعم');
        if (driveId) {
          try { DriveApp.getFileById(driveId).setTrashed(true); } catch (e) {}
        }
        delCache_('med_' + mid);
        invalidateMedia_();
        return { ok: true };
      }
    }
    return { ok: false, msg: 'المرفق غير موجود' };
  });
}

/* ==================== STAFF DASHBOARD & MANAGEMENT ENDPOINTS ==================== */

function getTeacherDashboard(token, scope) {
  var auth = verify_(token);
  if (!auth || auth.kind !== 'staff') return { ok: false, auth: true, msg: 'صلاحية الأستاذ مطلوبة' };

  var settings = getSettings_();
  var meta = getInstituteMeta_();
  var assignments = getStaffScopes_(auth);

  var cid = (scope && scope.classId) ? String(scope.classId).trim() : (assignments[0] ? assignments[0].classId : (meta.classes[0] ? meta.classes[0].id : 'default'));
  var sid = (scope && scope.subjectId) ? String(scope.subjectId).trim() : (assignments[0] ? assignments[0].subjectId : (meta.subjects[0] ? meta.subjects[0].id : 'main'));

  if (!canAccess_(auth, cid, sid, 'read')) {
    return { ok: false, msg: 'صلاحية غير كافية' };
  }

  var activeScopeSubj = meta.subjMap[sid] || null;
  var activeScopeClass = meta.classMap[cid] || null;
  var canSeePin = canAccess_(auth, cid, null, 'student_edit') || auth.role === 'owner' || auth.role === 'general_supervisor';
  var staleMs = numSetting_(settings, 'stale_days', 7) * 864e5;
  var now = Date.now();

  // Lessons for active subject
  var scopeLessons = meta.lessons.filter(function(l) {
    return !l.subj || l.subj === sid || (sid === 'main' && !l.subj);
  });
  var scopeLessonSet = {};
  for (var li = 0; li < scopeLessons.length; li++) scopeLessonSet[scopeLessons[li].n] = true;

  // Read ST filtered to cid
  var stList = [];
  var stMap = {};
  var stSh = sheet_(SH.ST);
  var defClass = meta.classes[0] ? meta.classes[0].id : 'default';
  if (stSh && stSh.getLastRow() >= 2) {
    var stCols = Math.max(12, stSh.getLastColumn());
    var stVals = stSh.getRange(2, 1, stSh.getLastRow() - 1, stCols).getValues();
    for (var i = 0; i < stVals.length; i++) {
      var seatNum = Number(nd(stVals[i][0]));
      if (!seatNum || seatNum === 0) continue;
      var sClass = String(stVals[i][11] || '').trim() || defClass;
      if (cid && sClass !== cid) continue;
      var sRow = {
        seat: seatNum,
        name: String(stVals[i][1] || '').trim(),
        classId: sClass,
        phone: normPhone_(stVals[i][6]),
        active: String(stVals[i][3] || 'نعم').trim() !== 'لا',
        status: 'never',
        logins: Number(stVals[i][5] || 0),
        lastLogin: stVals[i][4] instanceof Date ? stVals[i][4].getTime() : Number(stVals[i][4] || 0),
        att: 0, attOverall: 0, attN: 0, attExcused: 0,
        answers: 0, acc: null, lastAct: 0, seen: 0, mastered: 0, overall: 0,
        lessons: scopeLessons.map(function() { return 0; }),
        days: 0, streak: 0, mocks: 0, bestMock: null,
        addedAt: stVals[i][7] instanceof Date ? stVals[i][7].getTime() : Number(stVals[i][7] || 0)
      };
      if (canSeePin) sRow.pin = nd(stVals[i][2]);
      stList.push(sRow);
      stMap[String(seatNum)] = sRow;
    }
  }

  // Attendance per subject and overall from ATT_SES
  var sessions = readAttendanceSessions_();
  var subjSessions = 0;
  var classSessions = 0;
  for (var si = 0; si < sessions.length; si++) {
    var ses = sessions[si];
    if (ses.classId && ses.classId !== cid) continue;
    classSessions++;
    var isSubj = !ses.subjectId || ses.subjectId === sid;
    if (isSubj) subjSessions++;
    for (var p = 0; p < ses.seats.length; p++) {
      var st = stMap[ses.seats[p]];
      if (!st) continue;
      st._attAll = (st._attAll || 0) + 1;
      if (isSubj) st.attN++;
    }
    if (isSubj && ses.excused) {
      for (var exi = 0; exi < ses.excused.length; exi++) {
        var stEx = stMap[ses.excused[exi]];
        if (stEx) stEx.attExcused++;
      }
    }
  }
  for (var sj = 0; sj < stList.length; sj++) {
    var sObj = stList[sj];
    sObj.att = subjSessions ? Math.round((sObj.attN / subjSessions) * 100) : 0;
    sObj.attOverall = classSessions ? Math.round(((sObj._attAll || 0) / classSessions) * 100) : 0;
    delete sObj._attAll;
    // Trailing consecutive unexcused absences in this subject (excused never counts!)
    var subjSesSorted = sessions.filter(function(x) {
      return (!x.classId || x.classId === cid) && (!x.subjectId || x.subjectId === sid);
    }).sort(function(a, b) { return String(b.date).localeCompare(String(a.date)); });
    var consec = 0;
    var sStr = String(sObj.seat);
    for (var ci = 0; ci < subjSesSorted.length; ci++) {
      var cs = subjSesSorted[ci];
      if (cs.seats.indexOf(sStr) !== -1 || (cs.excused && cs.excused.indexOf(sStr) !== -1)) break;
      consec++;
    }
    sObj.consecAbsent = consec;
  }

  // LOG metrics scoped to active subject lessons
  var logSh = sheet_(SH.LOG);
  var logStats = {};
  if (logSh && logSh.getLastRow() >= 2) {
    var lVals = logSh.getRange(2, 1, logSh.getLastRow() - 1, 8).getValues();
    for (var lj = 0; lj < lVals.length; lj++) {
      var lSeat = nd(lVals[lj][1]);
      if (!stMap[lSeat]) continue;
      var lNum = Number(lVals[lj][4] || 0);
      if (scopeLessons.length && lNum && !scopeLessonSet[lNum]) continue;
      var ts = lVals[lj][0] instanceof Date ? lVals[lj][0].getTime() : Number(lVals[lj][0] || 0);
      if (!logStats[lSeat]) logStats[lSeat] = { n: 0, sum: 0, last: 0 };
      logStats[lSeat].n++;
      logStats[lSeat].sum += Number(lVals[lj][6] || 0);
      if (ts > logStats[lSeat].last) logStats[lSeat].last = ts;
    }
  }

  // STATE metrics
  var stateSh = sheet_(SH.STATE);
  if (stateSh && stateSh.getLastRow() >= 2) {
    var sCols = stateSh.getLastColumn();
    var stateVals = stateSh.getRange(2, 1, stateSh.getLastRow() - 1, sCols).getValues();
    for (var sr = 0; sr < stateVals.length; sr++) {
      var ssKey = nd(stateVals[sr][0]);
      var stRow = stMap[ssKey];
      if (!stRow) continue;
      stRow.seen = Number(stateVals[sr][3] || 0);
      stRow.mastered = Number(stateVals[sr][4] || 0);
      stRow.overall = round2_(Number(stateVals[sr][5] || 0));
      stRow.days = Number(stateVals[sr][sCols - 3] || 0);
      stRow.streak = Number(stateVals[sr][sCols - 2] || 0);
      var parsedS = parseJsonSafe_(stateVals[sr][sCols - 1], null);
      if (parsedS && Array.isArray(parsedS.mocks) && parsedS.mocks.length) {
        stRow.mocks = parsedS.mocks.length;
        var best = 0;
        for (var mki = 0; mki < parsedS.mocks.length; mki++) {
          var scv = Number(parsedS.mocks[mki].total || parsedS.mocks[mki].score || 0);
          if (scv > best) best = scv;
        }
        stRow.bestMock = best;
      }
    }
  }

  // Finalize student statuses
  var activeCount = 0;
  for (var si2 = 0; si2 < stList.length; si2++) {
    var stu = stList[si2];
    if (stu.active) activeCount++;
    var ls = logStats[String(stu.seat)];
    if (ls) {
      stu.answers = ls.n;
      stu.acc = ls.n ? Math.round((ls.sum / ls.n) * 100) : null;
      stu.lastAct = ls.last;
    }
    if (stu.logins === 0 && stu.answers === 0) stu.status = 'never';
    else if (stu.answers === 0) stu.status = 'nosolve';
    else if (stu.lastAct && (now - stu.lastAct) > staleMs) stu.status = 'stale';
    else stu.status = 'active';
  }

  // Scoped exams & results
  var exams = readExams_().filter(function(e) {
    if (e.deleted) return false;
    if (cid && e.classId && e.classId !== cid) return false;
    if (sid && e.subjectId && e.subjectId !== sid) return false;
    return true;
  }).sort(function(a, b) { return b.created - a.created; });

  var examIdsSet = {};
  for (var ei = 0; ei < exams.length; ei++) examIdsSet[exams[ei].id] = true;

  var results = [];
  var resSh = sheet_(SH.RES);
  if (resSh && resSh.getLastRow() >= 2) {
    var rVals = resSh.getRange(2, 1, resSh.getLastRow() - 1, Math.max(14, resSh.getLastColumn())).getValues();
    for (var ri = 0; ri < rVals.length; ri++) {
      var reid = String(rVals[ri][0] || '').trim();
      if (!examIdsSet[reid]) continue;
      var stTxt = String(rVals[ri][10] || '').trim();
      var done = stTxt === 'سلّم' || stTxt === 'سلّم (متأخر)';
      results.push({
        id: reid,
        seat: Number(nd(rVals[ri][2])),
        status: done ? 'done' : 'started',
        late: stTxt === 'سلّم (متأخر)',
        start: rVals[ri][4] instanceof Date ? rVals[ri][4].getTime() : Number(rVals[ri][4] || 0),
        end: rVals[ri][5] instanceof Date ? rVals[ri][5].getTime() : Number(rVals[ri][5] || 0),
        score: Number(rVals[ri][6] || 0),
        max: Number(rVals[ri][7] || 0),
        pct: Number(rVals[ri][8] || 0),
        mins: Number(rVals[ri][9] || 0),
        details: parseJsonSafe_(rVals[ri][11], null),
        preview: String(rVals[ri][13] || '').trim() === 'نعم' || Number(nd(rVals[ri][2])) === 0
      });
    }
  }

  // Latest exam card (seat 0 excluded!)
  var latest = null;
  if (exams.length) {
    var le = exams[0];
    var enteredMap = {};
    var subCount = 0;
    var pctSum = 0;
    for (var rj = 0; rj < results.length; rj++) {
      var rr = results[rj];
      if (rr.id !== le.id || rr.preview || rr.seat === 0) continue;
      var stEntry = stMap[String(rr.seat)];
      if (!stEntry || !stEntry.active) continue;
      if (!enteredMap[rr.seat]) {
        enteredMap[rr.seat] = true;
        if (rr.status === 'done') { subCount++; pctSum += rr.pct; }
      }
    }
    var enteredN = Object.keys(enteredMap).length;
    latest = {
      id: le.id,
      title: le.title,
      entered: enteredN,
      submitted: subCount,
      startedNotSubmitted: Math.max(0, enteredN - subCount),
      activeStudents: activeCount,
      avgPct: subCount ? round2_(pctSum / subCount) : null,
      dl: le.dl,
      dlTxt: le.dlTxt
    };
  }

  // Manual grades & student files in scope
  var manualGrades = readManualGrades_().filter(function(g) {
    return (!g.classId || g.classId === cid) && (!g.subjectId || g.subjectId === sid);
  }).sort(function(a, b) { return String(b.date).localeCompare(String(a.date)); });

  var studentFiles = readMediaList_().filter(function(m) {
    return m.kind === 'student_file' && (!m.classId || m.classId === cid) && (!m.subjectId || m.subjectId === sid);
  }).map(publicMediaMeta_);

  // Unread replies in scope
  var msgs = readMsgs_();
  var unreadReplies = 0;
  for (var mi = 0; mi < msgs.length; mi++) {
    var mm = msgs[mi];
    if (mm.hidden || mm.kind !== 'reply' || mm.readByTeacher) continue;
    if (mm.classId && mm.classId !== cid) continue;
    if (mm.subjectId && mm.subjectId !== sid) continue;
    unreadReplies++;
  }

  var bundle = fullItemsMap_();
  var bankXo = bundle.xoItems.filter(function(x) { return !x.subj || x.subj === sid; });

  var guideUrl = (auth.role === 'owner' || auth.role === 'general_supervisor' || auth.role === 'class_supervisor')
    ? (settings.guide_supervisor_url || settings.guide_teacher_url || '')
    : (settings.guide_teacher_url || '');

  var out = {
    ok: true,
    updatedAt: now,
    role: auth.role,
    teacherId: auth.teacherId,
    teacherName: auth.name,
    assignments: assignments,
    scope: {
      classId: cid,
      className: activeScopeClass ? activeScopeClass.name : cid,
      subjectId: sid,
      subjectName: activeScopeSubj ? activeScopeSubj.name : sid,
      shortName: activeScopeSubj ? (activeScopeSubj.shortName || activeScopeSubj.name) : sid,
      kind: activeScopeSubj ? activeScopeSubj.kind : 'علمي',
      bookUrl: activeScopeSubj ? (activeScopeSubj.bookUrl || '') : ''
    },
    lessons: scopeLessons,
    students: stList,
    exams: exams,
    results: results,
    manualGrades: manualGrades,
    studentFiles: studentFiles,
    latest: latest,
    unreadReplies: unreadReplies,
    pendingRequests: (auth.role === 'owner' || auth.role === 'class_supervisor') ? readPendingRequestsForAuth_(auth) : [],
    bankXo: bankXo,
    appUrl: settings.app_url || '',
    waGroup: settings.wa_group_url || '',
    adminWaPhone: settings.admin_wa_phone || '',
    showLeaderboard: settings.show_leaderboard === 'نعم',
    guideUrl: guideUrl,
    course: {
      name: settings.course_name,
      code: settings.course_code,
      title: settings.app_title,
      signature: settings.signature
    }
  };

  // Owner admin catalog for the Management drawer
  if (auth.role === 'owner') {
    var staffIdx = getStaffIndex_();
    var tList = [];
    for (var tk in staffIdx.teachers) {
      var tr = staffIdx.teachers[tk];
      tList.push({ id: tr.id, name: tr.name, phone: tr.phone, role: tr.role, active: tr.active, assignments: tr.assignments });
    }
    out.admin = {
      classes: meta.classes,
      subjects: meta.subjects,
      teachers: tList,
      settings: {
        admin_wa_phone: settings.admin_wa_phone || '',
        wa_group_url: settings.wa_group_url || '',
        show_leaderboard: settings.show_leaderboard === 'نعم',
        guide_student_url: settings.guide_student_url || '',
        guide_teacher_url: settings.guide_teacher_url || '',
        guide_supervisor_url: settings.guide_supervisor_url || ''
      }
    };
  }

  return out;
}

function addStudent(token, s) {
  var auth = verify_(token);
  if (!auth || auth.kind !== 'staff') return { ok: false, auth: true, msg: 'صلاحية الأستاذ مطلوبة' };
  if (!s || typeof s !== 'object') return { ok: false, msg: 'بيانات الطالب ناقصة' };

  var name = normName_(s.name);
  var phone = normPhone_(s.phone);
  var meta = getInstituteMeta_();
  var classId = String(s.classId || '').trim() || (meta.classes[0] ? meta.classes[0].id : 'default');

  if (!canAccess_(auth, classId, null, 'student_edit')) {
    return { ok: false, msg: 'صلاحية غير كافية' };
  }
  if (name.split(' ').length < 2) return { ok: false, msg: 'اكتب اسم الطالب ثنائيًا على الأقل' };
  if (!phoneOk(phone)) return { ok: false, msg: 'رقم الهاتف المصري غير صحيح (01xxxxxxxxx)' };

  return withLock_(function() {
    var sh = ensureSheet_(SH.ST, HEAD.ST, false);
    var settings = getSettings_();
    var firstSeat = numSetting_(settings, 'first_seat', 1001);
    var pinLen = Math.min(8, Math.max(4, numSetting_(settings, 'pin_length', 4)));
    var rows = sh.getLastRow() >= 2 ? sh.getRange(2, 1, sh.getLastRow() - 1, Math.max(12, sh.getLastColumn())).getValues() : [];

    var usedPins = {};
    for (var i = 0; i < rows.length; i++) {
      var rSeat = Number(nd(rows[i][0]));
      var rName = normName_(rows[i][1]);
      var rPhone = normPhone_(rows[i][6]);
      var rPin = nd(rows[i][2]);
      if (rPin) usedPins[rPin] = true;
      if (rPhone && rPhone === phone) {
        return { ok: false, msg: 'يوجد طالب بنفس الرقم: ' + rSeat + ' — ' + rName, dup: { seat: rSeat, name: rName, by: 'phone' } };
      }
      if (rName && rName === name) {
        return { ok: false, msg: 'يوجد طالب بنفس الاسم: ' + rSeat + ' — ' + rName, dup: { seat: rSeat, name: rName, by: 'name' } };
      }
    }

    var seat = nextSeat_(rows, firstSeat);
    var pin = newPin_(usedPins, pinLen);
    var rowIdx = sh.getLastRow() + 1;
    var row = [seat, safeCell_(name), pin, 'نعم', '', 0, phone, new Date(), 'الأستاذ', 0, 0, classId];
    sh.getRange(rowIdx, 1, 1, 12).setValues([row]);
    try {
      sh.getRange(rowIdx, 3).setNumberFormat('@');
      sh.getRange(rowIdx, 7).setNumberFormat('@');
    } catch (e) {}
    invalidateActive_();
    return { ok: true, student: { seat: seat, name: name, pin: pin, phone: phone, classId: classId } };
  });
}

function addStudents(token, list, defaultClassId) {
  var auth = verify_(token);
  if (!auth || auth.kind !== 'staff') return { ok: false, auth: true, msg: 'صلاحية الأستاذ مطلوبة' };
  if (!Array.isArray(list) || !list.length) return { ok: false, msg: 'القائمة فارغة' };
  if (list.length > 200) return { ok: false, msg: 'الحد الأقصى للإضافة الجماعية 200 طالب' };

  var meta = getInstituteMeta_();
  var fallbackClass = String(defaultClassId || '').trim() || (meta.classes[0] ? meta.classes[0].id : 'default');

  return withLock_(function() {
    var sh = ensureSheet_(SH.ST, HEAD.ST, false);
    var settings = getSettings_();
    var firstSeat = numSetting_(settings, 'first_seat', 1001);
    var pinLen = Math.min(8, Math.max(4, numSetting_(settings, 'pin_length', 4)));
    var rows = sh.getLastRow() >= 2 ? sh.getRange(2, 1, sh.getLastRow() - 1, Math.max(12, sh.getLastColumn())).getValues() : [];

    var usedPins = {};
    var seenNames = {};
    var seenPhones = {};
    for (var i = 0; i < rows.length; i++) {
      var rName = normName_(rows[i][1]);
      var rPhone = normPhone_(rows[i][6]);
      var rPin = nd(rows[i][2]);
      if (rPin) usedPins[rPin] = true;
      if (rName) seenNames[rName] = true;
      if (rPhone) seenPhones[rPhone] = true;
    }

    var curSeat = nextSeat_(rows, firstSeat);
    var added = [];
    var skipped = [];
    var newRows = [];
    var now = new Date();

    for (var j = 0; j < list.length; j++) {
      var item = list[j] || {};
      var name = normName_(item.name);
      var phone = normPhone_(item.phone);
      var cid = String(item.classId || fallbackClass).trim();
      if (!canAccess_(auth, cid, null, 'student_edit')) {
        skipped.push({ i: j, msg: 'صلاحية غير كافية للفرقة' });
        continue;
      }
      if (name.split(' ').length < 2) {
        skipped.push({ i: j, msg: 'اسم ناقص' });
        continue;
      }
      if (!phoneOk(phone)) {
        skipped.push({ i: j, msg: 'رقم غير صحيح' });
        continue;
      }
      if (seenNames[name] || seenPhones[phone]) {
        skipped.push({ i: j, msg: 'مكرر' });
        continue;
      }
      var pin = newPin_(usedPins, pinLen);
      usedPins[pin] = true;
      seenNames[name] = true;
      seenPhones[phone] = true;
      var seat = curSeat++;
      newRows.push([seat, safeCell_(name), pin, 'نعم', '', 0, phone, now, 'الأستاذ', 0, 0, cid]);
      added.push({ seat: seat, name: name, pin: pin, phone: phone, classId: cid });
    }

    if (newRows.length) {
      var startRow = sh.getLastRow() + 1;
      sh.getRange(startRow, 1, newRows.length, 12).setValues(newRows);
      try {
        sh.getRange(startRow, 3, newRows.length, 1).setNumberFormat('@');
        sh.getRange(startRow, 7, newRows.length, 1).setNumberFormat('@');
      } catch (e) {}
      invalidateActive_();
    }
    return { ok: true, added: added, skipped: skipped };
  });
}

function updateStudent(token, seat, patch) {
  var auth = verify_(token);
  if (!auth || auth.kind !== 'staff') return { ok: false, auth: true, msg: 'صلاحية الأستاذ مطلوبة' };
  var seatStr = nd(seat);
  if (!seatStr) return { ok: false, msg: 'رقم الجلوس غير صحيح' };

  return withLock_(function() {
    var sh = sheet_(SH.ST);
    if (!sh || sh.getLastRow() < 2) return { ok: false, msg: 'الطالب غير موجود' };
    var cols = Math.max(12, sh.getLastColumn());
    var vals = sh.getRange(2, 1, sh.getLastRow() - 1, cols).getValues();
    var idx = -1;
    var usedPins = {};
    for (var i = 0; i < vals.length; i++) {
      var rPin = nd(vals[i][2]);
      if (rPin) usedPins[rPin] = true;
      if (nd(vals[i][0]) === seatStr) idx = i;
    }
    if (idx === -1) return { ok: false, msg: 'الطالب غير موجود' };

    var row = vals[idx];
    var classId = String(row[11] || '').trim() || 'prep';
    if (!canAccess_(auth, classId, null, 'student_edit')) {
      return { ok: false, msg: 'صلاحية غير كافية' };
    }

    if (patch.name !== undefined) {
      var nm = normName_(patch.name);
      if (nm.split(' ').length < 2) return { ok: false, msg: 'اكتب اسم الطالب ثنائيًا على الأقل' };
      row[1] = safeCell_(nm);
    }
    if (patch.phone !== undefined) {
      var ph = normPhone_(patch.phone);
      if (ph && !phoneOk(ph)) return { ok: false, msg: 'رقم الهاتف غير صحيح' };
      row[6] = ph;
    }
    if (patch.active !== undefined) {
      row[3] = patch.active ? 'نعم' : 'لا';
    }
    if (patch.regenPin) {
      var pinLen = Math.min(8, Math.max(4, numSetting_(getSettings_(), 'pin_length', 4)));
      row[2] = newPin_(usedPins, pinLen);
    }
    if (patch.classId && auth.role === 'owner') {
      row[11] = String(patch.classId).trim();
    }

    sh.getRange(idx + 2, 1, 1, 12).setValues([row.slice(0, 12)]);
    invalidateActive_();
    return {
      ok: true,
      student: {
        seat: Number(seatStr),
        name: String(row[1]).replace(/^'/, ''),
        pin: nd(row[2]),
        phone: normPhone_(row[6]),
        active: String(row[3]) !== 'لا',
        classId: String(row[11] || '')
      }
    };
  });
}

function saveExam(token, e) {
  var auth = verify_(token);
  if (!auth || auth.kind !== 'staff') return { ok: false, auth: true, msg: 'صلاحية الأستاذ مطلوبة' };
  if (!e || typeof e !== 'object') return { ok: false, msg: 'بيانات الامتحان غير صالحة' };

  var title = String(e.title || '').trim();
  var ids = Array.isArray(e.ids) ? e.ids.map(function(x) { return String(x).trim(); }).filter(Boolean) : [];
  if (!title || title.length > 80) return { ok: false, msg: 'عنوان الامتحان مطلوب (بحد أقصى 80 حرفًا)' };
  if (ids.length < 1 || ids.length > 100) return { ok: false, msg: 'اختر بين 1 و100 سؤال' };

  var dur = Number(nd(e.dur || 0));
  if (!isFinite(dur) || dur < 0 || dur > 300) return { ok: false, msg: 'المدة يجب أن تكون بين 0 و300 دقيقة' };

  var scopes = getStaffScopes_(auth);
  var classId = String(e.classId || (scopes[0] ? scopes[0].classId : '')).trim();
  var subjectId = String(e.subjectId || (scopes[0] ? scopes[0].subjectId : '')).trim();
  if (!canAccess_(auth, classId, subjectId, 'exam_q')) {
    return { ok: false, msg: 'صلاحية غير كافية' };
  }

  return withLock_(function() {
    var sh = ensureSheet_(SH.EX, HEAD.EX, false);
    var vals = sh.getLastRow() >= 2 ? sh.getRange(2, 1, sh.getLastRow() - 1, Math.max(12, sh.getLastColumn())).getValues() : [];
    var now = Date.now();
    var id = e.id ? String(e.id).trim() : ('e' + now);
    var active = e.active !== false;
    var dl = Number(e.dl || 0) || '';
    var dlTxt = String(e.dlTxt || '').trim();
    var showAr = e.show === 'after' && dl ? 'بعد الموعد' : 'فور التسليم';

    var foundIdx = -1;
    var wasActive = false;
    var createdDate = new Date(now);
    for (var i = 0; i < vals.length; i++) {
      if (String(vals[i][0]) === id) {
        foundIdx = i + 2;
        wasActive = String(vals[i][7] || '').trim() === 'نعم';
        if (vals[i][8] instanceof Date) createdDate = vals[i][8];
        break;
      }
    }

    var row = [
      id, safeCell_(title), ids.join(','), dur, safeCell_(dlTxt),
      dl, showAr, active ? 'نعم' : 'لا', createdDate, classId, subjectId, auth.teacherId
    ];
    if (foundIdx > 0) sh.getRange(foundIdx, 1, 1, 12).setValues([row]);
    else sh.getRange(sh.getLastRow() + 1, 1, 1, 12).setValues([row]);

    // Append exam notice when newly activated
    if (active && !wasActive) {
      var msgSh = ensureSheet_(SH.MSG, HEAD.MSG, false);
      var notice = 'امتحان جديد: «' + title + '» — ' + ids.length + ' سؤالًا' +
        (dur ? '، ' + dur + ' دقيقة' : '') +
        (dlTxt ? '، متاح حتى ' + dlTxt : '');
      var mid = 'm' + now + Math.floor(Math.random() * 1000);
      msgSh.getRange(msgSh.getLastRow() + 1, 1, 1, 14).setValues([[
        mid, new Date(now), 'T', 'all', 'exam', safeCell_(notice), id, 'نعم', '', classId, subjectId, auth.teacherId, '', ''
      ]]);
      invalidateMsgs_();
    }

    invalidateExams_();
    var list = readExams_().filter(function(x) {
      return !x.deleted && (!classId || x.classId === classId) && (!subjectId || x.subjectId === subjectId);
    }).sort(function(a, b) { return b.created - a.created; });
    return { ok: true, id: id, exams: list };
  });
}

function deleteExam(token, examId) {
  var auth = verify_(token);
  if (!auth || auth.kind !== 'staff') return { ok: false, auth: true, msg: 'صلاحية الأستاذ مطلوبة' };

  return withLock_(function() {
    var sh = sheet_(SH.EX);
    if (!sh || sh.getLastRow() < 2) return { ok: false, msg: 'الامتحان غير موجود' };
    var vals = sh.getRange(2, 1, sh.getLastRow() - 1, Math.max(12, sh.getLastColumn())).getValues();
    var foundIdx = -1;
    var classId = '', subjectId = '';
    for (var i = 0; i < vals.length; i++) {
      if (String(vals[i][0]) === String(examId)) {
        foundIdx = i + 2;
        classId = String(vals[i][9] || '').trim();
        subjectId = String(vals[i][10] || '').trim();
        break;
      }
    }
    if (foundIdx === -1) return { ok: false, msg: 'الامتحان غير موجود' };
    if (classId && !canAccess_(auth, classId, subjectId, 'exam_q')) {
      return { ok: false, msg: 'صلاحية غير كافية' };
    }

    // Soft-delete EX so student RES rows are never orphaned
    sh.getRange(foundIdx, 8).setValue('محذوف');

    // Hide exam notice rows in MSG
    var msgSh = sheet_(SH.MSG);
    if (msgSh && msgSh.getLastRow() >= 2) {
      var mVals = msgSh.getRange(2, 1, msgSh.getLastRow() - 1, 9).getValues();
      for (var j = 0; j < mVals.length; j++) {
        if (String(mVals[j][4]) === 'exam' && String(mVals[j][6]) === String(examId)) {
          msgSh.getRange(j + 2, 9).setValue('نعم');
        }
      }
      invalidateMsgs_();
    }
    invalidateExams_();

    var list = readExams_().filter(function(x) {
      return !x.deleted && (!classId || x.classId === classId) && (!subjectId || x.subjectId === subjectId);
    }).sort(function(a, b) { return b.created - a.created; });
    return { ok: true, exams: list };
  });
}

function saveQuestion(token, q) {
  var auth = verify_(token);
  if (!auth || auth.kind !== 'staff') return { ok: false, auth: true, msg: 'صلاحية الأستاذ مطلوبة' };
  if (!q || typeof q !== 'object') return { ok: false, msg: 'بيانات السؤال غير صالحة' };

  var meta = getInstituteMeta_();
  var l = Number(nd(q.l));
  var subjId = String(q.subjectId || meta.lessonSubjMap[l] || '').trim();
  var subjObj = meta.subjMap[subjId];
  var classId = String(q.classId || (subjObj ? subjObj.classId : '')).trim();
  if (!canAccess_(auth, classId, subjId, 'exam_q')) {
    return { ok: false, msg: 'صلاحية غير كافية' };
  }

  var t = String(q.t || '').trim();
  if (!TYPE_EN[t] || (t !== 'tf' && t !== 'mcq' && t !== 'multi' && t !== 'ord')) {
    return { ok: false, msg: 'نوع السؤال غير مدعوم' };
  }
  var qTxt = String(q.q || '').trim();
  if (!qTxt) return { ok: false, msg: 'نص السؤال مطلوب' };

  var ans = '', corr = '', wrong = '';
  if (t === 'tf') {
    if (typeof q.a !== 'boolean') return { ok: false, msg: 'حدد صح أو خطأ' };
    ans = q.a ? 'صح' : 'خطأ';
    if (!q.a) {
      corr = String(q.c || '').trim();
      var dtf = Array.isArray(q.d) ? q.d.map(function(x) { return String(x).trim(); }).filter(Boolean) : [];
      if (!corr || dtf.length < 2) return { ok: false, msg: 'العبارة الخاطئة تحتاج تصويبًا وبديلين خاطئين' };
      wrong = dtf.join(' | ');
    }
  } else if (t === 'mcq') {
    ans = String(q.a || '').trim();
    var dmcq = Array.isArray(q.d) ? q.d.map(function(x) { return String(x).trim(); }).filter(Boolean) : [];
    if (!ans || dmcq.length < 2) return { ok: false, msg: 'سؤال الاختيار يحتاج إجابة وبديلين خاطئين على الأقل' };
    wrong = dmcq.join(' | ');
  } else if (t === 'multi') {
    var am = Array.isArray(q.a) ? q.a.map(function(x) { return String(x).trim(); }).filter(Boolean) : [];
    var dm = Array.isArray(q.d) ? q.d.map(function(x) { return String(x).trim(); }).filter(Boolean) : [];
    if (am.length < 1 || dm.length < 1) return { ok: false, msg: 'سؤال أكمل يحتاج إجابة وبديلًا خاطئًا على الأقل' };
    ans = am.join(' | ');
    wrong = dm.join(' | ');
  } else if (t === 'ord') {
    var ao = Array.isArray(q.a) ? q.a.map(function(x) { return String(x).trim(); }).filter(Boolean) : [];
    if (ao.length < 2) return { ok: false, msg: 'سؤال الترتيب يحتاج خطوتين على الأقل' };
    ans = ao.join(' | ');
  }

  return withLock_(function() {
    var sh = ensureSheet_(SH.Q, HEAD.Q, false);
    var id = 'T-' + auth.teacherId + '-' + Date.now() + '-' + (sh.getLastRow() + 1);
    var enabledVal = q.review ? 'نعم' : 'امتحان';
    var exp = String(q.e || '').trim();
    var row = [
      id, l, TYPE_EN[t], safeCell_(qTxt), safeCell_(ans), safeCell_(corr), safeCell_(wrong),
      safeCell_(exp), 'T', '', enabledVal, '', auth.teacherId, new Date(), subjId
    ];
    sh.getRange(sh.getLastRow() + 1, 1, 1, 15).setValues([row]);
    clearContentCache_();
    var cont = content_();
    var item = fullItemsMap_().fullMap[id];
    return { ok: true, item: item, cv: cont.cv };
  });
}

function updateQuestion(token, id, patch) {
  var auth = verify_(token);
  if (!auth || auth.kind !== 'staff') return { ok: false, auth: true, msg: 'صلاحية الأستاذ مطلوبة' };
  if (!id || !patch || typeof patch !== 'object') return { ok: false, msg: 'بيانات غير صالحة' };

  return withLock_(function() {
    var sh = ensureSheet_(SH.Q, HEAD.Q, false);
    var meta = getInstituteMeta_();
    var cols = Math.max(15, sh.getLastColumn());
    var vals = sh.getLastRow() >= 2 ? sh.getRange(2, 1, sh.getLastRow() - 1, cols).getValues() : [];
    var idx = -1;
    for (var i = 0; i < vals.length; i++) {
      if (String(vals[i][0]).trim() === String(id).trim()) { idx = i; break; }
    }

    // Hybrid static-item disable override (T33)
    if (idx === -1) {
      var hSubj = String(patch.subjectId || '').trim();
      var hClass = String(patch.classId || (meta.subjMap[hSubj] ? meta.subjMap[hSubj].classId : '')).trim();
      if (!canAccess_(auth, hClass, hSubj, 'exam_q')) {
        return { ok: false, msg: 'صلاحية غير كافية' };
      }
      if (patch.active === false) {
        var ovRow = [String(id).trim(), Number(patch.l || 1), 'اختيار', '', '', '', '', '', 'T', '', 'لا', '', auth.teacherId, new Date(), hSubj];
        sh.getRange(sh.getLastRow() + 1, 1, 1, 15).setValues([ovRow]);
        clearContentCache_();
        return { ok: true, item: null, cv: content_().cv };
      }
      return { ok: false, msg: 'السؤال غير موجود في الشيت' };
    }

    var row = vals[idx];
    var lNum = Number(nd(row[1]));
    var subjId = String(row[14] || meta.lessonSubjMap[lNum] || '').trim();
    var classId = (meta.subjMap[subjId] && meta.subjMap[subjId].classId) || (meta.classes[0] ? meta.classes[0].id : 'default');
    if (!canAccess_(auth, classId, subjId, 'exam_q')) {
      return { ok: false, msg: 'صلاحية غير كافية' };
    }

    if (patch.q !== undefined) row[3] = safeCell_(String(patch.q).trim());
    if (patch.e !== undefined) row[7] = safeCell_(String(patch.e).trim());
    if (patch.c !== undefined) row[5] = safeCell_(String(patch.c).trim());
    if (patch.a !== undefined) {
      var tEn = TYPE_AR[String(row[2]).trim()];
      if (tEn === 'tf') row[4] = patch.a ? 'صح' : 'خطأ';
      else if (Array.isArray(patch.a)) row[4] = safeCell_(patch.a.join(' | '));
      else row[4] = safeCell_(String(patch.a).trim());
    }
    if (patch.d !== undefined) {
      row[6] = Array.isArray(patch.d) ? safeCell_(patch.d.join(' | ')) : safeCell_(String(patch.d));
    }

    // Preserve xo exam-only flag when disabling/re-enabling (T36)
    if (patch.active !== undefined) {
      var curFlag = String(row[10] || 'نعم').trim();
      var isXo = curFlag === 'امتحان' || curFlag === 'لا_امتحان';
      if (patch.active === false) {
        row[10] = isXo ? 'لا_امتحان' : 'لا';
      } else {
        row[10] = isXo ? 'امتحان' : 'نعم';
      }
    }

    sh.getRange(idx + 2, 1, 1, 15).setValues([row.slice(0, 15)]);
    clearContentCache_();
    var cont = content_();
    var updated = fullItemsMap_().fullMap[String(id).trim()] || null;
    return { ok: true, item: updated, cv: cont.cv };
  });
}

function setLessonUnlocked(token, p) {
  var auth = verify_(token);
  if (!auth || auth.kind !== 'staff') return { ok: false, auth: true, msg: 'صلاحية الأستاذ مطلوبة' };
  if (!p || typeof p !== 'object') return { ok: false, msg: 'بيانات غير صالحة' };

  var classId = String(p.classId || '').trim();
  var subjectId = String(p.subjectId || '').trim();
  var lessonN = Number(nd(p.lessonN));
  var unlocked = !!p.unlocked;
  if (!canAccess_(auth, classId, subjectId, 'exam_q')) {
    return { ok: false, msg: 'صلاحية غير كافية' };
  }

  return withLock_(function() {
    var sh = sheet_(SH.LES);
    if (!sh || sh.getLastRow() < 2) return { ok: false, msg: 'لا توجد دروس' };
    var vals = sh.getRange(2, 1, sh.getLastRow() - 1, Math.max(4, sh.getLastColumn())).getValues();
    var foundRow = -1;
    var lessonName = '';
    for (var i = 0; i < vals.length; i++) {
      var n = Number(nd(vals[i][0]));
      var s = String(vals[i][2] || '').trim();
      if (n === lessonN && (!s || s === subjectId)) {
        foundRow = i + 2;
        lessonName = String(vals[i][1] || '').trim();
        break;
      }
    }
    if (foundRow === -1) return { ok: false, msg: 'الدرس غير موجود' };
    sh.getRange(foundRow, 4).setValue(unlocked ? 'نعم' : 'لا');
    invalidateSubj_();

    if (unlocked && p.notify) {
      var metaNow = getInstituteMeta_();
      var subjName = (metaNow.subjMap[subjectId] && metaNow.subjMap[subjectId].name) || subjectId;
      var msgSh = ensureSheet_(SH.MSG, HEAD.MSG, false);
      var now = Date.now();
      var txt = 'فُتح الدرس ' + lessonN + ': ' + lessonName + ' في مادة ' + subjName;
      msgSh.getRange(msgSh.getLastRow() + 1, 1, 1, 14).setValues([[
        'm' + now + Math.floor(Math.random() * 1000), new Date(now), 'T', 'all', 'msg',
        safeCell_(txt), '', 'نعم', '', classId, subjectId, auth.teacherId, '', ''
      ]]);
      invalidateMsgs_();
    }

    var updatedMeta = getInstituteMeta_();
    return { ok: true, unlockedLessons: updatedMeta.unlockedBySubj[subjectId] || [] };
  });
}

function saveAttendance(token, p) {
  var auth = verify_(token);
  if (!auth || auth.kind !== 'staff') return { ok: false, auth: true, msg: 'صلاحية الأستاذ مطلوبة' };
  if (!p || typeof p !== 'object') return { ok: false, msg: 'بيانات الحضور غير صالحة' };

  var scopes = getStaffScopes_(auth);
  var classId = String(p.classId || (scopes[0] ? scopes[0].classId : '')).trim();
  var subjectId = String(p.subjectId || (scopes[0] ? scopes[0].subjectId : '')).trim();
  if (!canAccess_(auth, classId, subjectId, 'attendance')) {
    return { ok: false, msg: 'صلاحية غير كافية' };
  }

  var dateStr = String(p.date || '').trim() || todayStr_();
  var seats = Array.isArray(p.seats) ? p.seats.map(function(x) { return nd(x); }).filter(Boolean) : [];
  var excused = Array.isArray(p.excused) ? p.excused.map(function(x) { return nd(x); }).filter(Boolean) : [];
  // Ensure a seat cannot be both present and excused
  var presentSet = {};
  var uniqSeats = [];
  for (var i = 0; i < seats.length; i++) {
    if (!presentSet[seats[i]]) { presentSet[seats[i]] = true; uniqSeats.push(seats[i]); }
  }
  var uniqExcused = [];
  var excSet = {};
  for (var j = 0; j < excused.length; j++) {
    if (!presentSet[excused[j]] && !excSet[excused[j]]) { excSet[excused[j]] = true; uniqExcused.push(excused[j]); }
  }

  var note = String(p.note || '').trim().slice(0, 200);
  var recClean = {};
  if (p.recitation && typeof p.recitation === 'object') {
    for (var rk in p.recitation) {
      var rs = nd(rk);
      var rv = p.recitation[rk];
      if (!rs || !rv) continue;
      recClean[rs] = {
        p: String(rv.p || '').trim().slice(0, 80),
        g: String(rv.g || '').trim().slice(0, 20),
        note: String(rv.note || '').trim().slice(0, 120)
      };
    }
  }
  var recStr = Object.keys(recClean).length ? JSON.stringify(recClean) : '';

  return withLock_(function() {
    var sh = ensureSheet_(SH.ATT_SES, HEAD.ATT_SES, false);
    var vals = sh.getLastRow() >= 2 ? sh.getRange(2, 1, sh.getLastRow() - 1, Math.max(10, sh.getLastColumn())).getValues() : [];
    var foundRow = -1;
    var sesId = 'att_' + dateStr + '_' + classId + '_' + subjectId;
    var totalLectures = 0;
    for (var r = 0; r < vals.length; r++) {
      var rDate = vals[r][1] instanceof Date ? todayStr_(vals[r][1].getTime()) : String(vals[r][1] || '').trim();
      var rClass = String(vals[r][2] || '').trim();
      var rSubj = String(vals[r][3] || '').trim();
      if (rClass === classId && rSubj === subjectId) totalLectures++;
      if (rDate === dateStr && rClass === classId && rSubj === subjectId) {
        foundRow = r + 2;
        if (vals[r][0]) sesId = String(vals[r][0]);
      }
    }

    var row = [
      sesId, dateStr, classId, subjectId, auth.teacherId,
      uniqSeats.join(','), uniqSeats.length, safeCell_(note), recStr, uniqExcused.join(',')
    ];
    if (foundRow > 0) {
      sh.getRange(foundRow, 1, 1, 10).setValues([row]);
    } else {
      sh.getRange(sh.getLastRow() + 1, 1, 1, 10).setValues([row]);
      totalLectures++;
    }
    invalidateAtt_();
    return { ok: true, date: dateStr, count: uniqSeats.length, excusedCount: uniqExcused.length, totalLectures: totalLectures };
  });
}

function saveManualGrade(token, g) {
  var auth = verify_(token);
  if (!auth || auth.kind !== 'staff') return { ok: false, auth: true, msg: 'صلاحية الأستاذ مطلوبة' };
  if (!g || typeof g !== 'object') return { ok: false, msg: 'بيانات التقييم غير صالحة' };

  var classId = String(g.classId || '').trim();
  var subjectId = String(g.subjectId || '').trim();
  if (!canAccess_(auth, classId, subjectId, 'exam_q')) {
    return { ok: false, msg: 'صلاحية غير كافية' };
  }

  var kind = String(g.kind || '').trim();
  if (!VALID_GRADE_KINDS[kind]) return { ok: false, msg: 'نوع التقييم يجب أن يكون تحريري أو شفوي أو تطبيق عملي' };
  var title = String(g.title || '').trim();
  if (!title || title.length > 80) return { ok: false, msg: 'عنوان التقييم مطلوب (1–80 حرفًا)' };
  var max = Number(nd(g.max));
  if (!isFinite(max) || max < 1 || max > 1000) return { ok: false, msg: 'الدرجة العظمى يجب أن تكون بين 1 و1000' };
  var dateStr = String(g.date || '').trim() || todayStr_();
  var note = String(g.note || '').trim().slice(0, 200);

  var cleanScores = {};
  if (g.scores && typeof g.scores === 'object') {
    for (var sk in g.scores) {
      var seatKey = nd(sk);
      var entry = g.scores[sk];
      if (!seatKey || !entry || entry.s === null || entry.s === undefined || String(entry.s).trim() === '') continue;
      var num = Number(nd(entry.s));
      if (!isFinite(num) || num < 0 || num > max) {
        return { ok: false, msg: 'درجة غير صالحة للطالب رقم ' + seatKey + ' (يجب أن تكون بين 0 و' + max + ')' };
      }
      var obj = { s: round2_(num) };
      var sn = String(entry.n || '').trim().slice(0, 120);
      if (sn) obj.n = sn;
      cleanScores[seatKey] = obj;
    }
  }

  return withLock_(function() {
    var sh = ensureSheet_(SH.GRADES, HEAD.GRADES, false);
    var vals = sh.getLastRow() >= 2 ? sh.getRange(2, 1, sh.getLastRow() - 1, Math.max(10, sh.getLastColumn())).getValues() : [];
    var id = g.id ? String(g.id).trim() : ('g' + Date.now());
    var foundRow = -1;
    for (var i = 0; i < vals.length; i++) {
      if (String(vals[i][0]) === id) { foundRow = i + 2; break; }
    }

    var row = [
      id, dateStr, classId, subjectId, auth.teacherId,
      kind, safeCell_(title), max, JSON.stringify(cleanScores), safeCell_(note)
    ];
    if (foundRow > 0) sh.getRange(foundRow, 1, 1, 10).setValues([row]);
    else sh.getRange(sh.getLastRow() + 1, 1, 1, 10).setValues([row]);

    if (g.notify) {
      var msgSh = ensureSheet_(SH.MSG, HEAD.MSG, false);
      var now = Date.now();
      var txt = 'تم رصد درجات ' + kind + ' «' + title + '» — راجع درجاتك في تبويب «امتحان».';
      msgSh.getRange(msgSh.getLastRow() + 1, 1, 1, 14).setValues([[
        'm' + now + Math.floor(Math.random() * 1000), new Date(now), 'T', 'all', 'msg',
        safeCell_(txt), '', 'نعم', '', classId, subjectId, auth.teacherId, '', ''
      ]]);
      invalidateMsgs_();
    }

    invalidateGrades_();
    return {
      ok: true,
      grade: {
        id: id, date: dateStr, classId: classId, subjectId: subjectId,
        teacherId: auth.teacherId, kind: kind, title: title, max: max,
        scores: cleanScores, note: note
      }
    };
  });
}

function deleteManualGrade(token, id) {
  var auth = verify_(token);
  if (!auth || auth.kind !== 'staff') return { ok: false, auth: true, msg: 'صلاحية الأستاذ مطلوبة' };
  return withLock_(function() {
    var sh = sheet_(SH.GRADES);
    if (!sh || sh.getLastRow() < 2) return { ok: false, msg: 'التقييم غير موجود' };
    var vals = sh.getRange(2, 1, sh.getLastRow() - 1, Math.max(10, sh.getLastColumn())).getValues();
    for (var i = 0; i < vals.length; i++) {
      if (String(vals[i][0]) === String(id)) {
        var cid = String(vals[i][2] || '').trim();
        var sid = String(vals[i][3] || '').trim();
        if (!canAccess_(auth, cid, sid, 'exam_q')) {
          return { ok: false, msg: 'صلاحية غير كافية' };
        }
        sh.deleteRow(i + 2);
        invalidateGrades_();
        return { ok: true };
      }
    }
    return { ok: false, msg: 'التقييم غير موجود' };
  });
}

function resetPreviewAttempt(token, examId) {
  var auth = verify_(token);
  if (!auth || auth.kind !== 'staff') return { ok: false, auth: true, msg: 'صلاحية الأستاذ مطلوبة' };
  return withLock_(function() {
    var sh = sheet_(SH.RES);
    if (sh && sh.getLastRow() >= 2) {
      var vals = sh.getRange(2, 1, sh.getLastRow() - 1, 14).getValues();
      for (var i = vals.length - 1; i >= 0; i--) {
        if (String(vals[i][0]) === String(examId) && (nd(vals[i][2]) === '0' || String(vals[i][13]) === 'نعم')) {
          sh.deleteRow(i + 2);
        }
      }
    }
    return { ok: true };
  });
}

/* ==================== OWNER-ONLY MANAGEMENT & BACKUP (Section 16.3, T30, T32, T54) ==================== */

function saveTeacher(token, t) {
  var auth = verify_(token);
  if (!auth || auth.kind !== 'staff') return { ok: false, auth: true, msg: 'صلاحية الأستاذ مطلوبة' };
  if (!canAccess_(auth, null, null, 'admin')) return { ok: false, msg: 'صلاحية غير كافية' };
  if (!t || typeof t !== 'object') return { ok: false, msg: 'بيانات المعلم غير صالحة' };

  var tid = String(t.id || t.teacherId || '').trim();
  if (!tid) return { ok: false, msg: 'كود المعلم مطلوب' };
  var role = String(t.role || 'teacher').trim();
  if (!VALID_ROLES[role]) return { ok: false, msg: 'الدور غير صحيح' };

  return withLock_(function() {
    var sh = ensureSheet_(SH.TCH, HEAD.TCH, false);
    var vals = sh.getLastRow() >= 2 ? sh.getRange(2, 1, sh.getLastRow() - 1, Math.max(6, sh.getLastColumn())).getValues() : [];
    var idx = -1;
    for (var i = 0; i < vals.length; i++) {
      if (String(vals[i][0]).trim() === tid) { idx = i; break; }
    }
    var cur = idx >= 0 ? vals[idx] : [tid, '', '', '', 'teacher', 'نعم'];
    if (t.name !== undefined) cur[1] = safeCell_(normName_(t.name));
    if (t.phone !== undefined) cur[2] = normPhone_(t.phone);
    if (t.pin !== undefined && String(t.pin).trim() !== '') {
      var p = nd(t.pin);
      if (!/^\d{6,8}$/.test(p)) return { ok: false, msg: 'الرقم السري يجب أن يكون 6–8 أرقام' };
      cur[3] = p;
    }
    cur[4] = role;
    if (t.active !== undefined) cur[5] = t.active ? 'نعم' : 'لا';

    if (idx >= 0) sh.getRange(idx + 2, 1, 1, 6).setValues([cur.slice(0, 6)]);
    else sh.getRange(sh.getLastRow() + 1, 1, 1, 6).setValues([cur.slice(0, 6)]);

    // Synchronously invalidate tch_v before returning so deactivation is immediate (T32)
    invalidateTch_();
    return { ok: true, teacher: { id: tid, name: String(cur[1]).replace(/^'/, ''), phone: String(cur[2]), role: cur[4], active: cur[5] !== 'لا' } };
  });
}

function saveSubject(token, s) {
  var auth = verify_(token);
  if (!auth || auth.kind !== 'staff') return { ok: false, auth: true, msg: 'صلاحية الأستاذ مطلوبة' };
  if (!canAccess_(auth, null, null, 'admin')) return { ok: false, msg: 'صلاحية غير كافية' };
  if (!s || typeof s !== 'object') return { ok: false, msg: 'بيانات المادة غير صالحة' };

  var sid = String(s.id || s.subjectId || '').trim();
  if (!sid) return { ok: false, msg: 'معرف المادة مطلوب' };

  return withLock_(function() {
    var sh = ensureSheet_(SH.SUBJ, HEAD.SUBJ, false);
    var vals = sh.getLastRow() >= 2 ? sh.getRange(2, 1, sh.getLastRow() - 1, Math.max(11, sh.getLastColumn())).getValues() : [];
    var idx = -1;
    for (var i = 0; i < vals.length; i++) {
      if (String(vals[i][0]).trim() === sid) { idx = i; break; }
    }
    var cur = idx >= 0 ? vals[idx] : [sid, 'prep', sid, 'علمي', '1', 'نعم', 15, 0.8, '', sid, ''];
    if (s.classId !== undefined) cur[1] = String(s.classId).trim();
    if (s.name !== undefined) cur[2] = safeCell_(String(s.name).trim());
    if (s.kind !== undefined) cur[3] = s.kind === 'تلاوة' ? 'تلاوة' : 'علمي';
    if (s.term !== undefined) cur[4] = String(s.term).trim();
    if (s.active !== undefined) cur[5] = s.active ? 'نعم' : 'لا';
    if (s.dailySize !== undefined) cur[6] = Number(nd(s.dailySize)) || 15;
    if (s.masteryGoal !== undefined) cur[7] = Number(nd(s.masteryGoal)) || 0.8;
    if (s.blueprint !== undefined) cur[8] = typeof s.blueprint === 'string' ? s.blueprint : JSON.stringify(s.blueprint);
    if (s.shortName !== undefined) cur[9] = safeCell_(String(s.shortName).trim());
    if (s.bookUrl !== undefined) cur[10] = safeHttpsUrl_(s.bookUrl);

    if (idx >= 0) sh.getRange(idx + 2, 1, 1, 11).setValues([cur.slice(0, 11)]);
    else sh.getRange(sh.getLastRow() + 1, 1, 1, 11).setValues([cur.slice(0, 11)]);

    invalidateSubj_();
    return { ok: true, subjectId: sid };
  });
}

function saveAssignment(token, a) {
  var auth = verify_(token);
  if (!auth || auth.kind !== 'staff') return { ok: false, auth: true, msg: 'صلاحية الأستاذ مطلوبة' };
  if (!canAccess_(auth, null, null, 'admin')) return { ok: false, msg: 'صلاحية غير كافية' };
  if (!a || !a.teacherId || !a.classId || !a.subjectId) return { ok: false, msg: 'بيانات الإسناد ناقصة' };

  return withLock_(function() {
    var sh = ensureSheet_(SH.ASSIGN, HEAD.ASSIGN, false);
    var vals = sh.getLastRow() >= 2 ? sh.getRange(2, 1, sh.getLastRow() - 1, 4).getValues() : [];
    var idx = -1;
    for (var i = 0; i < vals.length; i++) {
      if (String(vals[i][0]).trim() === String(a.teacherId).trim() &&
          String(vals[i][1]).trim() === String(a.classId).trim() &&
          String(vals[i][2]).trim() === String(a.subjectId).trim()) {
        idx = i;
        break;
      }
    }
    if (a.remove) {
      if (idx >= 0) sh.deleteRow(idx + 2);
    } else {
      var role = String(a.role || 'teacher').trim();
      var row = [String(a.teacherId).trim(), String(a.classId).trim(), String(a.subjectId).trim(), role];
      if (idx >= 0) sh.getRange(idx + 2, 1, 1, 4).setValues([row]);
      else sh.getRange(sh.getLastRow() + 1, 1, 1, 4).setValues([row]);
    }
    invalidateTch_();
    invalidateSubj_();
    return { ok: true };
  });
}

function promoteClass(token, p) {
  var auth = verify_(token);
  if (!auth || auth.kind !== 'staff') return { ok: false, auth: true, msg: 'صلاحية الأستاذ مطلوبة' };
  if (!canAccess_(auth, null, null, 'admin')) return { ok: false, msg: 'صلاحية غير كافية' };
  if (!p || !p.fromClassId || !p.toClassId) return { ok: false, msg: 'حدد الفرقة المصدر والفرقة الهدف' };

  var fromId = String(p.fromClassId).trim();
  var toId = String(p.toClassId).trim();
  var excl = {};
  if (Array.isArray(p.excludeSeats)) {
    for (var i = 0; i < p.excludeSeats.length; i++) excl[nd(p.excludeSeats[i])] = true;
  }

  return withLock_(function() {
    var sh = sheet_(SH.ST);
    if (!sh || sh.getLastRow() < 2) return { ok: true, promoted: 0 };
    var cols = Math.max(12, sh.getLastColumn());
    var vals = sh.getRange(2, 1, sh.getLastRow() - 1, cols).getValues();
    var promoted = 0;
    for (var r = 0; r < vals.length; r++) {
      var seatStr = nd(vals[r][0]);
      var active = String(vals[r][3] || 'نعم').trim() !== 'لا';
      var cid = String(vals[r][11] || '').trim();
      if (seatStr && active && cid === fromId && !excl[seatStr]) {
        vals[r][11] = toId;
        promoted++;
      }
    }
    if (promoted > 0) {
      sh.getRange(2, 1, vals.length, cols).setValues(vals);
      invalidateActive_();
    }
    // Ensure target class exists in الفرق
    var cSh = ensureSheet_(SH.CLASS, HEAD.CLASS, false);
    var cVals = cSh.getLastRow() >= 2 ? cSh.getRange(2, 1, cSh.getLastRow() - 1, 1).getValues() : [];
    var hasTo = false;
    for (var ci = 0; ci < cVals.length; ci++) if (String(cVals[ci][0]).trim() === toId) { hasTo = true; break; }
    if (!hasTo) {
      cSh.getRange(cSh.getLastRow() + 1, 1, 1, 3).setValues([[toId, toId, 'نعم']]);
      invalidateSubj_();
    }
    return { ok: true, promoted: promoted };
  });
}

function backupWorkbook() {
  var settings = getSettings_();
  var folder = ensurePrivateDriveFolder_('BACKUP_FOLDER_ID', (settings.app_title || 'IbnMasoud') + '_Backups');
  if (!folder) return { ok: false, msg: 'تعذّر الوصول لمجلد النسخ الاحتياطي' };

  var ssFile = DriveApp.getFileById(ss_().getId());
  var stamp = todayStr_() + '_' + Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Africa/Cairo', 'HHmm');
  var copyName = (settings.app_title || 'IbnMasoud') + '_Backup_' + stamp;
  var copy = ssFile.makeCopy(copyName, folder);

  // Retain last 8 snapshots, trash older ones (T54)
  var files = [];
  var iter = folder.getFiles();
  while (iter.hasNext()) {
    var f = iter.next();
    if (!f.isTrashed()) files.push(f);
  }
  files.sort(function(a, b) { return b.getDateCreated().getTime() - a.getDateCreated().getTime(); });
  var pruned = 0;
  for (var i = 8; i < files.length; i++) {
    try { files[i].setTrashed(true); pruned++; } catch (e) {}
  }
  return { ok: true, fileId: copy.getId(), name: copyName, kept: Math.min(files.length, 8), pruned: pruned };
}

function setupWeeklyBackup() {
  var triggers = ScriptApp.getProjectTriggers();
  for (var i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === 'backupWorkbook') {
      ScriptApp.deleteTrigger(triggers[i]);
    }
  }
  ScriptApp.newTrigger('backupWorkbook')
    .timeBased()
    .everyWeeks(1)
    .onWeekDay(ScriptApp.WeekDay.FRIDAY)
    .atHour(3)
    .create();
  ensurePrivateDriveFolder_('BACKUP_FOLDER_ID', (getSetting_('app_title') || 'IbnMasoud') + '_Backups');
  try { SpreadsheetApp.getUi().alert('تم تفعيل النسخ الاحتياطي الأسبوعي كل يوم جمعة الساعة 3 صباحًا (مع الاحتفاظ بآخر 8 نسخ).'); } catch (e) {}
  return { ok: true };
}

/* ==================== SHEET MENU UTILITIES ==================== */

function fillPins() {
  return withLock_(function() {
    var sh = sheet_(SH.ST);
    if (!sh || sh.getLastRow() < 2) return { ok: true, filled: 0 };
    var pinLen = Math.min(8, Math.max(4, numSetting_(getSettings_(), 'pin_length', 4)));
    var vals = sh.getRange(2, 1, sh.getLastRow() - 1, 3).getValues();
    var used = {};
    for (var i = 0; i < vals.length; i++) if (nd(vals[i][2])) used[nd(vals[i][2])] = true;
    var filled = 0;
    for (var j = 0; j < vals.length; j++) {
      if (nd(vals[j][0]) && !nd(vals[j][2])) {
        var p = newPin_(used, pinLen);
        used[p] = true;
        vals[j][2] = p;
        filled++;
      }
    }
    if (filled) {
      sh.getRange(2, 1, vals.length, 3).setValues(vals);
      try { sh.getRange(2, 3, vals.length, 1).setNumberFormat('@'); } catch (e) {}
    }
    return { ok: true, filled: filled };
  });
}

function whoHasNotUsed() {
  var sh = sheet_(SH.ST);
  if (!sh || sh.getLastRow() < 2) return [];
  var vals = sh.getRange(2, 1, sh.getLastRow() - 1, 6).getValues();
  var out = [];
  for (var i = 0; i < vals.length; i++) {
    if (String(vals[i][3] || 'نعم').trim() !== 'لا' && Number(vals[i][5] || 0) === 0) {
      out.push(nd(vals[i][0]) + ' — ' + vals[i][1]);
    }
  }
  try { SpreadsheetApp.getUi().alert(out.length ? out.join('\n').slice(0, 3500) : 'الجميع دخل التطبيق.'); } catch (e) {}
  return out;
}

function migratePeople() {
  return migrateSchema_();
}

function buildExamDraft() {
  var bundle = buildContentBundle_();
  var bp = bundle.content.blueprint;
  var items = bundle.content.items.filter(function(x) { return !x.xo; });
  var lines = ['مسودة الامتحان النهائي (' + bp.total + ' درجة):'];
  for (var i = 0; i < bp.sections.length; i++) {
    var sec = bp.sections[i];
    lines.push('\n' + sec.title);
    for (var j = 0; j < sec.parts.length; j++) {
      var part = sec.parts[j];
      var pool = items.filter(function(x) { return x.t === part.type; });
      var picked = shuffle_(pool).slice(0, part.count);
      for (var k = 0; k < picked.length; k++) {
        lines.push((k + 1) + '. [' + picked[k].id + '] ' + picked[k].q);
      }
    }
  }
  try { SpreadsheetApp.getUi().alert(lines.join('\n').slice(0, 3500)); } catch (e) {}
  return lines.join('\n');
}

/* ==================== ACADEMY COMPLETE EXTENSIONS (Registration, Audio/PDF, Trees, Leaderboard, Settings) ==================== */

function safeHttpsUrl_(u) {
  var s = String(u == null ? '' : u).trim();
  if (!s) return '';
  if (!/^https:\/\/[^\s]+$/i.test(s)) return '';
  return s.slice(0, 500);
}

function computeClassLeaderboard_(classId) {
  var activeMap = getActiveStudentsIndex_();
  var stSh = sheet_(SH.STATE);
  if (!stSh || stSh.getLastRow() < 2) return [];
  var vals = stSh.getRange(2, 1, stSh.getLastRow() - 1, 6).getValues();
  var list = [];
  for (var i = 0; i < vals.length; i++) {
    var seat = nd(vals[i][0]);
    if (!seat || seat === '0') continue;
    var stu = activeMap[seat];
    if (!stu || (classId && stu.classId !== classId)) continue;
    var ov = round2_(Number(vals[i][5] || 0));
    var parts = String(stu.name || '').trim().split(/\s+/);
    var shortDisplay = parts.slice(0, 2).join(' ');
    list.push({ name: shortDisplay, overall: ov, mastered: Number(vals[i][4] || 0) });
  }
  list.sort(function(a, b) { return b.overall - a.overall || b.mastered - a.mastered; });
  return list.slice(0, 5);
}

function getPublicInfo() {
  var settings = getSettings_();
  var meta = getInstituteMeta_();
  return {
    ok: true,
    title: settings.app_title || 'أكاديمية ابن مسعود',
    courseName: settings.course_name || 'أكاديمية ابن مسعود للعلوم الشرعية',
    adminWaPhone: settings.admin_wa_phone || '',
    classes: meta.classes.filter(function(c) { return c.active; }).map(function(c) { return { id: c.id, name: c.name }; }),
    subjects: meta.subjects.filter(function(s) { return s.active; }).map(function(s) { return { id: s.id, classId: s.classId, name: s.name }; })
  };
}

function submitRegistration(req) {
  if (!req || typeof req !== 'object') return { ok: false, msg: 'بيانات الطلب غير صالحة' };
  var kind = String(req.kind || 'student').trim();
  if (kind !== 'student' && kind !== 'teacher') return { ok: false, msg: 'نوع الطلب غير صحيح' };
  var name = normName_(req.name);
  var phone = normPhone_(req.phone);
  if (name.split(' ').length < 2) return { ok: false, msg: 'اكتب الاسم ثنائيًا على الأقل' };
  if (!phoneOk(phone)) return { ok: false, msg: 'رقم الهاتف المصري غير صحيح (01xxxxxxxxx)' };

  var meta = getInstituteMeta_();
  var classId = String(req.classId || (meta.classes[0] ? meta.classes[0].id : 'prep')).trim();
  var subjectId = String(req.subjectId || '').trim();
  var note = String(req.note || '').trim().slice(0, 200);

  // Anti-spam throttle: max 3 requests per hour per phone
  var c = cache_();
  var rk = 'reg_' + phone;
  var rCnt = Number(c.get(rk) || 0);
  if (rCnt >= 3) return { ok: false, msg: 'تم إرسال طلبات كثيرة لهذا الرقم، انتظر قليلًا' };

  return withLock_(function() {
    if (kind === 'student') {
      var stSh = sheet_(SH.ST);
      if (stSh && stSh.getLastRow() >= 2) {
        var stVals = stSh.getRange(2, 1, stSh.getLastRow() - 1, 7).getValues();
        for (var i = 0; i < stVals.length; i++) {
          if (normPhone_(stVals[i][6]) === phone) {
            return { ok: false, msg: 'هذا الرقم مسجل بالفعل كطالب في الأكاديمية' };
          }
        }
      }
    } else {
      var tSh = sheet_(SH.TCH);
      if (tSh && tSh.getLastRow() >= 2) {
        var tVals = tSh.getRange(2, 1, tSh.getLastRow() - 1, 3).getValues();
        for (var j = 0; j < tVals.length; j++) {
          if (normPhone_(tVals[j][2]) === phone) {
            return { ok: false, msg: 'هذا الرقم مسجل بالفعل كمعلم في الأكاديمية' };
          }
        }
      }
    }

    var sh = ensureSheet_(SH.REQ, HEAD.REQ, false);
    if (sh.getLastRow() >= 2) {
      var rVals = sh.getRange(2, 1, sh.getLastRow() - 1, 10).getValues();
      for (var k = 0; k < rVals.length; k++) {
        if (normPhone_(rVals[k][4]) === phone && String(rVals[k][8] || '').trim() === 'pending') {
          return { ok: false, msg: 'يوجد طلب انضمام قيد المراجعة لهذا الرقم بالفعل' };
        }
      }
    }

    var id = 'req' + Date.now() + Math.floor(Math.random() * 1000);
    var row = [id, new Date(), kind, safeCell_(name), phone, classId, subjectId, safeCell_(note), 'pending', ''];
    sh.getRange(sh.getLastRow() + 1, 1, 1, 10).setValues([row]);
    try { sh.getRange(sh.getLastRow(), 5).setNumberFormat('@'); } catch (e) {}
    c.put(rk, String(rCnt + 1), 3600);

    var settings = getSettings_();
    return { ok: true, id: id, adminWaPhone: settings.admin_wa_phone || '' };
  });
}

function readPendingRequestsForAuth_(auth) {
  var sh = sheet_(SH.REQ);
  if (!sh || sh.getLastRow() < 2) return [];
  var vals = sh.getRange(2, 1, sh.getLastRow() - 1, Math.max(10, sh.getLastColumn())).getValues();
  var out = [];
  for (var i = 0; i < vals.length; i++) {
    if (String(vals[i][8] || '').trim() !== 'pending') continue;
    var kind = String(vals[i][2] || 'student').trim();
    var cid = String(vals[i][5] || '').trim();
    if (auth.role !== 'owner') {
      if (kind !== 'student' || !canAccess_(auth, cid, null, 'student_edit')) continue;
    }
    out.push({
      id: String(vals[i][0] || '').trim(),
      ts: vals[i][1] instanceof Date ? vals[i][1].getTime() : Number(vals[i][1] || 0),
      kind: kind,
      name: String(vals[i][3] || '').replace(/^'/, '').trim(),
      phone: normPhone_(vals[i][4]),
      classId: cid,
      subjectId: String(vals[i][6] || '').trim(),
      note: String(vals[i][7] || '').replace(/^'/, '').trim()
    });
  }
  return out.sort(function(a, b) { return b.ts - a.ts; });
}

function getPendingRequests(token) {
  var auth = verify_(token);
  if (!auth || auth.kind !== 'staff') return { ok: false, auth: true, msg: 'صلاحية الأستاذ مطلوبة' };
  if (auth.role !== 'owner' && auth.role !== 'class_supervisor') {
    return { ok: false, msg: 'صلاحية غير كافية' };
  }
  return { ok: true, requests: readPendingRequestsForAuth_(auth) };
}

function reviewRegistration(token, p) {
  var auth = verify_(token);
  if (!auth || auth.kind !== 'staff') return { ok: false, auth: true, msg: 'صلاحية الأستاذ مطلوبة' };
  if (!p || !p.id || (p.action !== 'approve' && p.action !== 'reject')) {
    return { ok: false, msg: 'بيانات المراجعة غير صالحة' };
  }

  return withLock_(function() {
    var sh = sheet_(SH.REQ);
    if (!sh || sh.getLastRow() < 2) return { ok: false, msg: 'الطلب غير موجود' };
    var vals = sh.getRange(2, 1, sh.getLastRow() - 1, Math.max(10, sh.getLastColumn())).getValues();
    var idx = -1;
    for (var i = 0; i < vals.length; i++) {
      if (String(vals[i][0]).trim() === String(p.id).trim()) { idx = i; break; }
    }
    if (idx === -1) return { ok: false, msg: 'الطلب غير موجود' };
    if (String(vals[idx][8] || '').trim() !== 'pending') return { ok: false, msg: 'تمت مراجعة هذا الطلب مسبقًا' };

    var kind = String(vals[idx][2] || 'student').trim();
    var name = String(vals[idx][3] || '').replace(/^'/, '').trim();
    var phone = normPhone_(vals[idx][4]);
    var classId = String(p.classId || vals[idx][5] || 'prep').trim();
    var subjectId = String(p.subjectId || vals[idx][6] || '').trim();

    if (kind === 'teacher' && !canAccess_(auth, null, null, 'admin')) {
      return { ok: false, msg: 'موافقة المالك مطلوبة لطلبات المعلمين' };
    }
    if (kind === 'student' && !canAccess_(auth, classId, null, 'student_edit')) {
      return { ok: false, msg: 'صلاحية غير كافية' };
    }

    if (p.action === 'reject') {
      sh.getRange(idx + 2, 9, 1, 2).setValues([['rejected', auth.teacherId]]);
      return { ok: true, status: 'rejected' };
    }

    if (kind === 'student') {
      var stSh = ensureSheet_(SH.ST, HEAD.ST, false);
      var settings = getSettings_();
      var firstSeat = numSetting_(settings, 'first_seat', 1001);
      var pinLen = Math.min(8, Math.max(4, numSetting_(settings, 'pin_length', 4)));
      var rows = stSh.getLastRow() >= 2 ? stSh.getRange(2, 1, stSh.getLastRow() - 1, Math.max(12, stSh.getLastColumn())).getValues() : [];
      var usedPins = {};
      for (var r = 0; r < rows.length; r++) {
        var rPin = nd(rows[r][2]);
        if (rPin) usedPins[rPin] = true;
        if (normPhone_(rows[r][6]) === phone) {
          sh.getRange(idx + 2, 9, 1, 2).setValues([['rejected', auth.teacherId]]);
          return { ok: false, msg: 'الطالب مسجل بالفعل بنفس الرقم' };
        }
      }
      var seat = nextSeat_(rows, firstSeat);
      var pin = newPin_(usedPins, pinLen);
      var rowIdx = stSh.getLastRow() + 1;
      stSh.getRange(rowIdx, 1, 1, 12).setValues([[seat, safeCell_(name), pin, 'نعم', '', 0, phone, new Date(), 'تسجيل ذاتي', 0, 0, classId]]);
      try {
        stSh.getRange(rowIdx, 3).setNumberFormat('@');
        stSh.getRange(rowIdx, 7).setNumberFormat('@');
      } catch (e) {}
      sh.getRange(idx + 2, 9, 1, 2).setValues([['approved', auth.teacherId]]);
      invalidateActive_();
      return { ok: true, status: 'approved', student: { seat: seat, name: name, pin: pin, phone: phone, classId: classId } };
    }

    // Approve teacher (owner-only)
    var tSh = ensureSheet_(SH.TCH, HEAD.TCH, false);
    var tRows = tSh.getLastRow() >= 2 ? tSh.getRange(2, 1, tSh.getLastRow() - 1, 6).getValues() : [];
    var usedTPins = {};
    var maxT = 0;
    for (var tr = 0; tr < tRows.length; tr++) {
      var tp = nd(tRows[tr][3]);
      if (tp) usedTPins[tp] = true;
      var m = /^T(\d+)$/i.exec(String(tRows[tr][0] || '').trim());
      if (m && Number(m[1]) > maxT) maxT = Number(m[1]);
    }
    var newTid = 'T' + (maxT + 1 < 10 ? '0' + (maxT + 1) : String(maxT + 1));
    var tPin = p.pin && /^\d{6,8}$/.test(nd(p.pin)) ? nd(p.pin) : newPin_(usedTPins, 6);
    var tRole = VALID_ROLES[p.role] ? p.role : 'teacher';
    tSh.getRange(tSh.getLastRow() + 1, 1, 1, 6).setValues([[newTid, safeCell_(name), phone, tPin, tRole, 'نعم']]);
    if (classId && subjectId) {
      var aSh = ensureSheet_(SH.ASSIGN, HEAD.ASSIGN, false);
      aSh.getRange(aSh.getLastRow() + 1, 1, 1, 4).setValues([[newTid, classId, subjectId, tRole]]);
    }
    sh.getRange(idx + 2, 9, 1, 2).setValues([['approved', auth.teacherId]]);
    invalidateTch_();
    invalidateSubj_();
    return { ok: true, status: 'approved', teacher: { id: newTid, name: name, pin: tPin, phone: phone, role: tRole } };
  });
}

function saveLesson(token, p) {
  var auth = verify_(token);
  if (!auth || auth.kind !== 'staff') return { ok: false, auth: true, msg: 'صلاحية الأستاذ مطلوبة' };
  if (!p || typeof p !== 'object') return { ok: false, msg: 'بيانات الدرس غير صالحة' };

  var classId = String(p.classId || '').trim();
  var subjectId = String(p.subjectId || '').trim();
  if (!canAccess_(auth, classId, subjectId, 'exam_q')) {
    return { ok: false, msg: 'صلاحية غير كافية' };
  }
  var name = String(p.name || '').trim();
  if (!name || name.length > 140) return { ok: false, msg: 'اسم الدرس مطلوب (بحد أقصى 140 حرفًا)' };
  var audioUrl = safeHttpsUrl_(p.audioUrl);
  var pdfUrl = safeHttpsUrl_(p.pdfUrl);
  if (p.audioUrl && !audioUrl) return { ok: false, msg: 'رابط الصوت يجب أن يبدأ بـ https://' };
  if (p.pdfUrl && !pdfUrl) return { ok: false, msg: 'رابط الملزمة يجب أن يبدأ بـ https://' };

  return withLock_(function() {
    var sh = ensureSheet_(SH.LES, HEAD.LES, false);
    ensureTrailingHeaders_(SH.LES, HEAD.LES);
    var vals = sh.getLastRow() >= 2 ? sh.getRange(2, 1, sh.getLastRow() - 1, Math.max(6, sh.getLastColumn())).getValues() : [];
    var targetN = Number(nd(p.lessonN)) || 0;
    var foundRow = -1;
    var maxN = 0;
    for (var i = 0; i < vals.length; i++) {
      var n = Number(nd(vals[i][0]));
      if (n > maxN) maxN = n;
      if (targetN && n === targetN) foundRow = i + 2;
    }
    var finalN = foundRow > 0 ? targetN : (targetN || (maxN + 1));
    var unlocked = p.unlocked === false ? 'لا' : 'نعم';
    var row = [finalN, safeCell_(name), subjectId, unlocked, audioUrl, pdfUrl];
    if (foundRow > 0) sh.getRange(foundRow, 1, 1, 6).setValues([row]);
    else sh.getRange(sh.getLastRow() + 1, 1, 1, 6).setValues([row]);
    invalidateSubj_();
    return { ok: true, lesson: { n: finalN, name: name, subj: subjectId, unlocked: unlocked !== 'لا', audioUrl: audioUrl, pdfUrl: pdfUrl } };
  });
}

function saveTree(token, p) {
  var auth = verify_(token);
  if (!auth || auth.kind !== 'staff') return { ok: false, auth: true, msg: 'صلاحية الأستاذ مطلوبة' };
  if (!p || typeof p !== 'object') return { ok: false, msg: 'بيانات المشجرة غير صالحة' };

  var classId = String(p.classId || '').trim();
  var subjectId = String(p.subjectId || '').trim();
  if (!canAccess_(auth, classId, subjectId, 'exam_q')) {
    return { ok: false, msg: 'صلاحية غير كافية' };
  }
  var title = String(p.title || (p.tree && p.tree.t) || '').trim();
  if (!title || title.length > 120) return { ok: false, msg: 'عنوان المشجرة مطلوب' };
  var treeObj = p.tree && typeof p.tree === 'object' ? p.tree : { t: title, p: [] };
  treeObj.t = title;
  var lessonN = Number(nd(p.lessonN)) || '';

  return withLock_(function() {
    var sh = ensureSheet_(SH.TREE, HEAD.TREE, false);
    ensureTrailingHeaders_(SH.TREE, HEAD.TREE);
    var vals = sh.getLastRow() >= 2 ? sh.getRange(2, 1, sh.getLastRow() - 1, Math.max(5, sh.getLastColumn())).getValues() : [];
    var id = p.id ? String(p.id).trim() : ('TR' + Date.now());
    var foundRow = -1;
    for (var i = 0; i < vals.length; i++) {
      if (String(vals[i][0]).trim() === id) { foundRow = i + 2; break; }
    }
    var row = [id, safeCell_(title), JSON.stringify(treeObj), subjectId, lessonN];
    if (foundRow > 0) sh.getRange(foundRow, 1, 1, 5).setValues([row]);
    else sh.getRange(sh.getLastRow() + 1, 1, 1, 5).setValues([row]);
    invalidateSubj_();
    return { ok: true, id: id, tree: treeObj };
  });
}

function saveSettings(token, patch) {
  var auth = verify_(token);
  if (!auth || auth.kind !== 'staff') return { ok: false, auth: true, msg: 'صلاحية الأستاذ مطلوبة' };
  if (!canAccess_(auth, null, null, 'admin')) return { ok: false, msg: 'صلاحية غير كافية' };
  if (!patch || typeof patch !== 'object') return { ok: false, msg: 'بيانات غير صالحة' };

  var allowed = {
    admin_wa_phone: function(v) { return normPhone_(v); },
    wa_group_url: safeHttpsUrl_,
    show_leaderboard: function(v) { return (v === true || v === 'نعم') ? 'نعم' : 'لا'; },
    guide_student_url: safeHttpsUrl_,
    guide_teacher_url: safeHttpsUrl_,
    guide_supervisor_url: safeHttpsUrl_
  };

  return withLock_(function() {
    var sh = ensureSheet_(SH.SET, HEAD.SET, false);
    var vals = sh.getLastRow() >= 2 ? sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues() : [];
    var rowMap = {};
    for (var i = 0; i < vals.length; i++) rowMap[String(vals[i][0] || '').trim()] = i + 2;

    for (var k in patch) {
      if (!allowed[k]) continue;
      var val = allowed[k](patch[k]);
      if (rowMap[k]) sh.getRange(rowMap[k], 2).setValue(val);
      else sh.getRange(sh.getLastRow() + 1, 1, 1, 2).setValues([[k, val]]);
    }
    invalidateSubj_();
    return { ok: true };
  });
}

/* ==================== WEB APP ENTRY POINTS ==================== */

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle(getSetting_('app_title') || 'أكاديمية ابن مسعود')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover');
}

var API_WHITELIST = {
  login: login,
  teacherLogin: teacherLogin,
  boot: boot,
  poll: poll,
  saveProgress: saveProgress,
  startExam: startExam,
  submitExam: submitExam,
  getMessages: getMessages,
  postMessage: postMessage,
  getMedia: getMedia,
  markRead: markRead,
  hideMessage: hideMessage,
  getTeacherDashboard: getTeacherDashboard,
  addStudent: addStudent,
  addStudents: addStudents,
  updateStudent: updateStudent,
  saveExam: saveExam,
  deleteExam: deleteExam,
  saveQuestion: saveQuestion,
  updateQuestion: updateQuestion,
  setLessonUnlocked: setLessonUnlocked,
  resetPreviewAttempt: resetPreviewAttempt,
  saveAttendance: saveAttendance,
  saveManualGrade: saveManualGrade,
  deleteManualGrade: deleteManualGrade,
  uploadMedia: uploadMedia,
  deleteMedia: deleteMedia,
  saveTeacher: saveTeacher,
  saveSubject: saveSubject,
  saveAssignment: saveAssignment,
  promoteClass: promoteClass,
  getPublicInfo: getPublicInfo,
  submitRegistration: submitRegistration,
  getPendingRequests: getPendingRequests,
  reviewRegistration: reviewRegistration,
  saveLesson: saveLesson,
  saveTree: saveTree,
  saveSettings: saveSettings
};

function doPost(e) {
  var out;
  try {
    var raw = e && e.postData && e.postData.contents ? String(e.postData.contents) : '';
    if (raw.length > 450 * 1024) {
      out = { ok: false, msg: 'حجم الطلب يتجاوز الحد المسموح' };
    } else {
      var body = JSON.parse(raw || '{}');
      var fn = body && typeof body.fn === 'string' ? body.fn : '';
      var args = body && Array.isArray(body.args) ? body.args : [];
      if (fn !== 'uploadMedia' && raw.length > 200 * 1024) {
        out = { ok: false, msg: 'حجم الطلب يتجاوز الحد المسموح' };
      } else if (!Object.prototype.hasOwnProperty.call(API_WHITELIST, fn)) {
        out = { ok: false, msg: 'طلب غير معروف' };
      } else {
        out = API_WHITELIST[fn].apply(null, args);
      }
    }
  } catch (err) {
    out = { ok: false, msg: 'خطأ في الخادم: ' + (err && err.message ? err.message : String(err)) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}
