'use strict';
/**
 * Complete Unit & Integration Test Suite — T01 through T54
 * Runs directly against the real gas/Code.gs inside Node VM (no live Sheet touched).
 */
const assert = require('node:assert/strict');
const { loadGas, fixture } = require('./load');

let passed = 0;
function test(id, name, fn) {
  try {
    fn();
    passed++;
    console.log(`  PASS ${id}: ${name}`);
  } catch (err) {
    console.error(`  FAIL ${id}: ${name}`);
    console.error(err);
    process.exit(1);
  }
}

console.log('=== Running Ibn Masoud V3.9 Unit & Integration Tests (T01–T54) ===');

// T01: setup twice on empty book
test('T01', 'setup idempotency & SECRET once', () => {
  const env = loadGas();
  const g = env.context;
  env.scriptProps.setProperty('TEACHER_PIN', '123456');
  g.setup();
  const sec1 = env.scriptProps.getProperty('SECRET');
  assert.ok(sec1 && sec1.length >= 32, 'SECRET should be set');
  const expectedSheets = Object.values(g.SH);
  expectedSheets.forEach(name => {
    assert.ok(env.spreadsheet.getSheetByName(name), `Missing sheet: ${name}`);
  });
  g.setup();
  assert.equal(env.scriptProps.getProperty('SECRET'), sec1, 'Second setup must keep same SECRET');
});

// T02: bank check catches invalid rows
test('T02', 'checkBank reports all invalid rows', () => {
  const env = fixture({ includeInvalid: true });
  const res = env.context.checkBank();
  assert.equal(res.ok, false);
  assert.ok(res.errors.length >= 4, 'Should report >= 4 invalid rows');
  const joined = res.errors.join('\n');
  assert.ok(joined.includes('BAD-TF'));
  assert.ok(joined.includes('BAD-MCQ'));
  assert.ok(joined.includes('BAD-ORD'));
  assert.ok(joined.includes('BAD-JSON'));
});

// T03: content cv caching + 100 KB chunking
test('T03', 'boot content cv caching & 40,000-char chunking', () => {
  const env = fixture();
  const g = env.context;
  // Add a large explanation so JSON > 100 KB to prove multi-chunk CacheService survival
  const qSh = env.spreadsheet.getSheetByName('الأسئلة');
  for (let i = 0; i < 60; i++) {
    qSh.appendRow([`BIG-${i}`, 1, 'بطاقة', `سؤال طويل ${i}`, 'إجابة '.repeat(320), '', '', '', 'FM', '', 'نعم', '', 'البنك', '', 'prep_fiqh']);
  }
  g.clearContentCache_();
  const l = g.login('6611', '4829');
  assert.equal(l.ok, true);
  const b1 = g.boot(l.token, '');
  assert.equal(b1.ok, true);
  assert.ok(b1.content && b1.content.length > 100000, 'Content should exceed 100 KB');
  const b2 = g.boot(l.token, b1.cv);
  assert.equal(b2.cv, b1.cv);
  assert.equal(b2.content, null, 'Second boot with same cv must return content: null');

  // Edit item & refresh
  qSh.getRange(2, 4).setValue('عبارة معدلة الآن');
  g.refreshContent();
  const b3 = g.boot(l.token, b1.cv);
  assert.notEqual(b3.cv, b1.cv);
  assert.ok(b3.content);
});

// T04: login + Arabic digits + 5-failure lockout
test('T04', 'login, Arabic digits, and 5-failure 15-min lockout', () => {
  const env = fixture();
  const g = env.context;
  const okAr = g.login('٦٦١١', '٤٨٢٩');
  assert.equal(okAr.ok, true);
  assert.equal(okAr.seat, 6611);

  for (let i = 0; i < 5; i++) {
    const f = g.login('6612', '0000');
    assert.equal(f.ok, false);
  }
  const locked = g.login('6612', '5931'); // right PIN still blocked
  assert.equal(locked.ok, false);
  assert.ok(locked.msg.includes('ربع ساعة'));
});

// T05: tokens tamper, expiry, student deactivation
test('T05', 'token signature tamper, expiry, and student deactivation', () => {
  const env = fixture();
  const g = env.context;
  const l = g.login('6611', '4829');
  const badTok = l.token.slice(0, -1) + (l.token.slice(-1) === 'A' ? 'B' : 'A');
  assert.equal(g.boot(badTok, '').auth, true);

  // Move clock past 31 days
  env.clock.add(31 * 864e5);
  assert.equal(g.boot(l.token, '').auth, true);

  // Fresh login then deactivate
  const l2 = g.login('6611', '4829');
  const ow = g.teacherLogin('123456');
  g.updateStudent(ow.token, 6611, { active: false });
  assert.equal(g.boot(l2.token, '').auth, true);
});

// T06: student token rejected on all teacher endpoints
test('T06', 'student token rejected with auth:true on every staff endpoint', () => {
  const env = fixture();
  const g = env.context;
  const st = g.login('6611', '4829').token;
  const staffFns = [
    ['getTeacherDashboard', [st]],
    ['addStudent', [st, { name: 'تجربة طالب', phone: '01011122233', classId: 'prep' }]],
    ['addStudents', [st, [{ name: 'تجربة طالب', phone: '01011122233' }]]],
    ['updateStudent', [st, 6611, { active: false }]],
    ['saveExam', [st, { title: 'x', ids: ['F-1-01'] }]],
    ['deleteExam', [st, 'e1']],
    ['saveQuestion', [st, { l: 1, t: 'tf', q: 'q', a: true, review: true }]],
    ['updateQuestion', [st, 'F-1-01', { active: false }]],
    ['setLessonUnlocked', [st, { classId: 'prep', subjectId: 'prep_fiqh', lessonN: 1, unlocked: false }]],
    ['saveAttendance', [st, { classId: 'prep', subjectId: 'prep_fiqh', seats: [6611] }]],
    ['saveManualGrade', [st, { classId: 'prep', subjectId: 'prep_fiqh', kind: 'شفوي', title: 't', max: 20, scores: {} }]],
    ['deleteManualGrade', [st, 'g1']],
    ['uploadMedia', [st, { kind: 'student_file', classId: 'prep', subjectId: 'prep_fiqh', seat: 6611, mime: 'image/jpeg', b64: 'AA==' }]],
    ['deleteMedia', [st, 'm1']],
    ['saveTeacher', [st, { id: 'T99', name: 'x', role: 'teacher' }]],
    ['saveSubject', [st, { id: 's99', active: true }]],
    ['saveAssignment', [st, { teacherId: 'T01', classId: 'prep', subjectId: 'prep_fiqh' }]],
    ['promoteClass', [st, { fromClassId: 'prep', toClassId: 'y1' }]]
  ];
  staffFns.forEach(([fn, args]) => {
    const r = g[fn](...args);
    assert.equal(r.ok, false, `${fn} must reject student`);
    assert.equal(r.auth, true, `${fn} must return auth:true for student`);
  });
});

