import { useState } from 'react';
import { ChevronDown, ChevronLeft, Maximize2, Minimize2, ZoomIn, ZoomOut } from 'lucide-react';
import type { TreeNode } from '@/lib/types';
import { Button } from '@/components/ui/button';

function NodeBranch({
  node,
  depth = 0,
  forceOpen,
}: {
  node: TreeNode;
  depth?: number;
  forceOpen: boolean | null;
}) {
  const [localOpen, setLocalOpen] = useState(depth < 2);
  const isOpen = forceOpen !== null ? forceOpen : localOpen;
  const hasContent = (node.p && node.p.length > 0) || (node.c && node.c.length > 0);

  const depthColors = [
    'border-[var(--g)] bg-[var(--g)]/10 text-foreground',
    'border-[var(--gold)] bg-[var(--partbg)]/60 text-foreground',
    'border-border bg-card text-foreground',
  ];
  const tone = depthColors[Math.min(depth, 2)];

  return (
    <div className={depth > 0 ? 'mr-4 border-r-2 border-[var(--g)]/25 pr-3 mt-2' : ''}>
      <button
        type="button"
        onClick={() => hasContent && setLocalOpen(!isOpen)}
        className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-right transition-colors ${tone} ${
          hasContent ? 'cursor-pointer hover:brightness-95' : 'cursor-default'
        }`}
      >
        <span className={`font-heading leading-snug ${depth === 0 ? 'text-sm font-bold' : 'text-xs font-semibold'}`}>
          {node.t}
        </span>
        {hasContent &&
          (isOpen ? (
            <ChevronDown className="h-4 w-4 shrink-0 text-[var(--g)]" />
          ) : (
            <ChevronLeft className="h-4 w-4 shrink-0 text-muted-foreground" />
          ))}
      </button>

      {isOpen && hasContent && (
        <div className="mt-1.5 space-y-1.5">
          {node.p && node.p.length > 0 && (
            <ul className="mr-3 space-y-1 rounded-xl bg-muted/50 p-2.5 text-xs leading-relaxed text-foreground">
              {node.p.map((pt, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--gold)]" />
                  <span>{pt}</span>
                </li>
              ))}
            </ul>
          )}
          {node.c && node.c.map((child, idx) => (
            <NodeBranch key={idx} node={child} depth={depth + 1} forceOpen={forceOpen} />
          ))}
        </div>
      )}
    </div>
  );
}

export function MindMapViewer({ tree, title }: { tree: TreeNode; title?: string }) {
  const [zoom, setZoom] = useState(1);
  const [forceOpen, setForceOpen] = useState<boolean | null>(null);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/40 px-3 py-2">
        <span className="text-xs font-bold text-foreground truncate">{title || tree.t}</span>
        <div className="flex items-center gap-1">
          <Button
            size="sm"
            variant="outline"
            className="h-8 px-2"
            onClick={() => setForceOpen(true)}
            title="فتح كل الفروع"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            <span>فتح الكل</span>
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-8 px-2"
            onClick={() => setForceOpen(false)}
            title="طي كل الفروع"
          >
            <Minimize2 className="h-3.5 w-3.5" />
            <span>طي</span>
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

      <div className="overflow-x-auto pb-2">
        <div style={{ fontSize: `${zoom}em` }} className="transition-all">
          <NodeBranch node={tree} depth={0} forceOpen={forceOpen} />
        </div>
      </div>
    </div>
  );
}
