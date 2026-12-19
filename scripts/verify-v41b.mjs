#!/usr/bin/env node
/**
 * Unit Checks for V4.1b Release Hardening:
 * - Compiles actual TypeScript source modules via Vite's bundled esbuild into a temp ESM bundle
 *   so every assertion runs against the exact production implementation.
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import { build } from 'esbuild';

const tmpOut = path.join(os.tmpdir(), `ims-v41b-unit-${Date.now()}.mjs`);

await build({
  stdin: {
    contents: `
      export { cairoTodayIso, normalizePhone, isValidPhone, QUESTION_TYPE_AR, QUESTION_TYPE_FROM_AR } from './src/lib/utils.ts';
      export { waNum, waLink, resolvePublicAppUrl, DEFAULT_PUBLIC_APP_URL } from './src/lib/whatsapp.ts';
      export { MAX_PDF_BYTES, validateUploadFile } from './src/lib/imageCompress.ts';
    `,
    resolveDir: process.cwd(),
    loader: 'ts',
  },
  bundle: true,
  format: 'esm',
  platform: 'node',
  define: {
    'import.meta.env.VITE_PUBLIC_APP_URL': '""',
  },
  outfile: tmpOut,
});

try {
  const mod = await import(pathToFileURL(tmpOut).href);
  let passed = 0;
  const check = (name, fn) => {
    fn();
    passed += 1;
    console.log(`PASS [${passed}]: ${name}`);
  };

  // 1) Cairo timezone rollover at 22:30 UTC == 00:30 Cairo next day
  check('cairoTodayIso at 2026-12-19T22:30:00Z -> 2026-12-20', () => {
    assert.equal(mod.cairoTodayIso(new Date('2026-12-19T22:30:00Z')), '2026-12-20');
  });
  check('cairoTodayIso at 2026-12-19T21:59:59Z -> 2026-12-19', () => {
    assert.equal(mod.cairoTodayIso(new Date('2026-12-19T21:59:59Z')), '2026-12-19');
  });

  // 2) Phone normalization & waNum across all 6 required cases
  check('phone 01012345678 -> 01012345678 / wa 201012345678', () => {
    assert.equal(mod.normalizePhone('01012345678'), '01012345678');
    assert.equal(mod.isValidPhone('01012345678'), true);
    assert.equal(mod.waNum('01012345678'), '201012345678');
  });
  check('phone +201012345678 -> 01012345678 / wa 201012345678', () => {
    assert.equal(mod.normalizePhone('+201012345678'), '01012345678');
    assert.equal(mod.isValidPhone('+201012345678'), true);
    assert.equal(mod.waNum('+201012345678'), '201012345678');
  });
  check('phone 00201012345678 -> 01012345678 / wa 201012345678', () => {
    assert.equal(mod.normalizePhone('00201012345678'), '01012345678');
    assert.equal(mod.isValidPhone('00201012345678'), true);
    assert.equal(mod.waNum('00201012345678'), '201012345678');
  });
  check('phone Arabic digits ٠١٠١٢٣٤٥٦٧٨ -> 01012345678 / wa 201012345678', () => {
    assert.equal(mod.normalizePhone('٠١٠١٢٣٤٥٦٧٨'), '01012345678');
    assert.equal(mod.isValidPhone('٠١٠١٢٣٤٥٦٧٨'), true);
    assert.equal(mod.waNum('٠١٠١٢٣٤٥٦٧٨'), '201012345678');
  });
  check('phone international +966501234567 -> +966501234567 / wa 966501234567', () => {
    assert.equal(mod.normalizePhone('+966501234567'), '+966501234567');
    assert.equal(mod.isValidPhone('+966501234567'), true);
    assert.equal(mod.waNum('+966501234567'), '966501234567');
    assert.ok(mod.waLink('+966501234567', 'سلام').startsWith('https://wa.me/966501234567?text='));
  });
  check('phone invalid cases rejected (12345, 01912345678, abc)', () => {
    for (const bad of ['12345', '01912345678', 'abc', '']) {
      assert.equal(mod.isValidPhone(bad), false, `expected invalid: ${bad}`);
      assert.equal(mod.waNum(bad), '', `expected empty waNum: ${bad}`);
    }
  });

  // 3) PDF 5 MB client validation
  check('validateUploadFile rejects 6 MB PDF with Arabic message', () => {
    assert.equal(mod.MAX_PDF_BYTES, 5 * 1024 * 1024);
    const res = mod.validateUploadFile({
      name: 'exam-scan.pdf',
      type: 'application/pdf',
      size: 6 * 1024 * 1024,
    });
    assert.equal(res.ok, false);
    assert.ok(res.error.includes('5 ميجابايت'));
  });
  check('validateUploadFile accepts 4.5 MB PDF & JPEG image', () => {
    const pdfOk = mod.validateUploadFile({
      name: 'notes.pdf',
      type: 'application/pdf',
      size: Math.floor(4.5 * 1024 * 1024),
    });
    assert.deepEqual(pdfOk, { ok: true, kind: 'pdf' });
    const imgOk = mod.validateUploadFile({
      name: 'sheet.jpg',
      type: 'image/jpeg',
      size: 1200 * 1024,
    });
    assert.deepEqual(imgOk, { ok: true, kind: 'image' });
  });

  // 4) Multi-select label & public URL resolution
  check('QUESTION_TYPE_AR.multi === اختيار متعدد & reverse map supports both', () => {
    assert.equal(mod.QUESTION_TYPE_AR.multi, 'اختيار متعدد');
    assert.equal(mod.QUESTION_TYPE_FROM_AR['اختيار متعدد'], 'multi');
    assert.equal(mod.QUESTION_TYPE_FROM_AR['أكمل'], 'multi');
  });
  check('resolvePublicAppUrl rejects localhost / 127.0.0.1 / capacitor://', () => {
    assert.equal(mod.resolvePublicAppUrl('https://localhost'), mod.DEFAULT_PUBLIC_APP_URL);
    assert.equal(mod.resolvePublicAppUrl('http://127.0.0.1:5173'), mod.DEFAULT_PUBLIC_APP_URL);
    assert.equal(mod.resolvePublicAppUrl('capacitor://localhost'), mod.DEFAULT_PUBLIC_APP_URL);
  });

  console.log(`\nALL ${passed}/${passed} V4.1b UNIT CHECKS PASSED!`);
} finally {
  fs.rmSync(tmpOut, { force: true });
}