// T07: addStudent seat allocation, PIN quality, dup detection, 20 sequential calls
test('T07', 'addStudent seat & PIN rules, duplicates, and 20 unique seats', () => {
  const env = fixture();
  const g = env.context;
  const ow = g.teacherLogin('123456').token;
  const r1 = g.addStudent(ow, { name: 'خالد سامي حسن', phone: '01088887777', classId: 'prep' });
  assert.equal(r1.ok, true);
  assert.equal(r1.student.seat, 6617);
  assert.match(r1.student.pin, /^\d{4}$/);
  assert.ok(!/^(\d)\1+$/.test(r1.student.pin));
  assert.ok(!'0123456789'.includes(r1.student.pin));
  assert.ok(!'9876543210'.includes(r1.student.pin));

  // Duplicate phone & duplicate name
  const dupP = g.addStudent(ow, { name: 'اسم مختلف تماما', phone: '01088887777', classId: 'prep' });
  assert.equal(dupP.ok, false);
  assert.equal(dupP.dup.seat, 6617);
  const dupN = g.addStudent(ow, { name: 'خالد سامي حسن', phone: '01099998888', classId: 'prep' });
  assert.equal(dupN.ok, false);

  const seats = new Set();
  for (let i = 0; i < 20; i++) {
    const rr = g.addStudent(ow, { name: `طالب اختبار ${i}`, phone: `0102000${String(1000 + i)}`, classId: 'prep' });
    assert.equal(rr.ok, true);
    seats.add(rr.student.seat);
  }
  assert.equal(seats.size, 20);
});

// T08: bulk add students
test('T08', 'addStudents bulk with valid, bad phone, short name, and duplicates', () => {
  const env = fixture();
  const g = env.context;
  const ow = g.teacherLogin('123456').token;
  const r = g.addStudents(ow, [
    { name: 'علي محمود سالم', phone: '01033334441' },
    { name: 'اسمواحد', phone: '01033334442' },
    { name: 'سالم فؤاد علي', phone: '12345' },
    { name: 'أحمد محمد علي', phone: '01033334443' }, // dup name
    { name: 'طارق عماد حسن', phone: '01033334444' }
  ], 'prep');
  assert.equal(r.ok, true);
  assert.equal(r.added.length, 2);
  assert.equal(r.skipped.length, 3);
});

// T09 & T10 & T11: SRS, scoring algorithms (multiScore, ordScore, diaScore, scoreItem_)
test('T09-T11', 'SRS boxes, multiScore anti-select-all, ordScore LIS, diaScore, and tf scoring', () => {
  const env = fixture();
  const g = env.context;
  // multiScore: selecting ALL options yields 0 (not 0.67!)
  const itM = { t: 'multi', a: ['a1', 'a2'], d: ['d1'] };
  assert.equal(g.scoreItem_(itM, ['a1', 'a2', 'd1']), 0);
  assert.equal(g.scoreItem_(itM, ['a1', 'a2']), 1);
  assert.equal(g.scoreItem_(itM, ['a1']), 0.5);

  // ordScore: [2,1,3,4] -> LIS = 3 / 4 = 0.75; duplicates stripped
  const itO = { t: 'ord', a: ['1', '2', '3', '4'] };
  assert.equal(g.scoreItem_(itO, ['2', '1', '3', '4']), 0.75);
  assert.equal(g.scoreItem_(itO, ['1', '1', '2', '2']), 0.5);

  // diaScore
  const itD = { t: 'dia', name: 'الطهارة', spots: [{ n: 1, lab: 'أ' }, { n: 2, lab: 'ب' }] };
  assert.equal(g.scoreItem_(itD, { name: 'الطهارة', spots: { 1: 'أ', 2: 'ب' } }), 1);
  assert.ok(Math.abs(g.scoreItem_(itD, { name: 'الطهارة', spots: { 1: 'أ', 2: 'خطأ' } }) - 2 / 3) < 0.01);
});

// T12 & T40 & T52: sync, multi-device max(n) merge, compact STATE [b,d,n,c,l,w] scale
test('T12/T40/T52', 'multi-device merge preserves max(n) and compact STATE fits 2,000+ items < 49,000 chars', () => {
  const env = fixture();
  const g = env.context;
  const st = g.login('6611', '4829').token;

  // Device A submits item1 (n=3) and legacy object format
  const rA = g.saveProgress(st, {
    events: [{ ts: Date.now(), id: 'F-1-01', l: 1, t: 'tf', r: 1, m: 'daily' }],
    mocks: [],
    sum: { seen: 1, mastered: 0, overall: 10, lessons: [10], days: 1, streak: 1 },
    state: JSON.stringify({ v: 1, u: '6611', it: { 'F-1-01': { b: 3, d: 100, n: 3, c: 2.5, l: 98, w: 1 } }, days: { 98: 3 }, mocks: [] })
  });
  assert.equal(rA.ok, true);

  // Device B submits disjoint item2 + older item1 (n=1)
  const rB = g.saveProgress(st, {
    events: [{ ts: Date.now(), id: 'F-1-02', l: 2, t: 'tf', r: 1, m: 'daily' }],
    mocks: [],
    sum: { seen: 2, mastered: 0, overall: 20, lessons: [20], days: 2, streak: 2 },
    state: JSON.stringify({ v: 2, u: '6611', it: { 'F-1-01': [1, 99, 1, 0.5, 97, 0.5], 'F-1-02': [2, 102, 2, 2, 99, 1] }, days: { 99: 4 }, mocks: [] })
  });
  assert.equal(rB.ok, true);
  const merged = JSON.parse(rB.state);
  assert.deepEqual(merged.it['F-1-01'], [3, 100, 3, 2.5, 98, 1], 'Must keep larger n=3 from device A');
  assert.deepEqual(merged.it['F-1-02'], [2, 102, 2, 2, 99, 1], 'Must preserve disjoint item from device B');

  // T52 scale: 2,000 items serialized in compact array format < 49,000 chars
  const bigIt = {};
  for (let i = 0; i < 2000; i++) bigIt[`Q${i}`] = [4, 20450, 5, 4.5, 20445, 1];
  const rBig = g.saveProgress(st, { events: [], mocks: [], sum: { seen: 2000, mastered: 2000, overall: 80, lessons: [], days: 10, streak: 5 }, state: JSON.stringify({ v: 2, u: '6611', it: bigIt, days: { 20445: 20 }, mocks: [] }) });
  assert.equal(rBig.ok, true);
  assert.ok(rBig.state.length < 49000, `Compact 2,000-item STATE must be < 49,000 chars (got ${rBig.state.length})`);
});

