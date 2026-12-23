/**
 * Safe, Pure-TypeScript Parser for turath.io v3 Text & Search Snippets
 * - Pure React JSX AST rendering only (no raw HTML injection or dynamic evaluation)
 * - Converts title spans & search <em> highlights into structured React-safe AST nodes
 * - Actively strips <script>, <style>, <iframe>, <svg>, <img> and all unknown tags
 */

export type InlineNode =
  | { kind: 'text'; text: string }
  | { kind: 'mark'; text: string };

export type AstNode =
  | { kind: 'heading'; level: 1 | 2 | 3; text: string }
  | { kind: 'paragraph'; children: InlineNode[] };

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  laquo: '«',
  raquo: '»',
  hellip: '…',
};

function decodeHtmlEntities(input: string): string {
  return input.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (full, ent: string) => {
    if (ent.startsWith('#x') || ent.startsWith('#X')) {
      const code = parseInt(ent.slice(2), 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    }
    if (ent.startsWith('#')) {
      const code = parseInt(ent.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    }
    return NAMED_ENTITIES[ent.toLowerCase()] ?? full;
  });
}

/**
 * Strips dangerous executable/embedded tags WITH their inner contents first.
 */
function stripDangerousBlocks(raw: string): string {
  return String(raw || '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, '')
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, '')
    .replace(/<object\b[^>]*>[\s\S]*?<\/object>/gi, '')
    .replace(/<embed\b[^>]*\/?>/gi, '')
    .replace(/<img\b[^>]*\/?>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');
}

/**
 * Removes any remaining unknown HTML tags cleanly while preserving safe text content.
 */
function stripAllTags(raw: string): string {
  return decodeHtmlEntities(raw.replace(/<[^>]*>/g, ''));
}

/**
 * Parses inline text with <em>...</em> or <mark>...</mark> into safe InlineNode[].
 */
export function parseTurathSnippet(raw: string): InlineNode[] {
  const safe = stripDangerousBlocks(raw)
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/\r\n?/g, '\n');

  const nodes: InlineNode[] = [];
  const markRe = /<(em|mark)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = markRe.exec(safe)) !== null) {
    if (match.index > lastIdx) {
      const before = stripAllTags(safe.slice(lastIdx, match.index));
      if (before) nodes.push({ kind: 'text', text: before });
    }
    const inner = stripAllTags(match[2] || '');
    if (inner) nodes.push({ kind: 'mark', text: inner });
    lastIdx = match.index + match[0].length;
  }

  if (lastIdx < safe.length) {
    const tail = stripAllTags(safe.slice(lastIdx));
    if (tail) nodes.push({ kind: 'text', text: tail });
  }

  return nodes.length > 0 ? nodes : [];
}

function clampHeadingLevel(rawLevel: string | undefined): 1 | 2 | 3 {
  const n = Number(rawLevel);
  if (n === 1) return 1;
  if (n === 2) return 2;
  return 3;
}

/**
 * Parses a full turath.io book page string into structured React-safe AST nodes.
 * Preserves <span data-type="title" data-level="1|2|3"> headings, <em>/<mark> highlights,
 * and natural paragraph breaks while neutralizing all other HTML.
 */
export function parseTurathText(raw: string): AstNode[] {
  if (!raw || typeof raw !== 'string') return [];

  const cleaned = stripDangerousBlocks(raw)
    .replace(/\r\n?/g, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6])>/gi, '\n');

  const TITLE_TOKEN_PREFIX = '\uE000TITLE:';
  const TITLE_TOKEN_SUFFIX = '\uE001';
  const titles: { level: 1 | 2 | 3; text: string }[] = [];

  // Extract <span ... data-type="title" ...>...</span> into isolated heading tokens
  const withTitleTokens = cleaned.replace(
    /<span\b([^>]*)>([\s\S]*?)<\/span>/gi,
    (full, attrs: string, inner: string) => {
      const isTitle = /data-type\s*=\s*["']?title["']?/i.test(attrs);
      if (!isTitle) {
        return inner;
      }
      const levelMatch = attrs.match(/data-level\s*=\s*["']?(\d+)["']?/i);
      const level = clampHeadingLevel(levelMatch?.[1]);
      const titleText = stripAllTags(inner).replace(/\s+/g, ' ').trim();
      if (!titleText) return '';
      const idx = titles.length;
      titles.push({ level, text: titleText });
      return `\n${TITLE_TOKEN_PREFIX}${idx}${TITLE_TOKEN_SUFFIX}\n`;
    }
  );

  const lines = withTitleTokens.split('\n');
  const ast: AstNode[] = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    const tokenMatch = trimmed.match(/^\uE000TITLE:(\d+)\uE001$/);
    if (tokenMatch) {
      const t = titles[Number(tokenMatch[1])];
      if (t) {
        ast.push({ kind: 'heading', level: t.level, text: t.text });
      }
      continue;
    }

    // Handle inline title token mixed inside a line
    if (trimmed.includes(TITLE_TOKEN_PREFIX)) {
      const parts = trimmed.split(/(\uE000TITLE:\d+\uE001)/g);
      for (const part of parts) {
        const pt = part.trim();
        if (!pt) continue;
        const m = pt.match(/^\uE000TITLE:(\d+)\uE001$/);
        if (m) {
          const t = titles[Number(m[1])];
          if (t) ast.push({ kind: 'heading', level: t.level, text: t.text });
        } else {
          const children = parseTurathSnippet(pt);
          if (children.length > 0 && children.some((c) => c.text.trim())) {
            ast.push({ kind: 'paragraph', children });
          }
        }
      }
      continue;
    }

    const children = parseTurathSnippet(trimmed);
    if (children.length > 0 && children.some((c) => c.text.trim())) {
      ast.push({ kind: 'paragraph', children });
    }
  }

  return ast;
}

/**
 * Independent Arabic diacritics (tashkeel) stripper for the Heritage Reader toggle.
 */
export function stripTashkeel(text: string): string {
  return String(text || '').replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g, '');
}

/**
 * Extracts a numeric turath.io book ID from either a raw ID ("108")
 * or a pasted URL ("https://app.turath.io/book/108?pg=12").
 */
export function extractTurathBookIdFromInput(input: string): string | null {
  const s = String(input || '').trim();
  if (!s) return null;
  if (/^\d{1,12}$/.test(s)) return s;
  const urlMatch = s.match(/(?:turath\.io\/(?:book|books-v3)\/|book_id=|id=)(\d{1,12})\b/i);
  return urlMatch?.[1] ?? null;
}

/**
 * Formats a verified scholarly citation ready to paste into notes, chat, or essays.
 */
export function formatVerifiedCitation({
  bookName,
  authorName,
  vol,
  pageNum,
  excerpt,
}: {
  bookName: string;
  authorName?: string;
  vol?: string | number;
  pageNum: number | string;
  excerpt: string;
}): string {
  const cleanExcerpt = stripAllTags(stripDangerousBlocks(excerpt))
    .replace(/\s+/g, ' ')
    .trim();
  const cleanBook = String(bookName || '').trim();
  const cleanAuthor = String(authorName || '').trim();
  const cleanVol = String(vol || '1').trim();
  const cleanPage = String(pageNum || '1').trim();
  const metaParts = [cleanBook];
  if (cleanAuthor) metaParts.push(cleanAuthor);
  metaParts.push(`ج ${cleanVol} / ص ${cleanPage}`);
  return `«${cleanExcerpt}» — [${metaParts.join('، ')}]`;
}

/**
 * Formats byte sizes concisely in Arabic-friendly units.
 */
export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
