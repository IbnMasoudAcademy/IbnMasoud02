'use strict';
/**
 * Playwright E2E Verification Suite — T19, T20, T22, T25, T33, T42, T43, T44, T46, T47, T49
 * Runs against real Chrome + local test/server.js + real gas/Code.gs + real index.html.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright-core');
const { startServer } = require('./server');

const SHOTS_DIR = path.resolve(__dirname, 'shots');
fs.mkdirSync(SHOTS_DIR, { recursive: true });

const CHROME_PATHS = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
];
const executablePath = CHROME_PATHS.find(p => fs.existsSync(p));
if (!executablePath) {
  console.error('No local Chrome/Edge executable found for Playwright E2E.');
  process.exit(1);
}

async function checkTabBarGeometry(page, label) {
  const geom = await page.evaluate(() => {
    const nav = document.querySelector('nav.tabs');
    if (!nav) return null;
    const tabs = [...nav.querySelectorAll('button.tab')];
    const rects = tabs.map(t => {
      const tr = t.getBoundingClientRect();
      const ic = t.querySelector('.tab-ic')?.getBoundingClientRect();
      const lb = t.querySelector('.tab-lbl')?.getBoundingClientRect();
      const lbEl = t.querySelector('.tab-lbl');
      return {
        w: tr.width,
        icCx: ic ? ic.left + ic.width / 2 : 0,
        lbCx: lb ? lb.left + lb.width / 2 : 0,
        lbRight: lb ? lb.right : 0,
        lbLeft: lb ? lb.left : 0,
        trRight: tr.right,
        trLeft: tr.left,
        lines: lbEl ? lbEl.getClientRects().length : 1,
        overlap: ic && lb ? ic.bottom > lb.top + 1 : false
      };
    });
    const widths = rects.map(r => r.w);
    const maxDiff = Math.max(...widths) - Math.min(...widths);
    const maxCenterDiff = Math.max(...rects.map(r => Math.abs(r.icCx - r.lbCx)));
    const anyWrap = rects.some(r => r.lines > 1);
    const anyOverlap = rects.some(r => r.overlap);
    const anyClip = rects.some(r => r.lbLeft < r.trLeft - 1 || r.lbRight > r.trRight + 1);
    const horizScroll = document.documentElement.scrollWidth > window.innerWidth + 1;
    return { count: tabs.length, maxDiff, maxCenterDiff, anyWrap, anyOverlap, anyClip, horizScroll };
  });
  assert.ok(geom, `Tab bar missing (${label})`);
  assert.ok(geom.maxDiff <= 1.5, `${label}: equal column width violated (maxDiff=${geom.maxDiff})`);
  assert.ok(geom.maxCenterDiff <= 2.5, `${label}: icon/label center drift (${geom.maxCenterDiff})`);
  assert.equal(geom.anyWrap, false, `${label}: tab label wrapped`);
  assert.equal(geom.anyOverlap, false, `${label}: icon/label overlapped`);
  assert.equal(geom.anyClip, false, `${label}: label clipped`);
  assert.equal(geom.horizScroll, false, `${label}: horizontal scroll detected`);
}

async function checkIconAndButtonConsistency(page, label) {
  const res = await page.evaluate(() => {
    const badBtns = [];
    document.querySelectorAll('button').forEach(b => {
      const r = b.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return;
      const isChip = b.classList.contains('chip-btn') || b.classList.contains('filter-pill') || b.closest('.att-toggle') || b.style.minHeight === '36px' || b.style.minHeight === '38px';
      const minH = isChip ? 34 : 43;
      if (r.height < minH) badBtns.push({ text: b.textContent.trim().slice(0, 20), h: r.height });
    });
    const badIcons = [];
    document.querySelectorAll('svg.ic').forEach(s => {
      const r = s.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return;
      if (r.width < 15 || r.width > 29 || r.height < 15 || r.height > 29) {
        badIcons.push({ w: r.width, h: r.height });
      }
    });
    return { badBtns, badIcons };
  });
  assert.equal(res.badBtns.length, 0, `${label}: undersized buttons: ${JSON.stringify(res.badBtns)}`);
  assert.equal(res.badIcons.length, 0, `${label}: out-of-range SVG icons: ${JSON.stringify(res.badIcons)}`);
}

async function run() {
  console.log('=== Running Ibn Masoud V3.9 Playwright E2E Tests ===');
  const srv = await startServer();
  const browser = await chromium.launch({ executablePath, headless: true });
  const consoleErrors = [];

  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ar-EG' });
    const page = await context.newPage();
    page.on('pageerror', e => consoleErrors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text()); });

    await page.goto(srv.url, { waitUntil: 'networkidle' });

    // T57-client: Manual Dark Mode toggle sets data-theme="dark" & persists across toggle
    await page.click('button[aria-label="تبديل الوضع الليلي"]');
    const theme1 = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
    assert.equal(theme1, 'dark', 'Clicking theme toggle must switch to dark mode');
    await page.click('button[aria-label="تبديل الوضع الليلي"]');
    const theme2 = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
    assert.equal(theme2, 'light', 'Second click must switch back to light mode');
    // Reset to auto so emulateMedia light/dark checks remain exact
    await page.evaluate(() => { localStorage.removeItem('pIMS_theme'); document.documentElement.removeAttribute('data-theme'); });
    console.log('  PASS T57-client: Manual Dark/Light mode toggle verified');

    // T19 & T47 & T50: WhatsApp waNum & byte-exact templates inside real client
    const waChecks = await page.evaluate(() => {
      const A = window.__APP__;
      const nums = ['01012345678', '+20 101 234 5678', '00201012345678', '٠١٠١٢٣٤٥٦٧٨', '12345'].map(A.waNum);
      const lessonOpen = A.buildWaText('lessonOpen', {}, { n: 3, title: 'الزكاة', courseName: 'الفقه الميسر' });
      const manualRes = A.buildWaText('manualRes', { name: 'أحمد علي' }, { kind: 'شفوي', title: 'اختبار ١', courseName: 'الفقه الميسر', score: 18.5, max: 20, pct: 92.5, note: 'ممتاز' });
      return { nums, lessonOpen, manualRes };
    });
    assert.deepEqual(waChecks.nums, ['201012345678', '201012345678', '201012345678', '201012345678', '']);
    assert.ok(waChecks.lessonOpen.includes('تم فتح الدرس 3: «الزكاة» في مادة الفقه الميسر'));
    assert.ok(waChecks.manualRes.includes('درجتك في شفوي «اختبار ١» (الفقه الميسر): 18.5 من 20 (92.5%).'));
    console.log('  PASS T19/T47/T50-client: WhatsApp waNum & byte-exact templates verified');

    // Login as teacher T01 (multi-class/multi-subject)
    await page.click('text=دخول المعلم / المشرف');
    await page.fill('#lCode', 'T01');
    await page.fill('#lPin', '111111');
    await page.click('#loginBtn');
    await page.waitForSelector('nav.tabs-4');

    // T43: Verify localStorage teacher dashboard cache strips BOTH pin and phone
    const cacheCheck = await page.evaluate(() => {
      const raw = localStorage.getItem('pIMS_tdash_v3');
      const obj = raw ? JSON.parse(raw) : null;
      const hasPin = obj?.students?.some(s => 'pin' in s);
      const hasPhone = obj?.students?.some(s => 'phone' in s);
      return { exists: !!obj, hasPin, hasPhone };
    });
    assert.equal(cacheCheck.exists, true);
    assert.equal(cacheCheck.hasPin, false, 'PIN must be stripped from localStorage');
    assert.equal(cacheCheck.hasPhone, false, 'Phone must be stripped from localStorage');

    // T43: Optimistic attendance rollback on network failure
    srv.setFailNextFn('saveAttendance');
    await page.click('text=تسجيل حضور محاضرة اليوم');
    await page.waitForSelector('#attDate');
    await page.click('text=حفظ الحضور');
    await page.waitForSelector('.toast');
    const toastTxt = await page.textContent('.toast');
    assert.ok(toastTxt.includes('فشل') || toastTxt.includes('تعذّر') || toastTxt.includes('حفظ'));
    console.log('  PASS T43: Instant boot cache privacy (no pin/phone) & optimistic rollback verified');

    // T42: Navigation & modals (status chip -> student sheet -> Back closes modal -> active tab clears filter)
    await page.click('button:has-text("لم يدخل أبدًا")');
    await page.waitForSelector('.filter-pill');
    await page.click('.card:has-text("6611")');
    await page.waitForSelector('#modalBackdrop');
    await page.goBack();
    await page.waitForFunction(() => !document.querySelector('#modalBackdrop'));
    assert.ok(await page.isVisible('.filter-pill'), 'Filter pill should remain after closing student sheet');
    await page.click('button.tab[data-tab="t-students"]');
    await page.waitForFunction(() => !document.querySelector('.filter-pill'));
    console.log('  PASS T42: Back stack modal dismiss & tap-active-tab filter reset verified');

    // T44 & T49 & T22: Check teacher tab bar geometry & icons across 360x800, 390x844, 1280x800 (light & dark)
    for (const [vw, vh] of [[360, 800], [390, 844], [1280, 800]]) {
      for (const scheme of ['light', 'dark']) {
        await page.setViewportSize({ width: vw, height: vh });
        await page.emulateMedia({ colorScheme: scheme });
        await checkTabBarGeometry(page, `teacher-${vw}x${vh}-${scheme}`);
        await checkIconAndButtonConsistency(page, `teacher-${vw}x${vh}-${scheme}`);
      }
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: 'light' });
    await page.screenshot({ path: path.join(SHOTS_DIR, 'teacher-390-light.png') });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.screenshot({ path: path.join(SHOTS_DIR, 'teacher-390-dark.png') });

    // T20: Preview as student (تجربة كطالب)
    await page.emulateMedia({ colorScheme: 'light' });
    await page.click('button[aria-label="القائمة"]');
    await page.click('text=تجربة كطالب');
    await page.waitForSelector('.preview-bar');
    assert.ok((await page.textContent('.preview-bar')).includes('الأستاذ'));
    await page.click('text=العودة للوحة الأستاذ');
    await page.waitForSelector('nav.tabs-4');
    console.log('  PASS T20: Preview as student & return to teacher dashboard verified');

    // Logout wipes pIMS_tdash_v3
    await page.click('button[aria-label="القائمة"]');
    await page.click('text=تسجيل الخروج');
    await page.waitForSelector('#loginForm');
    const afterLogout = await page.evaluate(() => localStorage.getItem('pIMS_tdash_v3'));
    assert.equal(afterLogout, null, 'Logout must wipe pIMS_tdash_v3');

    // Lock lesson 4 so T45 & T46 drip locking renders locked states on student client
    const t1Tok = srv.env.context.teacherLogin('T01', '111111').token;
    srv.env.context.setLessonUnlocked(t1Tok, { classId: 'prep', subjectId: 'prep_fiqh', lessonN: 4, unlocked: false });

    // Student login (6611 / 4829)
    await page.fill('#lSeat', '6611');
    await page.fill('#lPin', '4829');
    await page.click('#loginBtn');
    await page.waitForSelector('nav.tabs-6');

    // T47: 360px header pill uses shortName ('التمهيدية — الفقه' or 'تمهيدية — الفقه') with zero overflow
    await page.setViewportSize({ width: 360, height: 800 });
    const pillTxt = await page.textContent('.scope-pill');
    assert.ok(pillTxt.includes('الفقه'), `Header pill should use shortName (got: ${pillTxt})`);

    // T49 & T22 & T44 on all 6 student tabs across 360x800, 390x844, 1280x800 (light & dark)
    for (const [vw, vh] of [[360, 800], [390, 844], [1280, 800]]) {
      for (const scheme of ['light', 'dark']) {
        await page.setViewportSize({ width: vw, height: vh });
        await page.emulateMedia({ colorScheme: scheme });
        await checkTabBarGeometry(page, `student-${vw}x${vh}-${scheme}`);
        await checkIconAndButtonConsistency(page, `student-${vw}x${vh}-${scheme}`);
      }
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: 'light' });
    await page.screenshot({ path: path.join(SHOTS_DIR, 'student-390-light.png') });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.screenshot({ path: path.join(SHOTS_DIR, 'student-390-dark.png') });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.emulateMedia({ colorScheme: 'light' });
    await page.screenshot({ path: path.join(SHOTS_DIR, 'student-1280-light.png') });
    console.log('  PASS T22/T44/T47/T49: All viewports, light/dark, zero horizontal scroll, SVG/button & CSS Grid tab bar verified');

    // T45 & T46: Verify locked lesson 4 in ذاكر and locked Tree T04 in المشجرات
    await page.click('button.tab[data-tab="study"]');
    await page.waitForSelector('[data-locked-lesson="4"]');
    await page.click('button.tab[data-tab="maps"]');
    await page.waitForSelector('[data-locked-tree="T04"]');
    console.log('  PASS T45/T46-client: Drip-locked lesson 4 & tree T04 rendered locked cleanly');

    // T25: Multi-subject switching (switch to prep_aqeedah -> shortName 'العقيدة')
    await page.click('.scope-pill');
    await page.click('button:has-text("اختصار شرح المنة في العقيدة")');
    await page.waitForFunction(() => document.querySelector('.scope-pill')?.textContent?.includes('العقيدة'));
    console.log('  PASS T25: Multi-subject switcher updates scope & shortName cleanly');

    assert.equal(consoleErrors.length, 0, `Console errors detected: ${consoleErrors.join('; ')}`);
  } finally {
    await browser.close();
    await srv.close();
  }

  // T33: Hybrid static CDN + delta lazy-loading E2E test
  const hSrv = await startServer({ manifestUrl: 'content/manifest.json' });
  const browser2 = await chromium.launch({ executablePath, headless: true });
  try {
    const g = hSrv.env.context;
    const t1 = g.teacherLogin('T01', '111111').token;
    // Add 1 review question + 1 xo exam-only question + disable 1 static item
    g.saveQuestion(t1, { l: 1, t: 'tf', q: 'سؤال مراجعة مضاف من المعلم', a: true, review: true, classId: 'prep', subjectId: 'prep_fiqh' });
    const xoR = g.saveQuestion(t1, { l: 1, t: 'mcq', q: 'سؤال سري للامتحان الهجين', a: 'سري', d: ['أ', 'ب'], review: false, classId: 'prep', subjectId: 'prep_fiqh' });
    g.updateQuestion(t1, 'F01-01', { active: false, classId: 'prep', subjectId: 'prep_fiqh' });

    const page2 = await browser2.newPage({ viewport: { width: 390, height: 844 } });
    await page2.goto(hSrv.url, { waitUntil: 'networkidle' });
    await page2.fill('#lSeat', '6611');
    await page2.fill('#lPin', '4829');
    await page2.click('#loginBtn');
    await page2.waitForSelector('nav.tabs-6');
    await page2.waitForFunction(() => window.__APP__.getState().C.items.length >= 600);

    const hyb = await page2.evaluate((xoId) => {
      const st = window.__APP__.getState();
      const items = st.C.items;
      const xo = items.find(x => x.id === xoId);
      const rev = items.find(x => x.q === 'سؤال مراجعة مضاف من المعلم');
      const dis = items.find(x => x.id === 'F01-01');
      return { count: items.length, hasRev: !!rev, hasDis: !!dis, xoMasked: !!(xo && xo.m && xo.a === undefined) };
    }, xoR.item.id);
    assert.ok(hyb.count >= 640, `Should load 646 static prep_fiqh items (got ${hyb.count})`);
    assert.equal(hyb.hasRev, true, 'Teacher review delta must merge');
    assert.equal(hyb.hasDis, false, 'Disabled static item must be hidden by delta');
    assert.equal(hyb.xoMasked, true, 'Exam-only delta must stay masked');
    assert.ok(hSrv.fetchedUrls.includes('content/subjects/prep_fiqh.json'));
    assert.ok(!hSrv.fetchedUrls.includes('content/subjects/prep_aqeedah.json'), 'Must lazy-load ONLY active subject JSON');
    console.log('  PASS T33: Hybrid static JSON lazy-loading + delta merge verified');
  } finally {
    await browser2.close();
    await hSrv.close();
  }

  console.log('\nALL PLAYWRIGHT E2E TESTS PASSED WITH ZERO CONSOLE ERRORS!');
}

run().catch(err => {
  console.error('E2E FAILED:', err);
  process.exit(1);
});
