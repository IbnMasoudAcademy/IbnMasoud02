#!/usr/bin/env node
/**
 * Safe TypeScript AST Extractor for Ibn Masoud Academy Interactive Book Packs (V4.3.2)
 *
 * SECURITY GUARANTEES:
 * - ZERO `eval()`, ZERO `new Function()`, ZERO Regex parsing of JavaScript objects.
 * - Uses the real TypeScript compiler AST (`ts.createSourceFile`) and recursively converts
 *   ONLY pure JSON data literals; immediately REJECTS any function calls, expressions,
 *   identifiers, or executable code.
 * - Converts simple HTML in `seg.x` and `intro[].html` into pure structured `RichBlock[]`
 *   data (zero raw HTML in output JSON — safe for pure React JSX rendering).
 *
 * Usage:
 *   node scripts/extract-lesson-json.mjs <input.html> <output.json> [--subject prep_fiqh] [--map u1=23,u2=24]
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

export const MAX_PACK_BYTES = 5 * 1024 * 1024; // 5 MB

export const BUILTIN_UNIT_MAPPINGS = {
  prep_qadaya: {
    u1: 23,
    u2: 24,
    u3: 25,
    u4: 26,
    u5: 27,
    u6: 28,
    u7: 29,
    u8: 30,
  },
  prep_fiqh: {
    L02: 1,
    L03: 1,
    L04: 1,
    L05: 1,
    L06: 1,
    L08: 2,
    L09: 2,
    L10: 2,
    L11: 3,
    L12: 3,
    L13: 3,
    L14: 3,
    L15: 3,
    L16: 3,
    L17: 3,
    L18: 3,
    L19: 3,
    L20: 3,
  },
};

/**
 * Extracts raw contents of all `<script>...</script>` elements without executing anything.
 */
function extractScriptBodies(html) {
  const bodies = [];
  const lower = html.toLowerCase();
  let cursor = 0;
  while (cursor < html.length) {
    const startTag = lower.indexOf('<script', cursor);
    if (startTag === -1) break;
    const tagEnd = html.indexOf('>', startTag);
    if (tagEnd === -1) break;
    const closeTag = lower.indexOf('</script>', tagEnd + 1);
    if (closeTag === -1) break;
    bodies.push(html.slice(tagEnd + 1, closeTag));
    cursor = closeTag + 9;
  }
  return bodies;
}

/**
 * Strictly converts a TypeScript AST expression node into pure JSON data.
 * Rejects any executable construct (`CallExpression`, `NewExpression`, functions, identifiers, etc.).
 */
export function astNodeToPureData(node) {
  if (!node) return null;

  if (ts.isParenthesizedExpression(node)) {
    return astNodeToPureData(node.expression);
  }
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return node.text;
  }
  if (ts.isNumericLiteral(node)) {
    return Number(node.text);
  }
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
  if (node.kind === ts.SyntaxKind.NullKeyword) return null;
  if (ts.isIdentifier(node) && node.text === 'undefined') return null;

  if (
    ts.isPrefixUnaryExpression(node) &&
    (node.operator === ts.SyntaxKind.MinusToken || node.operator === ts.SyntaxKind.PlusToken) &&
    ts.isNumericLiteral(node.operand)
  ) {
    const val = Number(node.operand.text);
    return node.operator === ts.SyntaxKind.MinusToken ? -val : val;
  }

  if (ts.isArrayLiteralExpression(node)) {
    return node.elements.map((el) => {
      if (ts.isOmittedExpression(el)) return null;
      return astNodeToPureData(el);
    });
  }

  if (ts.isObjectLiteralExpression(node)) {
    const out = {};
    for (const prop of node.properties) {
      if (!ts.isPropertyAssignment(prop)) {
        throw new Error(`Unsafe or unsupported object property kind: ${ts.SyntaxKind[prop.kind]}`);
      }
      let key = null;
      if (
        ts.isIdentifier(prop.name) ||
        ts.isStringLiteral(prop.name) ||
        ts.isNumericLiteral(prop.name)
      ) {
        key = prop.name.text;
      } else {
        throw new Error(`Computed or unsupported property key kind: ${ts.SyntaxKind[prop.name.kind]}`);
      }
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
        throw new Error(`Forbidden prototype key rejected: ${key}`);
      }
      out[key] = astNodeToPureData(prop.initializer);
    }
    return out;
  }

  throw new Error(
    `Security rejection: non-data AST node "${ts.SyntaxKind[node.kind]}" is forbidden in LESSON payload`
  );
}

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)));
}

