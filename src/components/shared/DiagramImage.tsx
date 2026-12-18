import { useEffect, useState } from 'react';
import { loadDiagramByKey } from '@/lib/diagramLoader';
import type { DiagramRow } from '@/lib/types';
import { Skeleton } from '@/components/ui/skeleton';

interface DiagramImageProps {
  diagramKey?: string;
  alt?: string;
  spots?: { n: number; x: number; y: number; lab?: string }[];
  selectedSpots?: Record<string, string>;
  onSpotClick?: (spotNo: number) => void;
  showLabels?: boolean;
  className?: string;
}

export function DiagramImage({
  diagramKey,
  alt = 'رسم توضيحي',
  spots,
  selectedSpots,
  onSpotClick,
  showLabels = false,
  className = '',
}: DiagramImageProps) {
  const [diagram, setDiagram] = useState<DiagramRow | null>(null);
  const [loading, setLoading] = useState(Boolean(diagramKey));

  useEffect(() => {
    let active = true;
    if (!diagramKey) {
      setDiagram(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    loadDiagramByKey(diagramKey).then((row) => {
      if (active) {
        setDiagram(row);
        setLoading(false);
      }
    });
    return () => {
      active = false;
    };
  }, [diagramKey]);

  if (!diagramKey) return null;
  if (loading) return <Skeleton className="h-52 w-full rounded-xl" />;
  if (!diagram || !diagram.svg_data) {
    return (
      <div className="rounded-xl border border-dashed border-border bg-muted/50 p-4 text-center text-xs text-muted-foreground">
        لم يتم العثور على الرسم التوضيحي ({diagramKey})
      </div>
    );
  }

  return (
    <div className={`relative overflow-hidden rounded-xl border border-border bg-white p-2 ${className}`}>
      <div className="relative mx-auto max-w-full">
        <img
          src={diagram.svg_data}
          alt={alt}
          width={diagram.width}
          height={diagram.height}
          loading="lazy"
          className="mx-auto block h-auto max-h-80 w-full object-contain"
        />
        {spots && spots.length > 0 && (
          <div className="pointer-events-none absolute inset-0">
            {spots.map((s) => {
              const picked = selectedSpots?.[String(s.n)];
              return (
                <button
                  key={s.n}
                  type="button"
                  onClick={() => onSpotClick?.(s.n)}
                  style={{ left: `${s.x}%`, top: `${s.y}%` }}
                  className={`pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 flex h-7 min-w-7 items-center justify-center rounded-full px-1.5 text-xs font-bold shadow-md transition-transform active:scale-95 ${
                    picked
                      ? 'bg-[var(--ok)] text-white'
                      : 'bg-[var(--g)] text-white ring-2 ring-white'
                  } ${onSpotClick ? 'cursor-pointer hover:scale-110' : 'cursor-default'}`}
                  title={showLabels ? s.lab : `نقطة ${s.n}`}
                >
                  {s.n}
                  {showLabels && s.lab ? <span className="mr-1 text-[10px] font-medium">{s.lab}</span> : null}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