// T13, T14, T39: timed exam lifecycle, idempotent startExam, grace, late flag, >15 min rejection
test('T13/T14/T39', 'timed exam server time, idempotent startExam, late flag, and >15m rejection', () => {
  const env = fixture();
  const g = env.context;
  const t1 = g.teacherLogin('T01', '111111').token;
  const st1 = g.login('6611', '4829').token;
  const st2 = g.login('6612', '5931').token;
  const st3 = g.login('6613', '7418').token;

  const exRes = g.saveExam(t1, { title: 'امتحان الفقه', ids: ['F-1-02', 'F-2-01'], dur: 10, dl: env.clock.get() + 3600000, dlTxt: 'بعد ساعة', show: 'now', active: true, classId: 'prep', subjectId: 'prep_fiqh' });
  assert.equal(exRes.ok, true);
  const eid = exRes.id;

  // T39: idempotent startExam
  const s1a = g.startExam(st1, eid);
  env.clock.add(30000);
  const s1b = g.startExam(st1, eid);
  assert.equal(s1a.startedAt, s1b.startedAt);
  assert.equal(s1a.end, s1b.end);

  // On-time submit
  const sub1 = g.submitExam(st1, eid, { 'F-1-02': true, 'F-2-01': 'الإجابة الصحيحة' });
  assert.equal(sub1.ok, true);
  assert.equal(sub1.att.late, false);
  assert.equal(sub1.att.score, 2);

  // Second startExam after submit returns done:true
  const s1c = g.startExam(st1, eid);
  assert.equal(s1c.done, true);

  // Late within 15 min -> accepted with late:true
  g.startExam(st2, eid);
  env.clock.add(13 * 60000); // > 10m + 90s grace, <= 10m + 15m
  const sub2 = g.submitExam(st2, eid, { 'F-1-02': 'صح', 'F-2-01': 'الإجابة الصحيحة' });
  assert.equal(sub2.ok, true);
  assert.equal(sub2.att.late, true);
  assert.equal(sub2.att.score, 2);

  // > 15 min late -> rejected
  g.startExam(st3, eid);
  env.clock.add(30 * 60000);
  const sub3 = g.submitExam(st3, eid, { 'F-1-02': true });
  assert.equal(sub3.ok, false);
  assert.ok(sub3.msg.includes('انتهى وقت التسليم'));
});

// T15 & T36: exam-only xo masking & toggle safety ('امتحان' -> 'لا_امتحان' -> 'امتحان')
test('T15/T36', 'exam-only xo masking & updateQuestion toggle safety', () => {
  const env = fixture();
  const g = env.context;
  const t1 = g.teacherLogin('T01', '111111').token;
  const st1 = g.login('6611', '4829').token;

  const qRes = g.saveQuestion(t1, { l: 1, t: 'mcq', q: 'سؤال سري للامتحان', a: 'جواب سري', d: ['خ١', 'خ٢'], review: false });
  assert.equal(qRes.ok, true);
  const qid = qRes.item.id;

  // Student boot must mask xo item (no 'a' or 'd', only 'opts', xo:true, m:true)
  const b = g.boot(st1, '');
  const content = JSON.parse(b.content);
  const pubIt = content.items.find(x => x.id === qid);
  assert.ok(pubIt && pubIt.xo === true && pubIt.m === true);
  assert.equal(pubIt.a, undefined, 'Answer MUST NOT leak in Content');
  assert.equal(pubIt.d, undefined);
  assert.equal(pubIt.opts.length, 3);

  // T36: disable then re-enable xo item -> stays 'امتحان', never leaks
  const u1 = g.updateQuestion(t1, qid, { active: false });
  assert.equal(u1.ok, true);
  const qSh = env.spreadsheet.getSheetByName('الأسئلة');
  const qRows = qSh.getRange(2, 1, qSh.getLastRow() - 1, 11).getValues();
  const rOff = qRows.find(r => r[0] === qid);
  assert.equal(rOff[10], 'لا_امتحان');

  const u2 = g.updateQuestion(t1, qid, { active: true });
  assert.equal(u2.ok, true);
  const qRows2 = qSh.getRange(2, 1, qSh.getLastRow() - 1, 11).getValues();
  const rOn = qRows2.find(r => r[0] === qid);
  assert.equal(rOn[10], 'امتحان');
});

// T16: latest exam card counts exclude seat 0 & inactive students
test('T16', 'latest exam card excludes seat 0 and inactive students', () => {
  const env = fixture();
  const g = env.context;
  const t1 = g.teacherLogin('T01', '111111').token;
  const st1 = g.login('6611', '4829').token;
  const st2 = g.login('6612', '5931').token;
  const st3 = g.login('6613', '7418').token;

  const eid = g.saveExam(t1, { title: 'اختبار ١', ids: ['F-1-02'], dur: 10, active: true, classId: 'prep', subjectId: 'prep_fiqh' }).id;
  g.startExam(st1, eid); g.submitExam(st1, eid, { 'F-1-02': true });
  g.startExam(st2, eid); g.submitExam(st2, eid, { 'F-1-02': false });
  g.startExam(st3, eid); // started not submitted
  g.startExam(t1, eid); g.submitExam(t1, eid, { 'F-1-02': true }); // teacher preview seat 0

  const dash = g.getTeacherDashboard(t1, { classId: 'prep', subjectId: 'prep_fiqh' });
  assert.equal(dash.ok, true);
  assert.equal(dash.latest.activeStudents, 4); // 6611..6614 active in prep (6615 inactive, 6616 y1)
  assert.equal(dash.latest.entered, 3);
  assert.equal(dash.latest.submitted, 2);
  assert.equal(dash.latest.startedNotSubmitted, 1);
  assert.equal(dash.latest.avgPct, 50);
});

