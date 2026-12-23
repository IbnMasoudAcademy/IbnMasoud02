import { useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  Eye,
  EyeOff,
  HelpCircle,
  Maximize2,
  Minimize2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { TreeNode } from '@/lib/types';
import { Button } from '@/components/ui/button';

type SemanticKind = 'ok' | 'no' | 'why' | 'ex' | 'khilaf' | null;

function detectSemanticKind(node: TreeNode): SemanticKind {
  const raw = (node.k || '').toLowerCase().trim();
  if (raw === 'ok' || raw === 'valid' || raw === 'yes') return 'ok';
  if (raw === 'no' || raw === 'invalid' || raw === 'warn') return 'no';
  if (raw === 'why' || raw === 'reason' || raw === 'dalil') return 'why';
  if (raw === 'ex' || raw === 'example') return 'ex';
  if (raw === 'khilaf' || raw === 'diff') return 'khilaf';

  const t = (node.t || '').trim();
  if (t.startsWith('لا يصح') || t.startsWith('يحرم') || t.startsWith('باطل') || t.includes('لا يجوز')) return 'no';
  if (t.startsWith('يصح') || t.startsWith('يجوز') || t.startsWith('الصحيح')) return 'ok';
  if (t.startsWith('العلّة') || t.startsWith('العلة') || t.startsWith('الدليل') || t.startsWith('السبب')) return 'why';
  if (t.startsWith('مثال') || t.startsWith('أمثلة')) return 'ex';
  if (t.startsWith('خلاف') || t.includes('الخلاف')) return 'khilaf';
  return null;
}

const SEMANTIC_STYLE: Record<Exclude<SemanticKind, null>, { border: string; tag: string; tagClass: string }> = {
  ok: {
    border: 'border-r-4 border-r-[var(--ok)]',
    tag: 'صحيح',
    tagClass: 'bg-[var(--okbg)] text-[var(--ok)]',
  },
  no: {
    border: 'border-r-4 border-r-[var(--no)]',
    tag: 'تنبيه',
    tagClass: 'bg-[var(--nobg)] text-[var(--no)]',
  },
  why: {
    border: 'border-r-4 border-r-[var(--gold)]',
    tag: 'علّة',
    tagClass: 'bg-[var(--partbg)] text-[var(--part)]',
  },
  ex: {
    border: 'border-r-4 border-r-[var(--g)]',
    tag: 'مثال',
    tagClass: 'bg-[var(--g)]/12 text-[var(--g)]',
  },
  khilaf: {
    border: 'border-r-4 border-r-amber-600',
    tag: 'خلاف',
    tagClass: 'bg-amber-500/15 text-amber-800 dark:text-amber-300',
  },
};

function NodeBranch({
  node,
  nodePath,
  depth = 0,
  forceOpen,
  recallMode,
  revealedKeys,
  onToggleReveal,
}: {
  node: TreeNode;
  nodePath: string;
  depth?: number;
  forceOpen: boolean | null;
  recallMode: boolean;
  revealedKeys: Set<string>;
  onToggleReveal: (key: string) => void;
}) {
  const [localOpen, setLocalOpen] = useState(depth < 2);
  const isOpen = forceOpen !== null ? forceOpen : localOpen;
  const hasChildren = Boolean(node.c && node.c.length > 0);
  const hasPoints = Boolean(node.p && node.p.length > 0);
  const hasDetail = Boolean(node.d && node.d.trim());
  const hasContent = hasChildren || hasPoints || hasDetail;

  const semantic = detectSemanticKind(node);
  const semanticMeta = semantic ? SEMANTIC_STYLE[semantic] : null;

  const depthColors = [
    'border-[var(--g)] bg-[var(--g)]/10 text-foreground',
    'border-[var(--gold)]/75 bg-[var(--partbg)]/55 text-foreground',
    'border-border bg-card text-foreground',
  ];
  const tone = depthColors[Math.min(depth, 2)];

  const titleKey = `${nodePath}:t`;
  const titleHidden = recallMode && depth > 0 && !revealedKeys.has(titleKey);
  const detailKey = `${nodePath}:d`;
  const detailHidden = recallMode && !revealedKeys.has(detailKey);

  return (
    <div className={depth > 0 ? 'mr-3.5 border-r-2 border-[var(--g)]/25 pr-3 mt-2' : ''}>
      <div
        className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-right transition-colors ${tone} ${
          semanticMeta ? semanticMeta.border : ''
        }`}
      >
        {titleHidden ? (
          <button
            type="button"
            onClick={() => onToggleReveal(titleKey)}
            className="flex flex-1 items-center gap-2 text-right text-xs font-bold text-[var(--g)] hover:underline cursor-pointer min-h-[32px]"
          >
            <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--g)]/15 text-[var(--g)]">
              ؟
            </span>
            <span>اضغط لاسترجاع الفرع</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => hasContent && setLocalOpen(!isOpen)}
            className={`flex flex-1 items-center gap-2 text-right min-w-0 ${
              hasContent ? 'cursor-pointer' : 'cursor-default'
            }`}
          >
            <span className={`font-heading leading-snug ${depth === 0 ? 'text-sm font-bold' : 'text-xs font-semibold'}`}>
              {node.t}
            </span>
            {semanticMeta && (
              <span className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-bold ${semanticMeta.tagClass}`}>
                {semanticMeta.tag}
              </span>
            )}
          </button>
        )}

        {hasContent && (
          <button
            type="button"
            onClick={() => setLocalOpen(!isOpen)}
            aria-label={isOpen ? 'طي الفرع' : 'فتح الفرع'}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg hover:bg-black/5 cursor-pointer"
          >
            {isOpen ? (
              <ChevronDown className="h-4 w-4 text-[var(--g)]" />
            ) : (
              <ChevronLeft className="h-4 w-4 text-muted-foreground" />
            )}
          </button>
        )}
      </div>

      {isOpen && hasContent && (
        <div className="mt-1.5 space-y-1.5">
          {hasDetail && (
            <div className="mr-3 rounded-xl bg-muted/50 px-3 py-2 text-xs leading-relaxed text-foreground">
              {detailHidden ? (
                <button
                  type="button"
                  onClick={() => onToggleReveal(detailKey)}
                  className="inline-flex items-center gap-1.5 font-bold text-[var(--g)] hover:underline cursor-pointer"
                >
                  <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--g)]/15">؟</span>
                  <span>اضغط لكشف الشرح</span>
                </button>
              ) : (
                <span>{node.d}</span>
              )}
            </div>
          )}

          {hasPoints && (
            <ul className="mr-3 space-y-1.5 rounded-xl bg-muted/50 p-2.5 text-xs leading-relaxed text-foreground">
              {node.p!.map((pt, idx) => {
                const ptKey = `${nodePath}:p:${idx}`;
                const ptHidden = recallMode && !revealedKeys.has(ptKey);
                return (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--gold)]" />
                    {ptHidden ? (
                      <button
                        type="button"
                        onClick={() => onToggleReveal(ptKey)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-card/80 border border-dashed border-[var(--g)]/40 px-2.5 py-1 text-xs font-bold text-[var(--g)] hover:bg-card cursor-pointer"
                      >
                        <span>؟</span>
                        <span>كشف النقطة</span>
                      </button>
                    ) : (
                      <span
                        onClick={() => recallMode && onToggleReveal(ptKey)}
                        className={recallMode ? 'cursor-pointer hover:opacity-80' : undefined}
                      >
                        {pt}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {node.c &&
            node.c.map((child, idx) => (
              <NodeBranch
                key={idx}
                node={child}
                nodePath={`${nodePath}.${idx}`}
                depth={depth + 1}
                forceOpen={forceOpen}
                recallMode={recallMode}
                revealedKeys={revealedKeys}
                onToggleReveal={onToggleReveal}
              />
            ))}
        </div>
      )}
    </div>
  );
}

function collectAllRevealKeys(node: TreeNode, path = 'r', depth = 0, out: string[] = []): string[] {
  if (depth > 0) out.push(`${path}:t`);
  if (node.d && node.d.trim()) out.push(`${path}:d`);
  if (node.p) {
    node.p.forEach((_, idx) => out.push(`${path}:p:${idx}`));
  }
  if (node.c) {
    node.c.forEach((child, idx) => collectAllRevealKeys(child, `${path}.${idx}`, depth + 1, out));
  }
  return out;
}

export function MindMapViewer({ tree, title }: { tree: TreeNode; title?: string }) {
  const [zoom, setZoom] = useState(1);
  const [forceOpen, setForceOpen] = useState<boolean | null>(null);
  const [recallMode, setRecallMode] = useState(false);
  const [revealedKeys, setRevealedKeys] = useState<Set<string>>(() => new Set());

  const toggleRecallMode = () => {
    setRecallMode((prev) => {
      const next = !prev;
      setRevealedKeys(new Set());
      if (next) setForceOpen(true);
      return next;
    });
  };

  const toggleRevealKey = (key: string) => {
    setRevealedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/40 px-3 py-2">
        <span className="text-xs font-bold text-foreground truncate">{title || tree.t}</span>
        <div className="flex flex-wrap items-center gap-1">
          <Button
            size="sm"
            variant={recallMode ? 'gold' : 'outline'}
            className="h-8 px-2.5"
            onClick={toggleRecallMode}
            title="إخفاء الفروع لاختبار الحفظ"
          >
            <HelpCircle className="h-3.5 w-3.5" />
            <span>{recallMode ? 'إنهاء الاسترجاع' : 'وضع الاسترجاع'}</span>
          </Button>

          {recallMode && (
            <>
              <Button
                size="sm"
                variant="outline"
                className="h-8 px-2"
                onClick={() => setRevealedKeys(new Set(collectAllRevealKeys(tree)))}
                title="كشف كل الفروع"
              >
                <Eye className="h-3.5 w-3.5" />
                <span>كشف</span>
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="h-8 px-2"
                onClick={() => setRevealedKeys(new Set())}
                title="إخفاء كل الفروع"
              >
                <EyeOff className="h-3.5 w-3.5" />
                <span>إخفاء</span>
              </Button>
            </>
          )}

          <Button
            size="sm"
            variant="outline"
            className="h-8 px-2"
            onClick={() => setForceOpen(true)}
            title="فتح كل الفروع"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">فتح الكل</span>
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-8 px-2"
            onClick={() => setForceOpen(false)}
            title="طي كل الفروع"
          >
            <Minimize2 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">طي</span>
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="h-8 w-8 p-0"
            onClick={() => setZoom((z) => Math.max(0.85, Number((z - 0.1).toFixed(2))))}
            aria-label="تصغير"
          >
            <ZoomOut className="h-4 w-4" />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="h-8 w-8 p-0"
            onClick={() => setZoom((z) => Math.min(1.35, Number((z + 0.1).toFixed(2))))}
            aria-label="تكبير"
          >
            <ZoomIn className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {recallMode && (
        <div className="rounded-xl border border-[var(--gold)]/45 bg-[var(--partbg)]/45 px-3 py-2 text-xs text-[var(--part)]">
          وضع الاسترجاع مفعّل — اضغط على أي علامة <strong>؟</strong> لكشف الفرع والتحقق من حفظك.
        </div>
      )}

      <div className="overflow-x-auto pb-2">
        <div style={{ fontSize: `${zoom}em` }} className="transition-all">
          <NodeBranch
            node={tree}
            nodePath="r"
            depth={0}
            forceOpen={forceOpen}
            recallMode={recallMode}
            revealedKeys={revealedKeys}
            onToggleReveal={toggleRevealKey}
          />
        </div>
      </div>
    </div>
  );
}
