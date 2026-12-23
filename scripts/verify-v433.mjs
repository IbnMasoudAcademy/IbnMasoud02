#!/usr/bin/env node
/**
 * Unit, Security, and Governance Checks for V4.3.3 Built-In Heritage Library:
 * 1) Compiles `src/lib/turathParser.ts` and `src/lib/heritageLibraryStore.ts` via esbuild
 *    and verifies AST parsing, XSS stripping, tashkeel stripping, citation formatting,
 *    URL/ID extraction, and strict 25 MB OOM hard cap.
 * 2) Audits `supabase/migrations/013_heritage_library.sql` for additive-only SQL & strict admin RLS.
 * 3) Audits `supabase/functions/library-search/index.ts` & `staff-actions/index.ts` for JWT auth,
 *    server-side `allow_free_search` enforcement, rate limiting, timeout, and RBAC.
 * 4) Grep-audits all new library files for ZERO dangerous APIs (`dangerouslySetInnerHTML`, `eval`,
 *    `new Function`, `speechSynthesis`).
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const tmpOut = path.join(os.tmpdir(), `ims-v433-unit-${Date.now()}.mjs`);

await build({
  stdin: {
    contents: `
      export {
        parseTurathText,
        parseTurathSnippet,
        stripTashkeel,
        extractTurathBookIdFromInput,
        formatVerifiedCitation,
        formatByteSize,
      } from './src/lib/turathParser.ts';
      export {
        MAX_OFFLINE_BOOK_BYTES,
        checkOfflineDownloadEligibility,
      } from './src/lib/heritageLibraryStore.ts';
    `,
    resolveDir: process.cwd(),
    loader: 'ts',
  },
  bundle: true,
  format: 'esm',
  platform: 'node',
  define: {
    'import.meta.env.VITE_SUPABASE_URL': '"https://example.supabase.co"',
    'import.meta.env.VITE_SUPABASE_ANON_KEY': '"anon-key"',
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

  // 1) Title span parsing
  check('parseTurathText converts <span data-type="title" data-level="1|2"> into heading AST nodes', () => {
    const raw =
      '<span data-type="title" data-level="1">كتاب الطهارة</span>\n<span data-type="title" data-level="2">باب المياه</span>\nالماء الطهور باق على أصل خلقته.';
    const ast = mod.parseTurathText(raw);
    assert.equal(ast.length, 3);
    assert.deepEqual(ast[0], { kind: 'heading', level: 1, text: 'كتاب الطهارة' });
    assert.deepEqual(ast[1], { kind: 'heading', level: 2, text: 'باب المياه' });
    assert.equal(ast[2].kind, 'paragraph');
    assert.equal(ast[2].children[0].text, 'الماء الطهور باق على أصل خلقته.');
  });

  // 2) Search <em> snippet parsing
  check('parseTurathSnippet converts <em> into mark InlineNodes', () => {
    const nodes = mod.parseTurathSnippet('ينوي <em>الطَّهارة</em> لرفع <em>الحدث</em> الأكبر');
    assert.deepEqual(nodes, [
      { kind: 'text', text: 'ينوي ' },
      { kind: 'mark', text: 'الطَّهارة' },
      { kind: 'text', text: ' لرفع ' },
      { kind: 'mark', text: 'الحدث' },
      { kind: 'text', text: ' الأكبر' },
    ]);
  });

  // 3) Strict XSS / HTML neutralization
  check('parseTurathText & parseTurathSnippet strip <script>, <img onerror>, <svg>, <iframe> cleanly', () => {
    const malicious =
      '<script>alert("xss1")</script><img src=x onerror="alert(2)"><svg onload="alert(3)">BADSVG</svg><iframe src="javascript:alert(4)">IFRAME</iframe>نص <em>آمن</em> تماماً';
    const ast = mod.parseTurathText(malicious);
    assert.equal(ast.length, 1);
    const flat = ast[0].children.map((c) => c.text).join('');
    assert.equal(flat, 'نص آمن تماماً');
    assert.ok(!flat.includes('alert'));
    assert.ok(!flat.includes('script'));
    assert.ok(!flat.includes('onerror'));
    assert.ok(!flat.includes('BADSVG'));
    assert.ok(!flat.includes('IFRAME'));

    const snip = mod.parseTurathSnippet(malicious).map((c) => c.text).join('');
    assert.equal(snip, 'نص آمن تماماً');
  });

  // 4) Independent tashkeel stripping
  check('stripTashkeel strips Arabic diacritics while preserving base letters', () => {
    assert.equal(mod.stripTashkeel('بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ'), 'بسم الله الرحمن الرحيم');
  });

  // 5) Verified scholarly citation formatting
  check('formatVerifiedCitation produces standard scholarly format', () => {
    const out = mod.formatVerifiedCitation({
      bookName: 'الفقه الميسر',
      authorName: 'نخبة من العلماء',
      vol: '1',
      pageNum: 42,
      excerpt: 'المياه تنقسم إلى <b>قسمين</b> طهور ونجس',
    });
    assert.equal(out, '«المياه تنقسم إلى قسمين طهور ونجس» — [الفقه الميسر، نخبة من العلماء، ج 1 / ص 42]');
  });

  // 6) Turath book ID / URL extraction
  check('extractTurathBookIdFromInput extracts numeric IDs from IDs and URLs and rejects invalid strings', () => {
    assert.equal(mod.extractTurathBookIdFromInput('108'), '108');
    assert.equal(mod.extractTurathBookIdFromInput('https://app.turath.io/book/142264?pg=12'), '142264');
    assert.equal(mod.extractTurathBookIdFromInput('https://files.turath.io/books-v3/777.json'), '777');
    assert.equal(mod.extractTurathBookIdFromInput('javascript:alert(1)'), null);
    assert.equal(mod.extractTurathBookIdFromInput('الفقه الميسر'), null);
  });

  // 7) 25 MB Hard OOM Cap
  check('checkOfflineDownloadEligibility allows <= 25 MB and strictly blocks > 25 MB', () => {
    assert.equal(mod.MAX_OFFLINE_BOOK_BYTES, 26_214_400);
    assert.deepEqual(mod.checkOfflineDownloadEligibility(26_214_400), { allowed: true });
    const blocked = mod.checkOfflineDownloadEligibility(26_214_401);
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.reason, 'too_large');
    assert.ok(blocked.msg.includes('موسوعة ضخمة'));
  });

  // 8) Migration 013 SQL Additive & Strict RLS Verification
  check('013_heritage_library.sql is additive-only with strict admin-only write RLS', () => {
    const sql = fs.readFileSync('supabase/migrations/013_heritage_library.sql', 'utf-8');
    assert.ok(!/\bDROP\s+(TABLE|COLUMN|INDEX|FUNCTION)\b/i.test(sql), 'Destructive DROP forbidden in 013');
    assert.ok(!/\bTRUNCATE\b/i.test(sql), 'TRUNCATE forbidden in 013');
    assert.ok(sql.includes('ADD COLUMN IF NOT EXISTS allow_free_search boolean NOT NULL DEFAULT true'));
    assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS public.curated_library_books'));
    assert.ok(sql.includes('UNIQUE (class_id, turath_book_id)'));
    assert.ok(sql.includes('ENABLE ROW LEVEL SECURITY'));
    assert.ok(sql.includes('USING (private.is_active_student() OR private.is_active_staff())'));
    assert.ok(sql.includes('WITH CHECK (private.is_admin())'));
    assert.ok(sql.includes('USING (private.is_admin())'));
  });

  // 9) Edge Function Governance & Security Verification
  check('library-search & staff-actions enforce JWT auth, allow_free_search, 25MB cap, and admin-only writes', () => {
    const libFn = fs.readFileSync('supabase/functions/library-search/index.ts', 'utf-8');
    assert.ok(libFn.includes('admin.auth.getUser(jwt)'));
    assert.ok(libFn.includes('allow_free_search'));
    assert.ok(libFn.includes('assertBookAllowedForStudent'));
    assert.ok(libFn.includes('AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)'));
    assert.ok(libFn.includes('MAX_OFFLINE_BYTES = 26_214_400'));
    assert.ok(libFn.includes('MAX_BATCH_PAGES = 20'));
    assert.ok(libFn.includes('checkRateLimit'));

    const staffFn = fs.readFileSync('supabase/functions/staff-actions/index.ts', 'utf-8');
    for (const act of ['upsert_curated_book', 'delete_curated_book', 'set_class_free_search']) {
      const idx = staffFn.indexOf(`action === '${act}'`);
      assert.ok(idx > 0, `Missing action ${act} in staff-actions`);
      const slice = staffFn.slice(idx, idx + 450);
      assert.ok(slice.includes('!isAdmin(ctx)'), `Action ${act} must enforce owner/general_supervisor only`);
      assert.ok(staffFn.slice(idx, idx + 2500).includes('writeAudit'), `Action ${act} must write audit_logs`);
    }
  });

  // 10) Zero forbidden dangerous APIs across all new Heritage Library files
  check('ZERO dangerouslySetInnerHTML, eval, new Function, or speechSynthesis in Heritage Library code', () => {
    const filesToAudit = [
      'src/lib/turathParser.ts',
      'src/lib/heritageLibraryStore.ts',
      'src/views/staff/HeritageLibraryAdminPanel.tsx',
      'src/views/student/HeritageLibraryView.tsx',
      'supabase/functions/library-search/index.ts',
    ];
    for (const rel of filesToAudit) {
      const src = fs.readFileSync(rel, 'utf-8');
      assert.ok(!src.includes('dangerouslySetInnerHTML'), `dangerouslySetInnerHTML found in ${rel}`);
      assert.ok(!/\beval\s*\(/.test(src), `eval( found in ${rel}`);
      assert.ok(!/\bnew\s+Function\b/.test(src), `new Function found in ${rel}`);
      assert.ok(!src.includes('speechSynthesis'), `speechSynthesis found in ${rel}`);
    }
  });

  console.log(`\nALL ${passed}/${passed} V4.3.3 HERITAGE LIBRARY CHECKS PASSED!`);
} finally {
  fs.rmSync(tmpOut, { force: true });
}
