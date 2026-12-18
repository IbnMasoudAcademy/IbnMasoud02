import { AlertTriangle, CheckCircle2, Info, Megaphone } from 'lucide-react';
import type { GlobalBannerRow } from '@/lib/types';

export function GlobalBannerBar({ banners }: { banners: GlobalBannerRow[] }) {
  if (!banners || banners.length === 0) return null;

  const toneStyles: Record<GlobalBannerRow['tone'], string> = {
    info: 'border-[var(--g)]/25 bg-[var(--g)]/10 text-foreground',
    success: 'border-[var(--ok)]/30 bg-[var(--okbg)] text-[var(--ok)]',
    warning: 'border-[var(--gold)]/40 bg-[var(--partbg)] text-[var(--part)]',
    urgent: 'border-[var(--no)]/40 bg-[var(--nobg)] text-[var(--no)]',
  };

  const ToneIcon = (tone: GlobalBannerRow['tone']) => {
    if (tone === 'urgent') return AlertTriangle;
    if (tone === 'warning') return Megaphone;
    if (tone === 'success') return CheckCircle2;
    return Info;
  };

  return (
    <div className="space-y-2 mb-3 no-print">
      {banners.map((b) => {
        const Icon = ToneIcon(b.tone);
        return (
          <div
            key={b.id}
            className={`flex items-start gap-2.5 rounded-2xl border px-3.5 py-2.5 text-xs ${toneStyles[b.tone]}`}
          >
            <Icon className="h-4 w-4 shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1">
              <div className="font-heading font-bold text-sm leading-snug">{b.title}</div>
              {b.body && <p className="mt-0.5 opacity-90 leading-relaxed">{b.body}</p>}
            </div>
          </div>
        );
      })}
    </div>
  );
}