function stripTagsPlain(raw) {
  return decodeHtmlEntities(String(raw || '').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Safely converts simple editorial HTML (`<p>`, `<ul>`, `<ol>`, `<li>`, `<b>`, `<strong>`, `<br>`)
 * inside `seg.x` or `intro[].html` into clean structured `RichBlock[]` JSON.
 * Strips/rejects any script/iframe/event handlers — emits ZERO raw HTML!
 */
export function htmlFragmentToRichBlocks(rawHtml) {
  if (!rawHtml || typeof rawHtml !== 'string') return [];
  const cleaned = rawHtml
    .replace(/<(script|style|iframe|object|embed)\b[\s\S]*?<\/\1>/gi, '')
    .trim();
  if (!cleaned) return [];

  const blocks = [];

  // Extract <ul> / <ol> list blocks and <p> / plain segments in order
  const blockPattern = /<(ul|ol)\b[^>]*>([\s\S]*?)<\/\1>|<p\b[^>]*>([\s\S]*?)<\/p>/gi;
  let lastIdx = 0;
  let match;

  const pushLeadItem = (inner) => {
    // Check leading <b>...</b> or <strong>...</strong>
    const leadMatch = /^\s*<(?:b|strong)\b[^>]*>([\s\S]*?)<\/(?:b|strong)>\s*([\s\S]*)$/i.exec(inner);
    if (leadMatch) {
      const lead = stripTagsPlain(leadMatch[1]);
      const text = stripTagsPlain(leadMatch[2]);
      if (lead || text) return { ...(lead ? { lead } : {}), text };
    }
    const text = stripTagsPlain(inner);
    return text ? { text } : null;
  };

  while ((match = blockPattern.exec(cleaned)) !== null) {
    const before = stripTagsPlain(cleaned.slice(lastIdx, match.index));
    if (before) {
      blocks.push({ kind: 'p', items: [{ text: before }] });
    }
    lastIdx = match.index + match[0].length;

    if (match[1]) {
      const liItems = [];
      const liPattern = /<li\b[^>]*>([\s\S]*?)<\/li>/gi;
      let liMatch;
      while ((liMatch = liPattern.exec(match[2])) !== null) {
        const parsed = pushLeadItem(liMatch[1]);
        if (parsed) liItems.push(parsed);
      }
      if (liItems.length > 0) {
        blocks.push({ kind: 'list', items: liItems });
      }
    } else if (match[3] !== undefined) {
      const parsed = pushLeadItem(match[3]);
      if (parsed) {
        blocks.push({ kind: 'p', items: [parsed] });
      }
    }
  }

  const tail = stripTagsPlain(cleaned.slice(lastIdx));
  if (tail) {
    blocks.push({ kind: 'p', items: [{ text: tail }] });
  }

  return blocks;
}

function inferSubjectId(rawLesson, explicitSubjectId) {
  if (explicitSubjectId) return explicitSubjectId;
  const metaId = String(rawLesson?.meta?.id || '').toLowerCase();
  if (metaId.includes('fiqh')) return 'prep_fiqh';
  if (metaId.includes('qadaya') || metaId.includes('salaf')) return 'prep_qadaya';
  return metaId.replace(/[^a-z0-9_]/gi, '_') || 'subject_pack';
}

function resolveLessonNo(unit, idx, subjectId, customMap) {
  const uid = String(unit.id || '');
  if (customMap && Number.isInteger(customMap[uid])) return customMap[uid];
  const builtin = BUILTIN_UNIT_MAPPINGS[subjectId];
  if (builtin && Number.isInteger(builtin[uid])) return builtin[uid];
  if (Number.isInteger(Number(unit.lesson_no)) && Number(unit.lesson_no) > 0) {
    return Number(unit.lesson_no);
  }
  return idx + 1;
}

function normalizeTreeNode(node) {
  if (!node || typeof node !== 'object') return { t: '' };
  const out = { t: String(node.t || '').trim() };
  if (typeof node.d === 'string' && node.d.trim()) out.d = node.d.trim();
  if (typeof node.k === 'string' && node.k.trim()) out.k = node.k.trim();
  if (Array.isArray(node.p) && node.p.length > 0) {
    out.p = node.p.map((x) => String(x || '').trim()).filter(Boolean);
  }
  if (Array.isArray(node.c) && node.c.length > 0) {
    out.c = node.c.map(normalizeTreeNode).filter((x) => x.t);
  }
  return out;
}

function normalizeParagraphBlock(p) {
  if (!Array.isArray(p) || p.length === 0) return null;
  const kind = String(p[0] || '');
  if (kind === 'br') return { kind: 'br' };
  if (kind === 'm' || kind === 's' || kind === 'h') {
    return { kind, text: String(p[1] ?? '') };
  }
  if (kind === 't') {
    return { kind: 't', treeId: String(p[1] ?? '') };
  }
  if (kind === 'v') {
    return { kind: 'v', first: String(p[1] ?? ''), second: String(p[2] ?? '') };
  }
  if (kind === 'd') {
    const chips = Array.isArray(p[2])
      ? p[2]
          .filter((c) => Array.isArray(c) && c.length >= 2)
          .map((c) => ({ label: String(c[0] ?? ''), explain: String(c[1] ?? '') }))
      : [];
    return { kind: 'd', title: String(p[1] ?? ''), chips };
  }
  if (kind === 'r' && p[1] && typeof p[1] === 'object') {
    return {
      kind: 'r',
      hadith: String(p[1].h ?? ''),
      grade: String(p[1].gr ?? ''),
      gradeText: String(p[1].grt ?? ''),
    };
  }
  return null;
}

/**
 * Main pure AST extraction + strict schema normalization entrypoint.
 */
export function extractLessonPackFromHtml(html, options = {}) {
  if (typeof html !== 'string' || !html.trim()) {
    throw new Error('Empty HTML input');
  }

  const scriptBodies = extractScriptBodies(html);
  let lessonAstNode = null;

  for (let i = 0; i < scriptBodies.length; i++) {
    const code = scriptBodies[i];
    if (!code.includes('LESSON')) continue;
    const sf = ts.createSourceFile(`inline_${i}.js`, code, ts.ScriptTarget.ES2022, true, ts.ScriptKind.JS);

    const visit = (node) => {
      if (lessonAstNode) return;
      if (
        ts.isBinaryExpression(node) &&
        node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        ts.isPropertyAccessExpression(node.left) &&
        node.left.name.text === 'LESSON'
      ) {
        lessonAstNode = node.right;
        return;
      }
      if (
        ts.isVariableDeclaration(node) &&
        ts.isIdentifier(node.name) &&
        node.name.text === 'LESSON' &&
        node.initializer
      ) {
        lessonAstNode = node.initializer;
        return;
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
    if (lessonAstNode) break;
  }

  if (!lessonAstNode) {
    throw new Error('Could not locate window.LESSON assignment in HTML scripts');
  }

  const raw = astNodeToPureData(lessonAstNode);
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.units) || raw.units.length === 0) {
    throw new Error('Invalid LESSON schema: missing non-empty units[] array');
  }

  const subjectId = inferSubjectId(raw, options.subjectId);
  const customMap = options.unitLessonMap || null;

  const units = raw.units.map((u, idx) => {
    const lessonNo = resolveLessonNo(u, idx, subjectId, customMap);
    const segs = Array.isArray(u.segs)
      ? u.segs.map((s, sIdx) => ({
          id: String(s.id || `${u.id || idx}-s${sIdx + 1}`),
          heading: String(s.h || '').trim(),
          pages: String(s.pages || '').trim(),
          blocks: Array.isArray(s.p) ? s.p.map(normalizeParagraphBlock).filter(Boolean) : [],
          footnotes: Array.isArray(s.fn) ? s.fn.map((f) => String(f || '').trim()).filter(Boolean) : [],
          simplifyBlocks: htmlFragmentToRichBlocks(s.x),
          teacherNote: typeof s.nt === 'string' && s.nt.trim() ? s.nt.trim() : undefined,
        }))
      : [];

    return {
      id: String(u.id || `u${idx + 1}`),
      lesson_no: lessonNo,
      kind: String(u.kind || '').trim(),
      title: String(u.title || '').trim(),
      pages: String(u.pages || '').trim(),
      ijmali: typeof u.ijmali === 'string' && u.ijmali.trim() ? u.ijmali.trim() : undefined,
      segs,
    };
  });

  const unitLessonLookup = new Map(units.map((u) => [u.id, u.lesson_no]));

  const intro = Array.isArray(raw.intro)
    ? raw.intro
        .map((it, idx) => ({
          id: String(it.id || `i${idx + 1}`),
          title: String(it.title || '').trim(),
          blocks: htmlFragmentToRichBlocks(it.html || it.text || ''),
        }))
        .filter((it) => it.title && it.blocks.length > 0)
    : [];

  const gharib = Array.isArray(raw.gharib)
    ? raw.gharib
        .map((g) => ({
          k: String(g.k || '').trim(),
          w: String(g.w || '').trim(),
          m: String(g.m || '').trim(),
          src: typeof g.src === 'string' ? g.src.trim() : undefined,
          unit: typeof g.unit === 'string' ? g.unit.trim() : undefined,
          lesson_no: g.unit ? unitLessonLookup.get(String(g.unit)) : undefined,
        }))
        .filter((g) => g.k && g.w && g.m)
    : [];

  const rawTermsList = Array.isArray(raw.terms?.list) ? raw.terms.list : Array.isArray(raw.terms) ? raw.terms : [];
  const terms = rawTermsList
    .map((t) => ({
      id: String(t.id || '').trim(),
      group: typeof t.g === 'string' ? t.g.trim() : undefined,
      t: String(t.t || '').trim(),
      d: String(t.d || '').trim(),
      ex: typeof t.ex === 'string' ? t.ex.trim() : undefined,
      op: typeof t.op === 'string' ? t.op.trim() : undefined,
      lesson_no: t.g ? unitLessonLookup.get(String(t.g)) : undefined,
    }))
    .filter((t) => t.id && t.t && t.d);

  const rawAlamList = Array.isArray(raw.alam?.list) ? raw.alam.list : Array.isArray(raw.alam) ? raw.alam : [];
  const alam = rawAlamList
    .map((a) => ({
      id: String(a.id || '').trim(),
      name: String(a.name || '').trim(),
      bio: String(a.bio || '').trim(),
      pages: typeof a.pages === 'string' ? a.pages.trim() : undefined,
      dabt: typeof a.dabt === 'string' ? a.dabt.trim() : undefined,
      dont: typeof a.dont === 'string' ? a.dont.trim() : undefined,
    }))
    .filter((a) => a.id && a.name && a.bio);

  const masail = Array.isArray(raw.masail)
    ? raw.masail
        .map((m, idx) => ({
          id: String(m.id || `m${idx + 1}`),
          title: String(m.title || '').trim(),
          pages: typeof m.pages === 'string' ? m.pages.trim() : undefined,
          q: String(m.q || '').trim(),
          ops: Array.isArray(m.ops)
            ? m.ops.map((op) => ({
                o: String(op.o || '').trim(),
                who: typeof op.who === 'string' ? op.who.trim() : undefined,
                dl: typeof op.dl === 'string' ? op.dl.trim() : undefined,
              }))
            : [],
          unit: typeof m.unit === 'string' ? m.unit.trim() : undefined,
          lesson_no: m.unit ? unitLessonLookup.get(String(m.unit)) : undefined,
        }))
        .filter((m) => m.title)
    : [];

  const fawaid = Array.isArray(raw.fawaid)
    ? raw.fawaid
        .map((f) => ({
          t: String(f.t || '').trim(),
          items: Array.isArray(f.items) ? f.items.map((x) => String(x || '').trim()).filter(Boolean) : [],
        }))
        .filter((f) => f.t && f.items.length > 0)
    : [];

  const trees = Array.isArray(raw.trees)
    ? raw.trees
        .map((tr, idx) => ({
          id: String(tr.id || `tr${idx + 1}`),
          unit: typeof tr.unit === 'string' ? tr.unit.trim() : undefined,
          lesson_no: tr.unit ? unitLessonLookup.get(String(tr.unit)) : undefined,
          title: String(tr.title || '').trim(),
          root: normalizeTreeNode(tr.root),
        }))
        .filter((tr) => tr.title && tr.root.t)
    : [];

  const tasmee = Array.isArray(raw.memo?.tasmee)
    ? raw.memo.tasmee
        .map((it, idx) => ({
          id: `tas-${idx + 1}`,
          title: String(it.title || '').trim(),
          text: String(it.text || '').trim(),
          unit: typeof it.unit === 'string' ? it.unit.trim() : undefined,
          lesson_no: it.unit ? unitLessonLookup.get(String(it.unit)) : undefined,
        }))
        .filter((it) => it.text)
    : [];

  const nazm = Array.isArray(raw.memo?.nazm)
    ? raw.memo.nazm
        .map((it, idx) => ({
          id: `nzm-${idx + 1}`,
          title: String(it.t || it.title || '').trim(),
          verses: Array.isArray(it.b)
            ? it.b
                .filter((pair) => Array.isArray(pair) && pair.length >= 2)
                .map((pair) => [String(pair[0] || '').trim(), String(pair[1] || '').trim()])
            : [],
          note: typeof it.k === 'string' ? it.k.trim() : undefined,
          unit: typeof it.unit === 'string' ? it.unit.trim() : undefined,
          lesson_no: it.unit ? unitLessonLookup.get(String(it.unit)) : undefined,
        }))
        .filter((it) => it.verses.length > 0)
    : [];

  const memoCards = Array.isArray(raw.memo?.cards)
    ? raw.memo.cards
        .map((c, idx) => ({
          id: `mc-${idx + 1}`,
          unit: typeof c.unit === 'string' ? c.unit.trim() : undefined,
          lesson_no: c.unit ? unitLessonLookup.get(String(c.unit)) : undefined,
          q: String(c.q || '').trim(),
          a: String(c.a || '').trim(),
        }))
        .filter((c) => c.q && c.a)
    : [];

  const pack = {
    schemaVersion: 1,
    subjectId,
    generatedAt: new Date().toISOString(),
    meta: {
      id: String(raw.meta?.id || subjectId),
      title: String(raw.meta?.title || '').trim(),
      subtitle: String(raw.meta?.subtitle || '').trim(),
      book: String(raw.meta?.book || '').trim(),
      pages: String(raw.meta?.pages || '').trim(),
      source: String(raw.meta?.source || '').trim(),
    },
    labels: {
      masail: typeof raw.labels?.masail === 'string' ? raw.labels.masail.trim() : 'المسائل',
      gharib: typeof raw.labels?.gharib === 'string' ? raw.labels.gharib.trim() : 'الغريب',
      fawaid: typeof raw.labels?.fawaid === 'string' ? raw.labels.fawaid.trim() : 'الفوائد',
    },
    intro,
    units,
    gharib,
    terms,
    alam,
    masail,
    fawaid,
    trees,
    memo: {
      tasmee,
      nazm,
      cards: memoCards,
    },
  };

  const jsonBytes = Buffer.byteLength(JSON.stringify(pack), 'utf8');
  if (jsonBytes > MAX_PACK_BYTES) {
    throw new Error(`Extracted JSON pack (${jsonBytes} bytes) exceeds 5 MB limit`);
  }

  return pack;
}

// CLI execution when invoked directly
const isMain = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (isMain) {
  const args = process.argv.slice(2);
  if (args.length < 2) {
    console.error('Usage: node scripts/extract-lesson-json.mjs <input.html> <output.json> [--subject <id>] [--map u1=23,u2=24]');
    process.exit(1);
  }
  const [inPath, outPath] = args;
  let subjectId;
  let unitLessonMap = null;
  for (let i = 2; i < args.length; i++) {
    if (args[i] === '--subject' && args[i + 1]) {
      subjectId = args[++i];
    } else if (args[i] === '--map' && args[i + 1]) {
      unitLessonMap = {};
      for (const pair of args[++i].split(',')) {
        const [k, v] = pair.split('=');
        if (k && Number.isInteger(Number(v))) unitLessonMap[k.trim()] = Number(v);
      }
    }
  }

  const html = fs.readFileSync(inPath, 'utf8');
  const pack = extractLessonPackFromHtml(html, { subjectId, unitLessonMap });
  const serialized = JSON.stringify(pack);
  fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
  fs.writeFileSync(outPath, serialized, 'utf8');
  console.log(
    `✅ Extracted ${pack.subjectId} (${pack.meta.title}): ${pack.units.length} units, ${pack.terms.length} terms, ${pack.gharib.length} gharib, ${pack.alam.length} alam, ${pack.trees.length} trees -> ${(Buffer.byteLength(serialized, 'utf8') / 1024).toFixed(1)} KB`
  );
}