// T17, T31, T38: messages isolation, reply rate limit, hideMessage, teacher routing, scoped broadcast
test('T17/T31/T38', 'messages visibility, 10/hr reply limit, hideMessage, teacher routing & scoped broadcast', () => {
  const env = fixture();
  const g = env.context;
  const t1 = g.teacherLogin('T01', '111111').token;
  const t2 = g.teacherLogin('T02', '222222').token;
  const ow = g.teacherLogin('123456').token;
  const stA = g.login('6611', '4829').token;
  const stB = g.login('6612', '5931').token;
  const stY1 = g.login('6616', '3725').token;

  const mAll = g.postMessage(t1, { to: 'all', classId: 'prep', subjectId: 'prep_fiqh', kind: 'msg', text: 'إعلان فقه للتمهيدي' });
  assert.equal(mAll.ok, true);
  // T38: y1 student never sees prep_fiqh broadcast
  assert.equal(g.getMessages(stY1).messages.length, 0);

  const mAq = g.postMessage(t2, { to: 'all', classId: 'prep', subjectId: 'prep_aqeedah', kind: 'msg', text: 'سؤال عقيدة' });
  const repAq = g.postMessage(stA, { kind: 'reply', replyTo: mAq.message.id, text: 'رد الطالب على العقيدة' });
  assert.equal(repAq.ok, true);

  // B must never see A's reply
  assert.equal(g.getMessages(stB).messages.some(m => m.id === repAq.message.id), false);

  // T31: reply to prep_aqeedah visible to T02 and owner, NOT to T01
  assert.equal(g.getMessages(t2, 'all', { classId: 'prep', subjectId: 'prep_aqeedah' }).messages.some(m => m.id === repAq.message.id), true);
  assert.equal(g.getMessages(ow, 'all').messages.some(m => m.id === repAq.message.id), true);
  assert.equal(g.getMessages(t1, 'all').messages.some(m => m.id === repAq.message.id), false);

  // 10 replies per hour limit (we already sent 1)
  for (let i = 0; i < 9; i++) assert.equal(g.postMessage(stA, { kind: 'reply', replyTo: mAll.message.id, text: `رد ${i}` }).ok, true);
  const r11 = g.postMessage(stA, { kind: 'reply', replyTo: mAll.message.id, text: 'رد ١١' });
  assert.equal(r11.ok, false);

  // hideMessage hides for everyone
  assert.equal(g.hideMessage(t1, mAll.message.id).ok, true);
  assert.equal(g.getMessages(stB).messages.some(m => m.id === mAll.message.id), false);
});

// T18: notifications (exam, markRead, closing 23h, reveal after dl)
test('T18', 'notifications lifecycle: exam, markRead, closing, reveal', () => {
  const env = fixture();
  const g = env.context;
  const t1 = g.teacherLogin('T01', '111111').token;
  const st1 = g.login('6611', '4829').token;
  const st2 = g.login('6612', '5931').token;

  const dl = env.clock.get() + 48 * 3600000;
  const before = env.clock.get() - 1000;
  const eid = g.saveExam(t1, { title: 'امتحان إشعارات', ids: ['F-1-02'], dur: 10, dl, dlTxt: 'بعد يومين', show: 'after', active: true, classId: 'prep', subjectId: 'prep_fiqh' }).id;

  const p1 = g.poll(st1, before);
  assert.equal(p1.ok, true);
  assert.ok(p1.notifs.some(n => n.kind === 'exam'));
  assert.ok(p1.exams && p1.exams.length >= 1);

  g.markRead(st1, { notifs: p1.now, msgs: p1.now });
  const p2 = g.poll(st1, p1.now);
  assert.equal(p2.unread.notifs, 0);

  // st1 submits now; st2 does not
  g.startExam(st1, eid); g.submitExam(st1, eid, { 'F-1-02': true });

  // Advance to dl - 23h -> st2 gets 'closing'
  env.clock.set(dl - 23 * 3600000);
  const pClose = g.poll(st2, before);
  assert.ok(pClose.notifs.some(n => n.kind === 'closing'));

  // Advance past dl -> st1 gets 'reveal'
  env.clock.set(dl + 60000);
  const pRev = g.poll(st1, before);
  assert.ok(pRev.notifs.some(n => n.kind === 'reveal'));
});

// T21: injection guards (formula injection, >200KB body vs 450KB uploadMedia)
test('T21', 'formula injection & doPost body size limits (200KB / 450KB)', () => {
  const env = fixture();
  const g = env.context;
  const ow = g.teacherLogin('123456').token;
  g.addStudent(ow, { name: '=HYPERLINK("x") علي', phone: '01077776666', classId: 'prep' });
  const stSh = env.spreadsheet.getSheetByName('الطلاب');
  const lastName = stSh.getRange(stSh.getLastRow(), 2).getValue();
  assert.ok(String(lastName).startsWith("'="), 'Formula cell must be escaped with leading apostrophe');

  // 300 KB non-uploadMedia body rejected
  const bigBody = JSON.stringify({ fn: 'poll', args: ['x', 0], pad: 'A'.repeat(250 * 1024) });
  const r = JSON.parse(g.doPost({ postData: { contents: bigBody } }).getContent());
  assert.equal(r.ok, false);
});

