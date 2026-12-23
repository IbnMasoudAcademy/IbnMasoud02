import { Award, CalendarCheck2, Flame, ShieldAlert, Trophy } from 'lucide-react';
import type { LeaderboardEntry } from '@/lib/types';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { StudentMasteryChart } from '@/components/shared/StudentMasteryChart';

interface BadgeItem {
  id: string;
  title: string;
  desc: string;
  icon: string;
  unlocked: boolean;
}

interface MasteryPoint {
  lessonNo: number;
  label: string;
  name: string;
  pct: number;
  count: number;
}

interface StudentProgressSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  subjectName: string;
  subjectKind?: string;
  masteryByLesson: MasteryPoint[];
  goalPct: number;
  badges: BadgeItem[];
  leaderboard: LeaderboardEntry[];
}

export function StudentProgressSheet({
  open,
  onOpenChange,
  subjectName,
  subjectKind,
  masteryByLesson,
  goalPct,
  badges,
  leaderboard,
}: StudentProgressSheetProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent sheet title="تقدّمي" description={subjectName}>
        <div className="space-y-5">
          {/* 1) Mastery Curve (Recharts — lazy-loaded ONLY when this sheet opens!) */}
          <section className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-heading text-sm font-bold text-foreground">منحنى الإتقان</h3>
              <Badge variant="default">الهدف {goalPct}%</Badge>
            </div>
            {masteryByLesson.length === 0 ? (
              <p className="rounded-xl border border-border bg-muted/30 py-6 text-center text-xs text-muted-foreground">
                {subjectKind === 'تلاوة'
                  ? 'تابع تقييماتك وحضورك من «سجلي وشهادتي».'
                  : 'لا توجد بيانات إتقان بعد.'}
              </p>
            ) : (
              <StudentMasteryChart data={masteryByLesson} goalPct={goalPct} />
            )}
          </section>

          {/* 2) Achievement Badges */}
          <section className="space-y-2 border-t border-border pt-4">
            <div className="flex items-center gap-1.5">
              <Trophy className="h-4 w-4 text-[var(--gold)]" />
              <h3 className="font-heading text-sm font-bold text-foreground">شارات الإنجاز</h3>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {badges.map((b) => (
                <div
                  key={b.id}
                  className={`rounded-2xl border p-3 text-center ${
                    b.unlocked
                      ? 'border-[var(--gold)]/50 bg-[var(--partbg)]/45'
                      : 'border-border bg-muted/40 opacity-60'
                  }`}
                >
                  <div className="mx-auto mb-1 flex h-8 w-8 items-center justify-center rounded-xl bg-card">
                    {b.icon === 'flame' ? (
                      <Flame className={`h-4 w-4 ${b.unlocked ? 'text-[var(--gold)]' : 'text-muted-foreground'}`} />
                    ) : b.icon === 'shield' ? (
                      <ShieldAlert className={`h-4 w-4 ${b.unlocked ? 'text-[var(--g)]' : 'text-muted-foreground'}`} />
                    ) : b.icon === 'calendar' ? (
                      <CalendarCheck2 className={`h-4 w-4 ${b.unlocked ? 'text-[var(--ok)]' : 'text-muted-foreground'}`} />
                    ) : (
                      <Trophy className={`h-4 w-4 ${b.unlocked ? 'text-[var(--gold)]' : 'text-muted-foreground'}`} />
                    )}
                  </div>
                  <div className="font-heading text-xs font-bold">{b.title}</div>
                  <div className="mt-0.5 text-[10px] text-muted-foreground leading-snug">{b.desc}</div>
                </div>
              ))}
            </div>
          </section>

          {/* 3) Honor Roll (Leaderboard) */}
          {leaderboard.length > 0 && (
            <section className="space-y-2 border-t border-border pt-4">
              <div className="flex items-center gap-1.5">
                <Award className="h-4 w-4 text-[var(--gold)]" />
                <h3 className="font-heading text-sm font-bold text-foreground">لوحة الشرف</h3>
              </div>
              <div className="space-y-1.5">
                {leaderboard.slice(0, 7).map((entry) => (
                  <div
                    key={entry.rank_no}
                    className={`flex items-center justify-between rounded-xl border px-3 py-2 text-xs ${
                      entry.is_me
                        ? 'border-[var(--g)] bg-[var(--g)]/10 font-bold'
                        : 'border-border bg-card'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className={`flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-extrabold ${
                          entry.rank_no <= 3
                            ? 'bg-[var(--gold)] text-[#1D1500]'
                            : 'bg-muted text-muted-foreground'
                        }`}
                      >
                        {entry.rank_no}
                      </span>
                      <span>
                        {entry.display_name} {entry.is_me ? '(أنت)' : ''}
                      </span>
                    </div>
                    <Badge variant="success" className="tabular-nums">
                      {entry.overall_pct}%
                    </Badge>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
