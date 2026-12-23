import { useState } from 'react';
import {
  Award,
  Bell,
  BellRing,
  BookOpen,
  Copy,
  ExternalLink,
  Eye,
  FileText,
  GitFork,
  HeartHandshake,
  Library,
  LogOut,
  Moon,
  Settings,
  Sparkles,
  Sun,
  Youtube,
} from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { toast } from 'sonner';
import type { SubjectRow } from '@/lib/types';
import type { ThemeMode } from '@/lib/theme';
import { openExternalUrl } from '@/lib/nativeLinks';
import { buildDirectRegistrationUrl } from '@/lib/whatsapp';
import { copyToClipboard } from '@/lib/clipboard';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';

export interface ToolsSheetDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  roleKind: 'student' | 'staff';
  theme?: ThemeMode;
  onToggleTheme?: () => void;
  activeSubject?: SubjectRow | null;
  activeClassId?: string;
  activeClassName?: string;
  mindMapsCount?: number;
  isCoordinator?: boolean;
  isPreview?: boolean;
  dailyReminderOn?: boolean;
  onToggleDailyReminder?: () => void;
  onOpenMindMaps?: () => void;
  onOpenHeritageLibrary?: () => void;
  onOpenRecords?: () => void;
  onOpenCoordinator?: () => void;
  onOpenContent?: () => void;
  onOpenPreviewStudent?: () => void;
  onOpenRemindBrothers?: () => void;
  onOpenSettings?: () => void;
  onLogout?: () => void;
}