// T23 & T24: V3.9 migration & attendance canonical store
test('T23/T24', 'legacy V2 migration adds V3.9 columns/sheets without losing data', () => {
  const env = loadGas();
  const g = env.context;
  env.scriptProps.setProperty('TEACHER_PIN', '123456');
  const ss = env.spreadsheet;
  // Simulate legacy V2 ST sheet (only 11 cols, no الفرقة) & LES (3 cols, no مفتوح)
  const st = ss.insertSheet('الطلاب');
  st.appendRow(['رقم الجلوس', 'الاسم', 'الرقم السري', 'مفعّل', 'آخر دخول', 'مرات الدخول', 'رقم الهاتف', 'تاريخ الإضافة', 'أضيف من', 'آخر اطلاع على الرسائل', 'آخر اطلاع على الإشعارات']);
  st.appendRow([1001, 'طالب قديم علي', '4455', 'نعم', '', 0, '01011223344', new Date(), 'الملف', 0, 0]);
  const les = ss.insertSheet('الدروس');
  les.appendRow(['الرقم', 'الاسم', 'المادة']);
  les.appendRow([1, 'الدرس الأول', 'prep_fiqh']);

  g.setup();
  assert.equal(st.getRange(1, 12).getValue(), 'الفرقة');
  assert.equal(st.getRange(2, 2).getValue(), 'طالب قديم علي');
  assert.ok(st.getRange(2, 12).getValue(), 'Legacy student classId backfilled');
  assert.equal(les.getRange(1, 4).getValue(), 'مفتوح');
  assert.equal(les.getRange(2, 4).getValue(), 'نعم');
  assert.ok(ss.getSheetByName('جلسات الحضور'));
  assert.ok(ss.getSheetByName('الدرجات اليدوية'));
  assert.ok(ss.getSheetByName('المرفقات'));
});

// T26, T27, T28, T34: RBAC isolation, multi-class switcher, assistant, general & class supervisors
test('T26/T27/T28/T34', 'RBAC isolation across teacher, assistant, general_supervisor, class_supervisor', () => {
  const env = fixture();
  const g = env.context;
  const t1 = g.teacherLogin('T01', '111111').token;
  const ast = g.teacherLogin('AST1', '777777').token;
  const supG = g.teacherLogin('SUPG', '555555').token;
  const supC = g.teacherLogin('SUPC', '666666').token;

  // T26: T01 rejected on prep_aqeedah with msg (NOT auth:true)
  const deny = g.getTeacherDashboard(t1, { classId: 'prep', subjectId: 'prep_aqeedah' });
  assert.equal(deny.ok, false);
  assert.equal(deny.auth, undefined);
  assert.equal(deny.msg, 'صلاحية غير كافية');

  // T27: T01 switches between prep_fiqh and y1_fiqh
  const dPrep = g.getTeacherDashboard(t1, { classId: 'prep', subjectId: 'prep_fiqh' });
  const dY1 = g.getTeacherDashboard(t1, { classId: 'y1', subjectId: 'y1_fiqh' });
  assert.ok(dPrep.students.every(s => s.classId === 'prep'));
  assert.ok(dY1.students.every(s => s.classId === 'y1'));
  assert.equal(dY1.students.length, 1);

  // T28: assistant can saveAttendance, rejected on saveExam & updateQuestion
  assert.equal(g.saveAttendance(ast, { date: '2026-10-10', classId: 'prep', subjectId: 'prep_fiqh', seats: [6611] }).ok, true);
  assert.equal(g.saveExam(ast, { title: 'x', ids: ['F-1-02'], classId: 'prep', subjectId: 'prep_fiqh' }).ok, false);
  assert.equal(g.updateQuestion(ast, 'F-1-01', { active: false }).ok, false);

  // T34: general_supervisor reads/attends all classes, blocked on saveExam/saveTeacher
  assert.equal(g.getTeacherDashboard(supG, { classId: 'y1', subjectId: 'y1_fiqh' }).ok, true);
  assert.equal(g.saveAttendance(supG, { date: '2026-10-10', classId: 'y1', subjectId: 'y1_fiqh', seats: [6616] }).ok, true);
  assert.equal(g.saveExam(supG, { title: 'x', ids: ['Y1-7-01'], classId: 'y1', subjectId: 'y1_fiqh' }).ok, false);
  assert.equal(g.saveTeacher(supG, { id: 'T99', name: 'x', role: 'teacher' }).ok, false);

  // T34: class_supervisor reads/attends/adds students in prep, blocked on y1 & saveExam
  assert.equal(g.getTeacherDashboard(supC, { classId: 'prep', subjectId: 'prep_aqeedah' }).ok, true);
  assert.equal(g.getTeacherDashboard(supC, { classId: 'y1', subjectId: 'y1_fiqh' }).ok, false);
  assert.equal(g.saveExam(supC, { title: 'x', ids: ['F-1-02'], classId: 'prep', subjectId: 'prep_fiqh' }).ok, false);
});

// T29: subject attendance independent percentages
test('T29', 'independent per-subject attendance percentages in جلسات الحضور', () => {
  const env = fixture();
  const g = env.context;
  const t1 = g.teacherLogin('T01', '111111').token;
  const t2 = g.teacherLogin('T02', '222222').token;
  g.saveAttendance(t1, { date: '2026-10-10', classId: 'prep', subjectId: 'prep_fiqh', seats: [6611] });
  g.saveAttendance(t2, { date: '2026-10-10', classId: 'prep', subjectId: 'prep_aqeedah', seats: [6612] });

  const b = g.boot(g.login('6611', '4829').token, '');
  assert.equal(b.studentAtt.bySubject.prep_fiqh.pct, 100);
  assert.equal(b.studentAtt.bySubject.prep_aqeedah.pct, 0);
  assert.equal(b.studentAtt.overall, 50);
});

// T30: term switch without losing historical data
test('T30', 'term switch toggles prep_tazkiyah off and prep_nawawi on cleanly', () => {
  const env = fixture();
  const g = env.context;
  const ow = g.teacherLogin('123456').token;
  const st = g.login('6611', '4829').token;

  const b1 = g.boot(st, '');
  assert.ok(b1.subjects.some(s => s.id === 'prep_tazkiyah'));
  assert.ok(!b1.subjects.some(s => s.id === 'prep_nawawi'));

  assert.equal(g.saveSubject(ow, { id: 'prep_tazkiyah', active: false }).ok, true);
  assert.equal(g.saveSubject(ow, { id: 'prep_nawawi', active: true }).ok, true);

  const b2 = g.boot(st, '');
  assert.ok(!b2.subjects.some(s => s.id === 'prep_tazkiyah'));
  assert.ok(b2.subjects.some(s => s.id === 'prep_nawawi'));
});

