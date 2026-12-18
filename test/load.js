'use strict';
/**
 * VM Loader & Test Fixture Seeder for gas/Code.gs (Section 13)
 */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createMockEnv } = require('./gas-mock');

const CODE_PATH = path.resolve(__dirname, '..', 'gas', 'Code.gs');

function loadGas(initialMs) {
  const env = createMockEnv(initialMs);
  const code = fs.readFileSync(CODE_PATH, 'utf8');
  vm.createContext(env.context);
  vm.runInContext(code, env.context, { filename: 'Code.gs' });
  return env;
}

function fixture(opts = {}) {
  const env = loadGas(opts.initialMs);
  const g = env.context;
  env.scriptProps.setProperty('TEACHER_PIN', '123456');
  g.setup();

  const ss = env.spreadsheet;
  // Seed Classes: prep, y1
  const cSh = ss.getSheetByName('الفرق');
  cSh.clear();
  cSh.appendRow(['class_id', 'الاسم', 'مفعّل']);
  cSh.appendRow(['prep', 'الفرقة التمهيدية', 'نعم']);
  cSh.appendRow(['y1', 'الفرقة الأولى', 'نعم']);

  // Seed Teachers & Supervisors
  const tSh = ss.getSheetByName('المعلمون');
  tSh.clear();
  tSh.appendRow(['teacher_id', 'الاسم', 'الهاتف', 'الرقم السري', 'الدور', 'مفعّل']);
  tSh.appendRow(['T01', 'د. محمد القاضي', '01011111111', '111111', 'teacher', 'نعم']);
  tSh.appendRow(['T02', 'د. عمر مصطفى', '01022222222', '222222', 'teacher', 'نعم']);
  tSh.appendRow(['T03', 'د. هشام فاروق', '01033333333', '333333', 'teacher', 'نعم']);
  tSh.appendRow(['T04', 'الشيخ عبيد عبدالمنعم', '01044444444', '444444', 'teacher', 'نعم']);
  tSh.appendRow(['SUPG', 'المشرف العام', '01055555555', '555555', 'general_supervisor', 'نعم']);
  tSh.appendRow(['SUPC', 'مشرف التمهيدي', '01066666666', '666666', 'class_supervisor', 'نعم']);
  tSh.appendRow(['AST1', 'مساعد الفقه', '01077777777', '777777', 'assistant', 'نعم']);

  // Seed Subjects (Section 16.5 + y1_fiqh)
  const sSh = ss.getSheetByName('المواد');
  sSh.clear();
  sSh.appendRow(['subject_id', 'الفرقة', 'الاسم', 'النوع', 'الفصل الدراسي', 'مفعّل', 'حجم المراجعة', 'هدف الإتقان', 'خطة التجريبي (JSON)', 'الاسم المختصر']);
  sSh.appendRow(['prep_fiqh', 'prep', 'الفقه الميسر', 'علمي', '1 و 2', 'نعم', 15, 0.8, '', 'الفقه']);
  sSh.appendRow(['prep_aqeedah', 'prep', 'اختصار شرح المنة في العقيدة', 'علمي', '1 و 2', 'نعم', 15, 0.8, '', 'العقيدة']);
  sSh.appendRow(['prep_qadaya', 'prep', 'قضية السلفية قواعد وأصول', 'علمي', '1 و 2', 'نعم', 15, 0.8, '', 'السلفية']);
  sSh.appendRow(['prep_tazkiyah', 'prep', 'تزكية النفوس', 'علمي', '1', 'نعم', 15, 0.8, '', 'التزكية']);
  sSh.appendRow(['prep_nawawi', 'prep', 'الأربعون النووية', 'علمي', '2', 'لا', 15, 0.8, '', 'الأربعون']);
  sSh.appendRow(['prep_tilawah', 'prep', 'تصحيح التلاوة والقرآن', 'تلاوة', '1 و 2', 'نعم', 10, 0.8, '', 'التلاوة']);
  sSh.appendRow(['y1_fiqh', 'y1', 'فقه الفرقة الأولى', 'علمي', '1 و 2', 'نعم', 15, 0.8, '', 'فقه ١']);

  // Seed Assignments
  const aSh = ss.getSheetByName('إسناد المعلمين');
  aSh.clear();
  aSh.appendRow(['teacher_id', 'class_id', 'subject_id', 'الدور']);
  aSh.appendRow(['T01', 'prep', 'prep_fiqh', 'teacher']);
  aSh.appendRow(['T01', 'prep', 'prep_qadaya', 'teacher']);
  aSh.appendRow(['T01', 'y1', 'y1_fiqh', 'teacher']);
  aSh.appendRow(['T02', 'prep', 'prep_aqeedah', 'teacher']);
  aSh.appendRow(['T03', 'prep', 'prep_tazkiyah', 'teacher']);
  aSh.appendRow(['T03', 'prep', 'prep_nawawi', 'teacher']);
  aSh.appendRow(['T04', 'prep', 'prep_tilawah', 'teacher']);
  aSh.appendRow(['SUPC', 'prep', '*', 'class_supervisor']);
  aSh.appendRow(['AST1', 'prep', 'prep_fiqh', 'assistant']);

  // Seed Settings
  const setSh = ss.getSheetByName('الإعدادات');
  setSh.appendRow(['first_seat', '6611']);
  setSh.appendRow(['app_url', 'https://ibn-masoud.github.io/app/']);
  setSh.appendRow(['guide_student_url', 'https://example.com/student-guide']);
  setSh.appendRow(['guide_teacher_url', 'https://example.com/teacher-guide']);
  if (opts.manifestUrl) setSh.appendRow(['manifest_url', opts.manifestUrl]);

  // Seed Lessons (1..4 prep_fiqh, 5..6 prep_aqeedah, 7 y1_fiqh)
  const lSh = ss.getSheetByName('الدروس');
  lSh.appendRow([1, 'الطهارة', 'prep_fiqh', 'نعم']);
  lSh.appendRow([2, 'الصلاة', 'prep_fiqh', 'نعم']);
  lSh.appendRow([3, 'الزكاة', 'prep_fiqh', 'نعم']);
  lSh.appendRow([4, 'الصيام', 'prep_fiqh', 'نعم']);
  lSh.appendRow([5, 'التوحيد', 'prep_aqeedah', 'نعم']);
  lSh.appendRow([6, 'الإيمان', 'prep_aqeedah', 'نعم']);
  lSh.appendRow([7, 'البيوع', 'y1_fiqh', 'نعم']);

  // Seed Sources
  const srcSh = ss.getSheetByName('المصادر');
  srcSh.appendRow(['FM', 'الفقه الميسر']);
  srcSh.appendRow(['F1', 'امتحان نهائي']);
  srcSh.appendRow(['Y1', 'تطبيق دوري']);

  // Seed Trees
  const trSh = ss.getSheetByName('المشجرات');
  trSh.appendRow(['T01', 'مشجرة الطهارة', JSON.stringify({ t: 'مشجرة الطهارة', p: ['المياه', 'الوضوء'] }), 'prep_fiqh', 1]);
  trSh.appendRow(['T04', 'مشجرة الصيام', JSON.stringify({ t: 'مشجرة الصيام', p: ['الأركان'] }), 'prep_fiqh', 4]);
  trSh.appendRow(['TG', 'مشجرة عامة', JSON.stringify({ t: 'مشجرة عامة', p: ['قواعد'] }), 'prep_fiqh', '']);

  // Seed Diagram Image
  const imSh = ss.getSheetByName('الصور');
  imSh.appendRow(['img1', 400, 200, 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=', '']);

  // Seed 40+ valid items covering all 8 types
  const qSh = ss.getSheetByName('الأسئلة');
  for (let i = 1; i <= 12; i++) {
    qSh.appendRow([`F-1-${String(i).padStart(2, '0')}`, (i % 2) + 1, 'صح وخطأ', `عبارة فقهية ${i}`, i % 2 === 0 ? 'صح' : 'خطأ', i % 2 === 0 ? '' : `تصويب ${i}`, i % 2 === 0 ? '' : 'خطأ١ | خطأ٢', 'شرح', 'FM F1', i <= 3 ? 'نعم' : '', 'نعم', '', 'البنك', '', 'prep_fiqh']);
  }
  for (let i = 1; i <= 8; i++) {
    qSh.appendRow([`F-2-${String(i).padStart(2, '0')}`, 2, 'اختيار', `سؤال اختيار ${i}`, 'الإجابة الصحيحة', '', 'بديل١ | بديل٢', 'شرح', 'FM F1', '', 'نعم', '', 'البنك', '', 'prep_fiqh']);
  }
  for (let i = 1; i <= 10; i++) {
    qSh.appendRow([`F-3-${String(i).padStart(2, '0')}`, 3, 'أكمل', `سؤال أكمل ${i}`, 'ص١ | ص٢', '', 'خ١ | خ٢', 'شرح', 'FM Y1', '', 'نعم', '', 'البنك', '', 'prep_fiqh']);
  }
  for (let i = 1; i <= 3; i++) {
    qSh.appendRow([`F-4-${String(i).padStart(2, '0')}`, 1, 'بطاقة', `بطاقة ${i}`, `جواب البطاقة ${i}`, '', '', 'ملاحظة', 'FM', '', 'نعم', JSON.stringify({ k: 'تعريف' }), 'البنك', '', 'prep_fiqh']);
  }
  for (let i = 1; i <= 3; i++) {
    qSh.appendRow([`F-5-${String(i).padStart(2, '0')}`, 2, 'مقارنة', `قارن ${i}`, '', '', '', '', 'FM', '', 'نعم', JSON.stringify({ h: ['أ', 'ب'], rows: [['الوجه', '١', '٢']] }), 'البنك', '', 'prep_fiqh']);
  }
  qSh.appendRow(['F-6-01', 1, 'رسم', 'حدد أجزاء الشكل', '', '', '', '', 'FM', '', 'نعم', JSON.stringify({ img: 'img1', name: 'الطهارة', name_d: ['الصلاة'], spots: [{ n: 1, x: 20, y: 30, lab: 'ماء طهور' }, { n: 2, x: 60, y: 70, lab: 'ماء نجس' }] }), 'البنك', '', 'prep_fiqh']);
  qSh.appendRow(['F-7-01', 2, 'ترتيب', 'رتب خطوات الوضوء', 'النية | غسل الوجه | غسل اليدين | مسح الرأس', '', '', 'الترتيب واجب', 'FM F1', '', 'نعم', '', 'البنك', '', 'prep_fiqh']);
  qSh.appendRow(['F-8-01', 1, 'مقالي', 'اذكر شروط الوضوء', 'الإسلام | العقل | التمييز', '', '', '', 'FM', '', 'نعم', JSON.stringify({ tree: 'T01' }), 'البنك', '', 'prep_fiqh']);
  qSh.appendRow(['A-5-01', 5, 'اختيار', 'أقسام التوحيد', 'ثلاثة', '', 'اثنان | أربعة', 'ربوبية وألوهية وأسماء وصفات', 'F1', '', 'نعم', '', 'البنك', '', 'prep_aqeedah']);
  qSh.appendRow(['Y1-7-01', 7, 'صح وخطأ', 'الربا محرم', 'صح', '', '', '', 'FM', '', 'نعم', '', 'البنك', '', 'y1_fiqh']);

  if (opts.includeInvalid) {
    qSh.appendRow(['BAD-TF', 1, 'صح وخطأ', 'عبارة خطأ بلا تصويب', 'خطأ', '', '', '', 'FM', '', 'نعم', '', 'البنك', '', 'prep_fiqh']);
    qSh.appendRow(['BAD-MCQ', 1, 'اختيار', 'اختيار ببديل واحد', 'صحيح', '', 'واحد فقط', '', 'FM', '', 'نعم', '', 'البنك', '', 'prep_fiqh']);
    qSh.appendRow(['BAD-ORD', 1, 'ترتيب', 'ترتيب بخطوة واحدة', 'خطوة وحيدة', '', '', '', 'FM', '', 'نعم', '', 'البنك', '', 'prep_fiqh']);
    qSh.appendRow(['BAD-JSON', 1, 'مقارنة', 'مقارنة JSON فاسد', '', '', '', '', 'FM', '', 'نعم', '{bad json', 'البنك', '', 'prep_fiqh']);
  }

  // Seed 6 students (5 prep incl 1 inactive & 1 no-phone, plus 1 in y1)
  const stSh = ss.getSheetByName('الطلاب');
  stSh.appendRow([6611, 'أحمد محمد علي', '4829', 'نعم', '', 0, '01012345678', new Date(), 'الملف', 0, 0, 'prep']);
  stSh.appendRow([6612, 'محمود حسن إبراهيم', '5931', 'نعم', '', 0, '01112345678', new Date(), 'الملف', 0, 0, 'prep']);
  stSh.appendRow([6613, 'يوسف سعيد خالد', '7418', 'نعم', '', 0, '01212345678', new Date(), 'الملف', 0, 0, 'prep']);
  stSh.appendRow([6614, 'عمر طارق سمير', '8294', 'نعم', '', 0, '', new Date(), 'الملف', 0, 0, 'prep']); // no phone
  stSh.appendRow([6615, 'كريم وليد فؤاد', '9163', 'لا', '', 0, '01512345678', new Date(), 'الملف', 0, 0, 'prep']); // inactive
  stSh.appendRow([6616, 'بلال أحمد سالم', '3725', 'نعم', '', 0, '01098765432', new Date(), 'الملف', 0, 0, 'y1']); // y1 class

  g.invalidateActive_();
  g.invalidateSubj_();
  g.invalidateTch_();
  g.clearContentCache_();
  return env;
}

module.exports = { loadGas, fixture };