export function ToolsSheetDialog({
  open,
  onOpenChange,
  roleKind,
  theme = 'light',
  onToggleTheme,
  activeSubject,
  activeClassId,
  activeClassName,
  mindMapsCount = 0,
  isCoordinator = false,
  isPreview = false,
  dailyReminderOn = false,
  onToggleDailyReminder,
  onOpenMindMaps,
  onOpenHeritageLibrary,
  onOpenRecords,
  onOpenCoordinator,
  onOpenContent,
  onOpenPreviewStudent,
  onOpenRemindBrothers,
  onOpenSettings,
  onLogout,
}: ToolsSheetDialogProps) {
  const [logoutConfirm, setLogoutConfirm] = useState(false);

  const closeAnd = (fn?: () => void) => {
    setLogoutConfirm(false);
    onOpenChange(false);
    fn?.();
  };

  const hasResources = Boolean(
    activeSubject &&
      (activeSubject.youtube_playlist_url || activeSubject.book_url || activeSubject.notebooklm_url)
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) setLogoutConfirm(false);
        onOpenChange(v);
      }}
    >
      <DialogContent sheet title="أدوات">
        <div className="space-y-3">
          {/* Primary Compact Controls: Quick Theme Toggle + Settings */}
          <div className="divide-y divide-border/80 rounded-2xl border border-border bg-card px-3">
            {onToggleTheme && (
              <button
                type="button"
                onClick={onToggleTheme}
                className="flex min-h-[48px] w-full items-center justify-between gap-2 text-right text-sm font-bold text-foreground cursor-pointer"
              >
                <span className="inline-flex items-center gap-2.5">
                  {theme === 'dark' ? (
                    <Sun className="h-4.5 w-4.5 text-[var(--gold)]" />
                  ) : (
                    <Moon className="h-4.5 w-4.5 text-[var(--g)]" />
                  )}
                  <span>{theme === 'dark' ? 'الوضع النهاري' : 'الوضع الليلي'}</span>
                </span>
              </button>
            )}

            {onOpenSettings && (
              <button
                type="button"
                onClick={() => closeAnd(onOpenSettings)}
                className="flex min-h-[48px] w-full items-center justify-between gap-2 text-right text-sm font-bold text-foreground cursor-pointer"
              >
                <span className="inline-flex items-center gap-2.5">
                  <Settings className="h-4.5 w-4.5 text-[var(--g)]" />
                  <span>الإعدادات</span>
                </span>
              </button>
            )}
          </div>

          {/* Subject Resources (Compact Rows) */}
          {activeSubject && hasResources && (
            <div className="space-y-1.5">
              <div className="px-1 text-xs font-bold text-muted-foreground">
                مصادر {activeSubject.short_name || activeSubject.name}
              </div>
              <div className="divide-y divide-border/80 rounded-2xl border border-border bg-card px-3">
                {activeSubject.youtube_playlist_url && (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenChange(false);
                      void openExternalUrl(activeSubject.youtube_playlist_url);
                    }}
                    className="flex min-h-[48px] w-full items-center justify-between gap-2 text-right text-sm font-semibold text-foreground cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <Youtube className="h-4.5 w-4.5 text-red-600" />
                      <span>شروحات يوتيوب</span>
                    </span>
                    <ExternalLink className="h-4 w-4 text-muted-foreground" />
                  </button>
                )}

                {activeSubject.book_url && (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenChange(false);
                      void openExternalUrl(activeSubject.book_url);
                    }}
                    className="flex min-h-[48px] w-full items-center justify-between gap-2 text-right text-sm font-semibold text-foreground cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <FileText className="h-4.5 w-4.5 text-[var(--g)]" />
                      <span>الكتاب المقرر</span>
                    </span>
                    <ExternalLink className="h-4 w-4 text-muted-foreground" />
                  </button>
                )}

                {activeSubject.notebooklm_url && (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenChange(false);
                      void openExternalUrl(activeSubject.notebooklm_url);
                    }}
                    className="flex min-h-[48px] w-full items-center justify-between gap-2 text-right text-sm font-semibold text-foreground cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <Sparkles className="h-4.5 w-4.5 text-[var(--gold)]" />
                      <span>مساعد NotebookLM</span>
                    </span>
                    <ExternalLink className="h-4 w-4 text-muted-foreground" />
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Role Shortcuts (Compact Rows) */}
          <div className="divide-y divide-border/80 rounded-2xl border border-border bg-card px-3">
            {roleKind === 'student' && onOpenHeritageLibrary && (
              <button
                type="button"
                onClick={() => closeAnd(onOpenHeritageLibrary)}
                className="flex min-h-[48px] w-full items-center justify-between gap-2 text-right text-sm font-semibold text-foreground cursor-pointer"
              >
                <span className="inline-flex items-center gap-2.5">
                  <Library className="h-4.5 w-4.5 text-[var(--g)]" />
                  <span>المكتبة التراثية</span>
                </span>
              </button>
            )}

            {roleKind === 'student' && onOpenMindMaps && (
              <button
                type="button"
                onClick={() => closeAnd(onOpenMindMaps)}
                className="flex min-h-[48px] w-full items-center justify-between gap-2 text-right text-sm font-semibold text-foreground cursor-pointer"
              >
                <span className="inline-flex items-center gap-2.5">
                  <GitFork className="h-4.5 w-4.5 text-[var(--g)]" />
                  <span>المشجّرات الذهنية</span>
                </span>
                <span className="text-xs text-muted-foreground tabular-nums">{mindMapsCount}</span>
              </button>
            )}

            {roleKind === 'student' && onOpenRecords && (
              <button
                type="button"
                onClick={() => closeAnd(onOpenRecords)}
                className="flex min-h-[48px] w-full items-center justify-between gap-2 text-right text-sm font-semibold text-foreground cursor-pointer"
              >
                <span className="inline-flex items-center gap-2.5">
                  <Award className="h-4.5 w-4.5 text-[var(--gold)]" />
                  <span>سجلي وشهادتي</span>
                </span>
              </button>
            )}

            {roleKind === 'student' && isCoordinator && !isPreview && onOpenCoordinator && (
              <button
                type="button"
                onClick={() => closeAnd(onOpenCoordinator)}
                className="flex min-h-[48px] w-full items-center justify-between gap-2 text-right text-sm font-semibold text-foreground cursor-pointer"
              >
                <span className="inline-flex items-center gap-2.5">
                  <HeartHandshake className="h-4.5 w-4.5 text-[var(--part)]" />
                  <span>مهام المنسّق</span>
                </span>
              </button>
            )}

            {roleKind === 'student' && Capacitor.isNativePlatform() && !isPreview && onToggleDailyReminder && (
              <button
                type="button"
                onClick={() => onToggleDailyReminder()}
                className="flex min-h-[48px] w-full items-center justify-between gap-2 text-right text-sm font-semibold text-foreground cursor-pointer"
              >
                <span className="inline-flex items-center gap-2.5">
                  {dailyReminderOn ? (
                    <BellRing className="h-4.5 w-4.5 text-[var(--gold)]" />
                  ) : (
                    <Bell className="h-4.5 w-4.5 text-muted-foreground" />
                  )}
                  <span>تذكير المراجعة اليومي</span>
                </span>
                <span className="text-xs font-bold text-[var(--g)]">{dailyReminderOn ? 'مفعّل' : 'متوقف'}</span>
              </button>
            )}

            {roleKind === 'staff' && onOpenContent && (
              <button
                type="button"
                onClick={() => closeAnd(onOpenContent)}
                className="flex min-h-[48px] w-full items-center justify-between gap-2 text-right text-sm font-semibold text-foreground cursor-pointer"
              >
                <span className="inline-flex items-center gap-2.5">
                  <BookOpen className="h-4.5 w-4.5 text-[var(--g)]" />
                  <span>الدروس والبنك</span>
                </span>
              </button>
            )}

            {roleKind === 'staff' && onOpenPreviewStudent && (
              <button
                type="button"
                onClick={() => closeAnd(onOpenPreviewStudent)}
                className="flex min-h-[48px] w-full items-center justify-between gap-2 text-right text-sm font-semibold text-foreground cursor-pointer"
              >
                <span className="inline-flex items-center gap-2.5">
                  <Eye className="h-4.5 w-4.5 text-[var(--part)]" />
                  <span>معاينة كطالب</span>
                </span>
              </button>
            )}

            {roleKind === 'staff' && onOpenRemindBrothers && (
              <button
                type="button"
                onClick={() => closeAnd(onOpenRemindBrothers)}
                className="flex min-h-[48px] w-full items-center justify-between gap-2 text-right text-sm font-semibold text-foreground cursor-pointer"
              >
                <span className="inline-flex items-center gap-2.5">
                  <HeartHandshake className="h-4.5 w-4.5 text-[var(--g)]" />
                  <span>تذكير الإخوة</span>
                </span>
              </button>
            )}

            {roleKind === 'staff' && activeClassId && (
              <button
                type="button"
                onClick={async () => {
                  const url = buildDirectRegistrationUrl(activeClassId);
                  const ok = await copyToClipboard(url);
                  if (ok) {
                    toast.success(`تم نسخ رابط التسجيل (${activeClassName || activeClassId})`);
                  } else {
                    toast.error('تعذّر النسخ');
                  }
                }}
                className="flex min-h-[48px] w-full items-center justify-between gap-2 text-right text-sm font-semibold text-foreground cursor-pointer"
              >
                <span className="inline-flex items-center gap-2.5">
                  <Copy className="h-4.5 w-4.5 text-[var(--g)]" />
                  <span>نسخ رابط التسجيل</span>
                </span>
              </button>
            )}
          </div>

          {/* Logout Row (Moved cleanly from TopAppBar) */}
          {onLogout && (
            <div className="rounded-2xl border border-border bg-card px-3 py-1">
              {logoutConfirm ? (
                <div className="grid grid-cols-2 gap-2 py-2">
                  <Button type="button" size="sm" variant="outline" onClick={() => setLogoutConfirm(false)}>
                    إلغاء
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    onClick={() => closeAnd(onLogout)}
                  >
                    <LogOut className="h-4 w-4" />
                    <span>تأكيد الخروج</span>
                  </Button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setLogoutConfirm(true)}
                  className="flex min-h-[46px] w-full items-center gap-2.5 text-right text-sm font-bold text-[var(--no)] cursor-pointer"
                >
                  <LogOut className="h-4.5 w-4.5" />
                  <span>تسجيل الخروج</span>
                </button>
              )}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