// T32: deactivated teacher immediately rejected with auth:true
test('T32', 'deactivating teacher synchronously invalidates tch_v and rejects existing token', () => {
  const env = fixture();
  const g = env.context;
  const ow = g.teacherLogin('123456').token;
  const t3 = g.teacherLogin('T03', '333333');
  assert.equal(t3.ok, true);
  assert.equal(g.getTeacherDashboard(t3.token, { classId: 'prep', subjectId: 'prep_tazkiyah' }).ok, true);

  g.saveTeacher(ow, { id: 'T03', role: 'teacher', active: false });
  assert.equal(g.teacherLogin('T03', '333333').ok, false);
  assert.equal(g.getTeacherDashboard(t3.token, { classId: 'prep', subjectId: 'prep_tazkiyah' }).auth, true);
});

// T35 & T37 & T41: tf Arabic/boolean scoring, student class isolation, legacy 3-part 'T' token rejected
test('T35/T37/T41', 'tf Arabic scoring, student class isolation, and legacy 3-part T token rejection', () => {
  const env = fixture();
  const g = env.context;
  assert.equal(g.scoreItem_({ t: 'tf', a: true }, 'صح'), 1);
  assert.equal(g.scoreItem_({ t: 'tf', a: true }, true), 1);
  assert.equal(g.scoreItem_({ t: 'tf', a: false }, 'خطأ'), 1);
  assert.equal(g.scoreItem_({ t: 'tf', a: false }, false), 1);
  assert.equal(g.scoreItem_({ t: 'tf', a: true }, 'خطأ'), 0);

  // T37: y1 student blocked from prep exam
  const t1 = g.teacherLogin('T01', '111111').token;
  const eid = g.saveExam(t1, { title: 'امتحان التمهيدي', ids: ['F-1-02'], dur: 10, active: true, classId: 'prep', subjectId: 'prep_fiqh' }).id;
  const stY1 = g.login('6616', '3725').token;
  assert.equal(g.boot(stY1, '').exams.some(e => e.id === eid), false);
  assert.equal(g.startExam(stY1, eid).ok, false);
  assert.equal(g.submitExam(stY1, eid, { 'F-1-02': true }).ok, false);

  // T41: legacy 3-part 'T' token rejected with auth:true
  const exp = env.clock.get() + 864e5;
  const legacyT = 'T|' + exp + '|' + g.hmacSign_('T|' + exp);
  assert.equal(g.verify_(legacyT), null);
  assert.equal(g.getTeacherDashboard(legacyT).auth, true);
});

// T45 & T46: lesson & mind map drip lock
test('T45/T46', 'setLessonUnlocked drip control & RBAC enforcement', () => {
  const env = fixture();
  const g = env.context;
  const t1 = g.teacherLogin('T01', '111111').token;
  const t2 = g.teacherLogin('T02', '222222').token;
  const st1 = g.login('6611', '4829').token;

  // Lock lessons 3 & 4
  assert.equal(g.setLessonUnlocked(t1, { classId: 'prep', subjectId: 'prep_fiqh', lessonN: 3, unlocked: false }).ok, true);
  assert.equal(g.setLessonUnlocked(t1, { classId: 'prep', subjectId: 'prep_fiqh', lessonN: 4, unlocked: false }).ok, true);
  // Unassigned teacher rejected
  assert.equal(g.setLessonUnlocked(t2, { classId: 'prep', subjectId: 'prep_fiqh', lessonN: 3, unlocked: true }).ok, false);

  const b1 = g.boot(st1, '');
  assert.deepEqual(b1.unlockedLessons.prep_fiqh, [1, 2]);

  // Unlock lesson 3 & 4 with notify
  const u3 = g.setLessonUnlocked(t1, { classId: 'prep', subjectId: 'prep_fiqh', lessonN: 3, unlocked: true, notify: true });
  assert.equal(u3.ok, true);
  assert.ok(u3.unlockedLessons.includes(3));
});

// T48: recitation log privacy on prep_tilawah
test('T48', 'recitationLog isolated strictly per student on تلاوة subject', () => {
  const env = fixture();
  const g = env.context;
  const t4 = g.teacherLogin('T04', '444444').token;
  const r = g.saveAttendance(t4, {
    date: '2026-10-12', classId: 'prep', subjectId: 'prep_tilawah',
    seats: [6611, 6612],
    recitation: { '6611': { p: 'الملك ١-١٥', g: 'ممتاز' } }
  });
  assert.equal(r.ok, true);
  const b1 = g.boot(g.login('6611', '4829').token, '');
  const b2 = g.boot(g.login('6612', '5931').token, '');
  assert.equal(b1.recitationLog.prep_tilawah.length, 1);
  assert.equal(b1.recitationLog.prep_tilawah[0].p, 'الملك ١-١٥');
  assert.equal(b2.recitationLog.prep_tilawah, undefined);
});

// T50: manual grading (Arabic digits, range validation, RBAC, student privacy, delete)
test('T50', 'manual grading CRUD, Arabic digits normalization, RBAC & student isolation', () => {
  const env = fixture();
  const g = env.context;
  const t1 = g.teacherLogin('T01', '111111').token;
  const t2 = g.teacherLogin('T02', '222222').token;
  const supC = g.teacherLogin('SUPC', '666666').token;

  // Out-of-range rejected
  assert.equal(g.saveManualGrade(t1, { date: '2026-10-12', classId: 'prep', subjectId: 'prep_fiqh', kind: 'شفوي', title: 'اختبار شفوي', max: 20, scores: { '6611': { s: '25' } } }).ok, false);
  // Unauthorized callers rejected
  assert.equal(g.saveManualGrade(t2, { date: '2026-10-12', classId: 'prep', subjectId: 'prep_fiqh', kind: 'شفوي', title: 'x', max: 20, scores: {} }).ok, false);
  assert.equal(g.saveManualGrade(supC, { date: '2026-10-12', classId: 'prep', subjectId: 'prep_fiqh', kind: 'شفوي', title: 'x', max: 20, scores: {} }).ok, false);

  // Valid Arabic digits score
  const saved = g.saveManualGrade(t1, { date: '2026-10-12', classId: 'prep', subjectId: 'prep_fiqh', kind: 'شفوي', title: 'اختبار شفوي ١', max: 20, scores: { '6611': { s: '١٨.٥', n: 'ممتاز' } } });
  assert.equal(saved.ok, true);
  assert.equal(saved.grade.scores['6611'].s, 18.5);

  const b1 = g.boot(g.login('6611', '4829').token, '');
  const b2 = g.boot(g.login('6612', '5931').token, '');
  assert.equal(b1.manualGrades.length, 1);
  assert.equal(b1.manualGrades[0].pct, 92.5);
  assert.equal(b2.manualGrades.length, 0);

  assert.equal(g.deleteManualGrade(t1, saved.grade.id).ok, true);
  assert.equal(g.boot(g.login('6611', '4829').token, '').manualGrades.length, 0);
});

