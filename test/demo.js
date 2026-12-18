'use strict';
/**
 * Local Live Preview Server for Ibn Masoud Academy (V3.9)
 * Serves the full 1,199-question hybrid bank + realistic demo data on http://127.0.0.1:8787
 */
const fs = require('node:fs');
const path = require('node:path');
const { fixture } = require('./load');
const { startServer } = require('./server');

const ROOT = path.resolve(__dirname, '..');

async function main() {
  const env = fixture({ manifestUrl: 'content/manifest.json' });
  const g = env.context;
  const ss = env.spreadsheet;

  // Populate all 22 real lessons from content/subjects/*.json so all 1,199 questions & drip controls work live
  const fiqhDoc = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/subjects/prep_fiqh.json'), 'utf8'));
  const aqDoc = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/subjects/prep_aqeedah.json'), 'utf8'));
  const lSh = ss.getSheetByName('الدروس');
  lSh.clear();
  lSh.appendRow(['الرقم', 'الاسم', 'المادة', 'مفتوح']);
  fiqhDoc.lessons.forEach((l, i) => lSh.appendRow([l.n, l.name, 'prep_fiqh', i < 12 ? 'نعم' : 'لا']));
  aqDoc.lessons.forEach((l, i) => lSh.appendRow([l.n, l.name, 'prep_aqeedah', i < 6 ? 'نعم' : 'لا']));
  g.invalidateSubj_();

  // Seed rich demo interactions (message, manual grade, attendance, recitation log, audio/PDF, pending request, consecutive absence, leaderboard)
  const ow = g.teacherLogin('123456').token;
  const t1 = g.teacherLogin('T01', '111111').token;
  const t4 = g.teacherLogin('T04', '444444').token;
  g.saveSettings(ow, { admin_wa_phone: '01000000000', show_leaderboard: true });
  g.saveSubject(ow, { id: 'prep_fiqh', bookUrl: 'https://ia800501.us.archive.org/20/items/waq105062/105062.pdf' });
  g.saveLesson(t1, { classId: 'prep', subjectId: 'prep_fiqh', lessonN: 1, name: fiqhDoc.lessons[0].name, unlocked: true, audioUrl: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3', pdfUrl: 'https://ia800501.us.archive.org/20/items/waq105062/105062.pdf' });
  g.postMessage(t1, { to: 'all', classId: 'prep', subjectId: 'prep_fiqh', kind: 'pin', text: 'مرحبًا بكم في منصة أكاديمية ابن مسعود للعلوم الشرعية (V3.9).\nالتزموا بالمراجعة اليومية لمدة 15 دقيقة لتحقيق هدف الإتقان 80%.' });
  g.saveManualGrade(t1, { date: '2026-10-10', classId: 'prep', subjectId: 'prep_fiqh', kind: 'شفوي', title: 'اختبار كتاب الطهارة الشفوي', max: 20, scores: { '6611': { s: '19', n: 'ممتاز بارك الله فيك' }, '6612': { s: '17.5' } } });
  g.saveAttendance(t1, { date: '2026-10-03', classId: 'prep', subjectId: 'prep_fiqh', seats: [6611, 6612], note: 'محاضرة ١' });
  g.saveAttendance(t1, { date: '2026-10-10', classId: 'prep', subjectId: 'prep_fiqh', seats: [6611], excused: [6612], note: 'محاضرة الطهارة' });
  g.saveAttendance(t4, { date: '2026-10-10', classId: 'prep', subjectId: 'prep_tilawah', seats: [6611, 6612], recitation: { '6611': { p: 'سورة الملك ١-١٥', g: 'ممتاز' } } });
  g.submitRegistration({ kind: 'student', name: 'عبد الرحمن سعيد علي', phone: '01066778899', classId: 'prep', note: 'راغب في الالتحاق بالفرقة التمهيدية' });
  // Seed sample progress for leaderboard display
  const st1Tok = g.login('6611', '4829').token;
  g.saveProgress(st1Tok, { events: [], mocks: [], sum: { seen: 50, mastered: 42, overall: 86, lessons: [90], days: 8, streak: 7 }, state: JSON.stringify({ v: 2, u: '6611', it: {}, days: {}, mocks: [] }) });

  const srv = await startServer({ port: 8790, env });
  console.log('Ibn Masoud V3.9 Live Preview ready at:', srv.url);
}

main().catch(err => { console.error(err); process.exit(1); });
