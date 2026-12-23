import {
  Award,
  Bell,
  BellRing,
  Copy,
  ExternalLink,
  Eye,
  FileText,
  GitFork,
  HeartHandshake,
  Settings,
  Sparkles,
  Youtube,
} from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { toast } from 'sonner';
import type { SubjectRow } from '@/lib/types';
import { openExternalUrl } from '@/lib/nativeLinks';
import { buildDirectRegistrationUrl } from '@/lib/whatsapp';
import { copyToClipboard } from '@/lib/clipboard';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';

export interface ToolsSheetDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  roleKind: 'student' | 'staff';
  activeSubject?: SubjectRow | null;
  activeClassId?: string;
  activeClassName?: string;
  mindMapsCount?: number;
  isCoordinator?: boolean;
  isPreview?: boolean;
  dailyReminderOn?: boolean;
  onToggleDailyReminder?: () => void;
  onOpenMindMaps?: () => void;
  onOpenRecords?: () => void;
  onOpenCoordinator?: () => void;
  onOpenPreviewStudent?: () => void;
  onOpenRemindBrothers?: () => void;
  onOpenSettings?: () => void;
}

export function ToolsSheetDialog({
  open,
  onOpenChange,
  roleKind,
  activeSubject,
  activeClassId,
  activeClassName,
  mindMapsCount = 0,
  isCoordinator = false,
  isPreview = false,
  dailyReminderOn = false,
  onToggleDailyReminder,
  onOpenMindMaps,
  onOpenRecords,
  onOpenCoordinator,
  onOpenPreviewStudent,
  onOpenRemindBrothers,
  onOpenSettings,
}: ToolsSheetDialogProps) {
  const closeAnd = (fn?: () => void) => {
    onOpenChange(false);
    fn?.();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        sheet
        title="أدوات ومصادر مساعدة"
        description={
          activeSubject
            ? `مصادر «${activeSubject.name}» والروابط الإضافية في مكان واحد مرتّب`
            : 'الروابط الإضافية والأدوات المساعدة في مكان واحد مرتّب'
        }
      >
        <div className="space-y-4">
          {/* 1) Subject External Resource Links (YouTube + Book PDF + NotebookLM) */}
          {activeSubject && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="font-heading text-xs font-bold text-muted-foreground">
                  مصادر المادة ({activeSubject.short_name || activeSubject.name})
                </h3>
                <Badge variant="muted">روابط مساعدة</Badge>
              </div>

              <div className="space-y-2">
                {/* YouTube Playlist */}
                {activeSubject.youtube_playlist_url ? (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenChange(false);
                      void openExternalUrl(activeSubject.youtube_playlist_url);
                    }}
                    className="flex min-h-[54px] w-full items-center justify-between gap-2.5 rounded-2xl border border-red-500/30 bg-red-500/8 p-3 text-right hover:bg-red-500/14 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-600 text-white">
                        <Youtube className="h-5 w-5" />
                      </span>
                      <div className="min-w-0">
                        <div className="font-heading text-xs font-bold text-foreground">شرح الكتاب (YouTube)</div>
                        <div className="text-[11px] text-muted-foreground truncate">فتح قائمة الدروس المرئية</div>
                      </div>
                    </div>
                    <ExternalLink className="h-4 w-4 shrink-0 text-red-600" />
                  </button>
                ) : (
                  <div className="flex items-center gap-2.5 rounded-2xl border border-dashed border-border bg-muted/40 p-3 opacity-75">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground">
                      <Youtube className="h-5 w-5" />
                    </span>
                    <div className="min-w-0">
                      <div className="font-heading text-xs font-bold text-foreground">شرح الكتاب (YouTube)</div>
                      <div className="text-[11px] text-muted-foreground">سيُضاف قريباً</div>
                    </div>
                  </div>
                )}

                {/* Book PDF */}
                {activeSubject.book_url ? (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenChange(false);
                      void openExternalUrl(activeSubject.book_url);
                    }}
                    className="flex min-h-[54px] w-full items-center justify-between gap-2.5 rounded-2xl border border-[var(--g)]/35 bg-[var(--g)]/10 p-3 text-right hover:bg-[var(--g)]/16 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--g)] text-[var(--onG)]">
                        <FileText className="h-5 w-5" />
                      </span>
                      <div className="min-w-0">
                        <div className="font-heading text-xs font-bold text-foreground">الكتاب المقرر (PDF)</div>
                        <div className="text-[11px] text-muted-foreground truncate">قراءة وتحميل المقرر</div>
                      </div>
                    </div>
                    <ExternalLink className="h-4 w-4 shrink-0 text-[var(--g)]" />
                  </button>
                ) : (
                  <div className="flex items-center gap-2.5 rounded-2xl border border-dashed border-border bg-muted/40 p-3 opacity-75">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground">
                      <FileText className="h-5 w-5" />
                    </span>
                    <div className="min-w-0">
                      <div className="font-heading text-xs font-bold text-foreground">الكتاب المقرر (PDF)</div>
                      <div className="text-[11px] text-muted-foreground">سيُضاف قريباً</div>
                    </div>
                  </div>
                )}

                {/* NotebookLM */}
                {activeSubject.notebooklm_url ? (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenChange(false);
                      void openExternalUrl(activeSubject.notebooklm_url);
                    }}
                    className="flex min-h-[54px] w-full items-center justify-between gap-2.5 rounded-2xl border border-[var(--gold)]/45 bg-[var(--partbg)]/60 p-3 text-right hover:bg-[var(--partbg)] transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--gold)] text-[#1D1500]">
                        <Sparkles className="h-5 w-5" />
                      </span>
                      <div className="min-w-0">
                        <div className="font-heading text-xs font-bold text-foreground">مساعد NotebookLM الذكي</div>
                        <div className="text-[11px] text-muted-foreground truncate">مناقشة الكتاب والملخصات الذكية</div>
                      </div>
                    </div>
                    <ExternalLink className="h-4 w-4 shrink-0 text-[var(--part)]" />
                  </button>
                ) : (
                  <div className="flex items-center gap-2.5 rounded-2xl border border-dashed border-border bg-muted/40 p-3 opacity-75">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground">
                      <Sparkles className="h-5 w-5" />
                    </span>
                    <div className="min-w-0">
                      <div className="font-heading text-xs font-bold text-foreground">مساعد NotebookLM الذكي</div>
                      <div className="text-[11px] text-muted-foreground">سيُضاف قريباً</div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 2) Quick Role Tools */}
          <div className="space-y-2 border-t border-border pt-3">
            <h3 className="font-heading text-xs font-bold text-muted-foreground">أدوات سريعة</h3>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {roleKind === 'student' && onOpenMindMaps && (
                <button
                  type="button"
                  onClick={() => closeAnd(onOpenMindMaps)}
                  className="flex min-h-[52px] items-center gap-2.5 rounded-xl border border-border bg-card px-3 py-2.5 text-right hover:border-[var(--g)] transition-colors cursor-pointer"
                >
                  <GitFork className="h-4.5 w-4.5 shrink-0 text-[var(--g)]" />
                  <div className="min-w-0">
                    <div className="font-heading text-xs font-bold">المشجّرات الذهنية</div>
                    <div className="text-[11px] text-muted-foreground">{mindMapsCount} مشجّرة تفاعلية</div>
                  </div>
                </button>
              )}

              {roleKind === 'student' && onOpenRecords && (
                <button
                  type="button"
                  onClick={() => closeAnd(onOpenRecords)}
                  className="flex min-h-[52px] items-center gap-2.5 rounded-xl border border-border bg-card px-3 py-2.5 text-right hover:border-[var(--gold)] transition-colors cursor-pointer"
                >
                  <Award className="h-4.5 w-4.5 shrink-0 text-[var(--gold)]" />
                  <div className="min-w-0">
                    <div className="font-heading text-xs font-bold">سجل الحضور والشهادة</div>
                    <div className="text-[11px] text-muted-foreground">الحضور والدرجات وPDF</div>
                  </div>
                </button>
              )}

              {roleKind === 'student' && isCoordinator && !isPreview && onOpenCoordinator && (
                <button
                  type="button"
                  onClick={() => closeAnd(onOpenCoordinator)}
                  className="flex min-h-[52px] items-center gap-2.5 rounded-xl border border-[var(--gold)]/50 bg-[var(--partbg)]/45 px-3 py-2.5 text-right hover:bg-[var(--partbg)] transition-colors cursor-pointer"
                >
                  <HeartHandshake className="h-4.5 w-4.5 shrink-0 text-[var(--part)]" />
                  <div className="min-w-0">
                    <div className="font-heading text-xs font-bold">مهام منسّق الفرقة</div>
                    <div className="text-[11px] text-muted-foreground">متابعة التذكير الأسبوعي</div>
                  </div>
                </button>
              )}

              {roleKind === 'student' && Capacitor.isNativePlatform() && !isPreview && onToggleDailyReminder && (
                <button
                  type="button"
                  onClick={() => onToggleDailyReminder()}
                  className="flex min-h-[52px] items-center gap-2.5 rounded-xl border border-border bg-card px-3 py-2.5 text-right hover:border-[var(--g)] transition-colors cursor-pointer"
                >
                  {dailyReminderOn ? (
                    <BellRing className="h-4.5 w-4.5 shrink-0 text-[var(--gold)]" />
                  ) : (
                    <Bell className="h-4.5 w-4.5 shrink-0 text-muted-foreground" />
                  )}
                  <div className="min-w-0">
                    <div className="font-heading text-xs font-bold">
                      {dailyReminderOn ? 'التذكير اليومي مفعّل' : 'تفعيل التذكير اليومي'}
                    </div>
                    <div className="text-[11px] text-muted-foreground">تنبيه محلي للمراجعة اليومية</div>
                  </div>
                </button>
              )}

              {roleKind === 'staff' && onOpenPreviewStudent && (
                <button
                  type="button"
                  onClick={() => closeAnd(onOpenPreviewStudent)}
                  className="flex min-h-[52px] items-center gap-2.5 rounded-xl border border-[var(--gold)]/50 bg-[var(--partbg)]/45 px-3 py-2.5 text-right hover:bg-[var(--partbg)] transition-colors cursor-pointer"
                >
                  <Eye className="h-4.5 w-4.5 shrink-0 text-[var(--part)]" />
                  <div className="min-w-0">
                    <div className="font-heading text-xs font-bold">تجربة المنصة كطالب</div>
                    <div className="text-[11px] text-muted-foreground">معاينة معزولة تماماً</div>
                  </div>
                </button>
              )}

              {roleKind === 'staff' && onOpenRemindBrothers && (
                <button
                  type="button"
                  onClick={() => closeAnd(onOpenRemindBrothers)}
                  className="flex min-h-[52px] items-center gap-2.5 rounded-xl border border-border bg-card px-3 py-2.5 text-right hover:border-[var(--g)] transition-colors cursor-pointer"
                >
                  <HeartHandshake className="h-4.5 w-4.5 shrink-0 text-[var(--g)]" />
                  <div className="min-w-0">
                    <div className="font-heading text-xs font-bold">تذكير الإخوة</div>
                    <div className="text-[11px] text-muted-foreground">لوحة تذكير طلاب الفرقة</div>
                  </div>
                </button>
              )}

              {roleKind === 'staff' && activeClassId && (
                <button
                  type="button"
                  onClick={async () => {
                    const url = buildDirectRegistrationUrl(activeClassId);
                    const ok = await copyToClipboard(url);
                    if (ok) {
                      toast.success(`تم نسخ رابط التسجيل المباشر (${activeClassName || activeClassId})`);
                    } else {
                      toast.error('تعذّر النسخ تلقائياً');
                    }
                  }}
                  className="flex min-h-[52px] items-center gap-2.5 rounded-xl border border-border bg-card px-3 py-2.5 text-right hover:border-[var(--g)] transition-colors cursor-pointer"
                >
                  <Copy className="h-4.5 w-4.5 shrink-0 text-[var(--g)]" />
                  <div className="min-w-0">
                    <div className="font-heading text-xs font-bold">نسخ رابط التسجيل المباشر</div>
                    <div className="text-[11px] text-muted-foreground truncate">
                      {activeClassName || activeClassId}
                    </div>
                  </div>
                </button>
              )}

              {onOpenSettings && (
                <button
                  type="button"
                  onClick={() => closeAnd(onOpenSettings)}
                  className="flex min-h-[52px] items-center gap-2.5 rounded-xl border border-border bg-card px-3 py-2.5 text-right hover:border-[var(--g)] transition-colors cursor-pointer"
                >
                  <Settings className="h-4.5 w-4.5 shrink-0 text-[var(--g)]" />
                  <div className="min-w-0">
                    <div className="font-heading text-xs font-bold">الإعدادات والمظهر</div>
                    <div className="text-[11px] text-muted-foreground">الثيمات والخطوط وتغيير الرقم السري</div>
                  </div>
                </button>
              )}
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