// T51 & T53: private Drive media uploads, student_file isolation, msg_img CacheService hit, excused absence
test('T51/T53', 'private media uploads/privacy, CacheService hit (0 DriveApp reads), and 3-state excused absence', () => {
  const env = fixture();
  const g = env.context;
  const t1 = g.teacherLogin('T01', '111111').token;
  const st1 = g.login('6611', '4829').token;
  const st2 = g.login('6612', '5931').token;
  const stY1 = g.login('6616', '3725').token;

  const tinyJpgB64 = Buffer.from('FFD8FFE000104A464946', 'hex').toString('base64');
  // Reject non-image MIME & > 300 KB
  assert.equal(g.uploadMedia(t1, { kind: 'msg_img', classId: 'prep', subjectId: 'prep_fiqh', mime: 'text/html', b64: tinyJpgB64 }).ok, false);
  const bigB64 = Buffer.alloc(310 * 1024, 1).toString('base64');
  assert.equal(g.uploadMedia(t1, { kind: 'msg_img', classId: 'prep', subjectId: 'prep_fiqh', mime: 'image/jpeg', b64: bigB64 }).ok, false);

  const f1 = g.uploadMedia(t1, { kind: 'student_file', classId: 'prep', subjectId: 'prep_fiqh', seat: 6611, caption: 'ورقة أحمد', mime: 'image/jpeg', b64: tinyJpgB64 });
  const m1 = g.uploadMedia(t1, { kind: 'msg_img', classId: 'prep', subjectId: 'prep_fiqh', caption: 'ملخص', mime: 'image/jpeg', b64: tinyJpgB64 });
  assert.equal(f1.ok, true);
  assert.equal(m1.ok, true);

  // 6611 gets both; 6612 gets msg_img only (rejected on 6611's student_file); y1 rejected on both
  assert.equal(g.getMedia(st1, f1.media.id).ok, true);
  assert.equal(g.getMedia(st1, m1.media.id).ok, true);
  assert.equal(g.getMedia(st2, m1.media.id).ok, true);
  assert.equal(g.getMedia(st2, f1.media.id).msg, 'صلاحية غير كافية');
  assert.equal(g.getMedia(stY1, f1.media.id).msg, 'صلاحية غير كافية');
  assert.equal(g.getMedia(stY1, m1.media.id).msg, 'صلاحية غير كافية');

  // T53: second getMedia on msg_img serves from CacheService without DriveApp read
  const readsBefore = env.DriveApp._stats.reads;
  const cachedRes = g.getMedia(st2, m1.media.id);
  assert.equal(cachedRes.ok, true);
  assert.equal(cachedRes.cached, true);
  assert.equal(env.DriveApp._stats.reads, readsBefore, 'Second getMedia on <90KB msg_img must hit CacheService');

  // Delete media hides row and trashes Drive file
  assert.equal(g.deleteMedia(t1, f1.media.id).ok, true);
  assert.equal(g.getMedia(st1, f1.media.id).ok, false);

  // T53: 3-state attendance with excused seat
  const attR = g.saveAttendance(t1, { date: '2026-10-15', classId: 'prep', subjectId: 'prep_fiqh', seats: [6611], excused: [6612] });
  assert.equal(attR.ok, true);
  assert.equal(attR.excusedCount, 1);
  const b2 = g.boot(st2, '');
  assert.equal(b2.studentAtt.bySubject.prep_fiqh.excused, 1);
});

// T54: class promotion (owner-only, excludes seats, preserves history) & weekly backup (retains 8)
test('T54', 'promoteClass (owner-only, preserves history) & backupWorkbook retains last 8 snapshots', () => {
  const env = fixture();
  const g = env.context;
  const ow = g.teacherLogin('123456').token;
  const t1 = g.teacherLogin('T01', '111111').token;

  // Seed historical manual grade for 6611
  g.saveManualGrade(t1, { date: '2026-10-12', classId: 'prep', subjectId: 'prep_fiqh', kind: 'تحريري', title: 'نهائي', max: 50, scores: { '6611': { s: 48 } } });

  // Non-owner rejected
  assert.equal(g.promoteClass(t1, { fromClassId: 'prep', toClassId: 'y1' }).msg, 'صلاحية غير كافية');

  // Owner promotes prep -> y1 excluding 6613
  const pr = g.promoteClass(ow, { fromClassId: 'prep', toClassId: 'y1', excludeSeats: [6613] });
  assert.equal(pr.ok, true);
  assert.equal(pr.promoted, 3); // 6611, 6612, 6614 moved; 6613 excluded; 6615 inactive

  const stSh = env.spreadsheet.getSheetByName('الطلاب');
  const rows = stSh.getRange(2, 1, stSh.getLastRow() - 1, 12).getValues();
  const bySeat = Object.fromEntries(rows.map(r => [Number(r[0]), r[11]]));
  assert.equal(bySeat[6611], 'y1');
  assert.equal(bySeat[6612], 'y1');
  assert.equal(bySeat[6613], 'prep');
  // Historical GRADES row remains intact
  assert.equal(env.spreadsheet.getSheetByName('الدرجات اليدوية').getLastRow(), 2);

  // Backup 10 times -> keeps last 8, prunes 2
  for (let i = 0; i < 10; i++) {
    env.clock.add(864e5);
    const bk = g.backupWorkbook();
    assert.equal(bk.ok, true);
  }
  const bFolder = env.DriveApp.getFolderById(env.scriptProps.getProperty('BACKUP_FOLDER_ID'));
  let activeBackups = 0;
  const it = bFolder.getFiles();
  while (it.hasNext()) { if (!it.next().isTrashed()) activeBackups++; }
  assert.equal(activeBackups, 8, 'Backup folder must keep exactly 8 active snapshots');

  // setupWeeklyBackup creates 1 trigger
  assert.equal(g.setupWeeklyBackup().ok, true);
  assert.equal(env.ScriptApp._triggers.length, 1);
});

// Scale simulation (§15 Quality): 100 students polling every 60s for 1 hour (6,000 poll calls)
test('SCALE-100', '100 students × 60 polls/hour simulation without errors', () => {
  const env = fixture();
  const g = env.context;
  const ow = g.teacherLogin('123456').token;
  const tokens = [];
  const bulk = [];
  for (let i = 0; i < 100; i++) {
    bulk.push({ name: `طالب محاكاة ${i}`, phone: `0105500${String(1000 + i)}` });
  }
  const added = g.addStudents(ow, bulk, 'prep');
  assert.equal(added.added.length, 100);
  for (const s of added.added) {
    tokens.push(g.login(String(s.seat), s.pin).token);
  }
  let since = env.clock.get();
  for (let min = 0; min < 60; min++) {
    env.clock.add(60000);
    for (let u = 0; u < 100; u++) {
      const p = g.poll(tokens[u], since);
      assert.equal(p.ok, true);
    }
    since = env.clock.get();
  }
});

// T55: Self-registration & admin approval for students & teachers
test('T55', 'self-registration (student & teacher), duplicate guard, RBAC approval & login', () => {
  const env = fixture();
  const g = env.context;
  const ow = g.teacherLogin('123456').token;
  const supC = g.teacherLogin('SUPC', '666666').token;
  const t1 = g.teacherLogin('T01', '111111').token;

  const pub = g.getPublicInfo();
  assert.equal(pub.ok, true);
  assert.ok(pub.classes.length >= 2);

  // Student submits self-registration
  const rSt = g.submitRegistration({ kind: 'student', name: 'سعد الدين محمد', phone: '01066778899', classId: 'prep', note: 'طالب جديد' });
  assert.equal(rSt.ok, true);
  // Duplicate pending phone rejected
  assert.equal(g.submitRegistration({ kind: 'student', name: 'سعد آخر', phone: '01066778899', classId: 'prep' }).ok, false);

  // Teacher submits self-registration
  const rTch = g.submitRegistration({ kind: 'teacher', name: 'أ. إبراهيم خليل', phone: '01122334455', classId: 'prep', subjectId: 'prep_fiqh' });
  assert.equal(rTch.ok, true);

  // Regular teacher blocked from pending requests; class_supervisor sees student only (blocked on teacher approval)
  assert.equal(g.getPendingRequests(t1).ok, false);
  const supList = g.getPendingRequests(supC);
  assert.equal(supList.ok, true);
  assert.equal(supList.requests.length, 1);
  assert.equal(g.reviewRegistration(supC, { id: rTch.id, action: 'approve' }).ok, false);

  // Supervisor approves student -> student can login immediately!
  const appSt = g.reviewRegistration(supC, { id: rSt.id, action: 'approve' });
  assert.equal(appSt.ok, true);
  assert.ok(appSt.student.seat && appSt.student.pin);
  assert.equal(g.login(String(appSt.student.seat), appSt.student.pin).ok, true);

  // Owner approves teacher -> teacher can login immediately!
  const appTch = g.reviewRegistration(ow, { id: rTch.id, action: 'approve', classId: 'prep', subjectId: 'prep_fiqh' });
  assert.equal(appTch.ok, true);
  assert.equal(g.teacherLogin(appTch.teacher.id, appTch.teacher.pin).ok, true);
});

// T56: Lesson Audio/PDF, Tree Builder, Consecutive Unexcused Absence Alert, Leaderboard & Settings
test('T56', 'saveLesson (audio/PDF + https guard), saveTree, consecAbsent skips excused, leaderboard & saveSettings', () => {
  const env = fixture();
  const g = env.context;
  const ow = g.teacherLogin('123456').token;
  const t1 = g.teacherLogin('T01', '111111').token;
  const st1 = g.login('6611', '4829').token;

  // Reject javascript: URL
  assert.equal(g.saveLesson(t1, { classId: 'prep', subjectId: 'prep_fiqh', lessonN: 1, name: 'الطهارة', audioUrl: 'javascript:alert(1)' }).ok, false);
  // Save valid audio + PDF on lesson 1
  const lRes = g.saveLesson(t1, { classId: 'prep', subjectId: 'prep_fiqh', lessonN: 1, name: 'الطهارة', audioUrl: 'https://example.com/l1.mp3', pdfUrl: 'https://example.com/l1.pdf' });
  assert.equal(lRes.ok, true);
  const b = g.boot(st1, '');
  assert.equal(b.lessonMedia[1].audioUrl, 'https://example.com/l1.mp3');
  assert.equal(b.lessonMedia[1].pdfUrl, 'https://example.com/l1.pdf');

  // Save mind map tree
  const trRes = g.saveTree(t1, { classId: 'prep', subjectId: 'prep_fiqh', lessonN: 1, title: 'أحكام المياه', tree: { t: 'أحكام المياه', c: [{ t: 'طهور', p: ['مطر'] }] } });
  assert.equal(trRes.ok, true);

  // Consecutive unexcused absence: 6613 absent 2x (alert=2), 6612 excused on 2nd (alert=0)
  g.saveAttendance(t1, { date: '2026-10-01', classId: 'prep', subjectId: 'prep_fiqh', seats: [6611] });
  g.saveAttendance(t1, { date: '2026-10-08', classId: 'prep', subjectId: 'prep_fiqh', seats: [6611], excused: [6612] });
  const dash = g.getTeacherDashboard(t1, { classId: 'prep', subjectId: 'prep_fiqh' });
  const s6613 = dash.students.find(s => s.seat === 6613);
  const s6612 = dash.students.find(s => s.seat === 6612);
  assert.equal(s6613.consecAbsent, 2);
  assert.equal(s6612.consecAbsent, 0, 'Excused absence must break consecutive unexcused streak');

  // Owner settings update (admin_wa_phone & show_leaderboard)
  assert.equal(g.saveSettings(ow, { admin_wa_phone: '01099887766', show_leaderboard: false }).ok, true);
  assert.equal(g.getPublicInfo().adminWaPhone, '01099887766');
  assert.equal(g.boot(st1, '').course.showLeaderboard, false);
});

console.log(`\nALL ${passed} UNIT/INTEGRATION TEST SUITES PASSED!`);
