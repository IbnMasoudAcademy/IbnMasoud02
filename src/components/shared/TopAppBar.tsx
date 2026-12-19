import { useState } from 'react';
import { Bell, ChevronDown, Eye, LogOut, Moon, Sun, WifiOff } from 'lucide-react';
import { FONT_LABEL_AR, type FontSizeKey, type ThemeMode } from '@/lib/theme';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';

interface TopAppBarProps {
  title: string;
  switcherLabel?: string;
  onOpenSwitcher?: () => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  fontSize: FontSizeKey;
  onCycleFontSize: () => void;
  unreadCount: number;
  onOpenNotifications: () => void;
  syncState?: 'saved' | 'pending' | 'offline';
  pendingCount?: number;
  previewBadge?: boolean;
  onExitPreview?: () => void;
  onLogout: () => void;
}

export function TopAppBar({
  title,
  switcherLabel,
  onOpenSwitcher,
  theme,
  onToggleTheme,
  fontSize,
  onCycleFontSize,
  unreadCount,
  onOpenNotifications,
  syncState = 'saved',
  pendingCount = 0,
  previewBadge = false,
  onExitPreview,
  onLogout,
}: TopAppBarProps) {
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const fontLabel = FONT_LABEL_AR[fontSize];

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-border bg-card/95 backdrop-blur-md safe-top no-print">
        {previewBadge && (
          <div className="flex flex-wrap items-center justify-between gap-2 bg-[var(--gold)] px-3 py-2 text-sm font-bold text-[#1D1500]">
            <div className="flex items-center gap-2">
              <Eye className="h-4 w-4 shrink-0" strokeWidth={1.9} />
              <span>وضع تجربة كطالب (معزول تماماً عن إحصاءات الطلاب)</span>
            </div>
            {onExitPreview && (
              <button
                type="button"
                onClick={onExitPreview}
                className="min-h-[44px] rounded-xl bg-black/15 px-3 py-1 text-sm font-bold hover:bg-black/25 cursor-pointer"
              >
                العودة للوحة المعلم
              </button>
            )}
          </div>
        )}

        <div className="mx-auto flex min-h-[60px] max-w-5xl items-center justify-between gap-2 px-2 sm:px-4">
          {/* Brand + Subject/Class Switcher */}
          <div className="flex flex-1 items-center gap-1.5 sm:gap-2 min-w-0">
            <img
              src="./icons/icon-192.png"
              alt="أكاديمية ابن مسعود"
              width={36}
              height={36}
              className="h-9 w-9 sm:h-9.5 sm:w-9.5 shrink-0 rounded-xl border border-border bg-white p-0.5 object-contain"
            />
            <div className="min-w-0 flex-1">
              {onOpenSwitcher && switcherLabel ? (
                <button
                  type="button"
                  onClick={onOpenSwitcher}
                  className="flex min-h-[44px] max-w-full sm:max-w-[270px] items-center gap-1 rounded-xl border border-border bg-muted/70 px-2 sm:px-3 py-1.5 text-sm font-bold text-foreground hover:bg-muted transition-colors cursor-pointer"
                  title="تبديل المادة / الفرقة"
                >
                  <span className="truncate">{switcherLabel}</span>
                  <ChevronDown className="h-4 w-4 shrink-0 text-[var(--g)]" strokeWidth={1.9} />
                </button>
              ) : (
                <span className="block truncate font-heading text-base font-bold text-foreground">{title}</span>
              )}
            </div>
          </div>

          {/* Utility Controls — WCAG 2.5.8 >= 44x44px tap targets + 8px gap */}
          <div className="flex items-center gap-2 shrink-0">
            {syncState === 'offline' ? (
              <span
                className="inline-flex items-center gap-1 rounded-full bg-[var(--nobg)] px-2.5 py-1 text-xs font-bold text-[var(--no)]"
                title="العمل دون إنترنت"
              >
                <WifiOff className="h-3.5 w-3.5" strokeWidth={1.9} />
                <span className="hidden sm:inline">غير متصل</span>
              </span>
            ) : syncState === 'pending' && pendingCount > 0 ? (
              <span
                className="inline-flex items-center gap-1 rounded-full bg-[var(--partbg)] px-2.5 py-1 text-xs font-bold text-[var(--part)]"
                title="جارٍ مزامنة التقدم"
              >
                <span className="h-2 w-2 rounded-full bg-[var(--part)] animate-pulse" />
                <span dir="ltr" className="tabular-nums">{pendingCount}</span>
              </span>
            ) : null}

            <button
              type="button"
              onClick={onCycleFontSize}
              className="inline-flex h-11 min-w-11 items-center justify-center rounded-xl border border-border/70 bg-muted/40 px-2 text-sm font-bold text-foreground hover:bg-muted transition-colors cursor-pointer"
              aria-label="تغيير حجم الخط"
              title="حجم الخط (ع- / ع / ع+)"
            >
              <span>{fontLabel}</span>
            </button>

            <button
              type="button"
              onClick={onToggleTheme}
              className="inline-flex h-11 w-11 items-center justify-center rounded-xl text-foreground hover:bg-muted transition-colors cursor-pointer"
              aria-label={theme === 'dark' ? 'الوضع النهاري' : 'الوضع الليلي'}
              title={theme === 'dark' ? 'الوضع النهاري' : 'الوضع الليلي'}
            >
              {theme === 'dark' ? (
                <Sun className="h-5 w-5 text-[var(--gold)]" strokeWidth={1.9} />
              ) : (
                <Moon className="h-5 w-5" strokeWidth={1.9} />
              )}
            </button>

            <button
              type="button"
              onClick={onOpenNotifications}
              className="relative inline-flex h-11 w-11 items-center justify-center rounded-xl text-foreground hover:bg-muted transition-colors cursor-pointer"
              aria-label="الإشعارات"
              title="الإشعارات اللحظية"
            >
              <Bell className="h-5 w-5" strokeWidth={1.9} />
              {unreadCount > 0 && (
                <span
                  dir="ltr"
                  className="absolute top-1.5 right-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--no)] px-1 text-[11px] font-bold text-white tabular-nums"
                >
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setLogoutConfirmOpen(true)}
              className="inline-flex h-11 w-11 items-center justify-center rounded-xl text-muted-foreground hover:bg-[var(--nobg)] hover:text-[var(--no)] transition-colors cursor-pointer"
              aria-label="تسجيل الخروج"
              title="تسجيل الخروج"
            >
              <LogOut className="h-5 w-5" strokeWidth={1.9} />
            </button>
          </div>
        </div>
      </header>

      {/* Explicit Logout Confirmation Dialog (Apple HIG equal-width buttons, error prevention) */}
      <Dialog open={logoutConfirmOpen} onOpenChange={setLogoutConfirmOpen}>
        <DialogContent
          title="تأكيد تسجيل الخروج"
          description="هل تريد تسجيل الخروج من حسابك الحالي على منصة أكاديمية ابن مسعود؟"
        >
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground leading-relaxed">
              تقدّمك الدراسي وملاحظاتك محفوظة بأمان، ويمكنك العودة في أي وقت برقم الجلوس أو الكود.
            </p>
            <div className="grid grid-cols-2 gap-3">
              <Button variant="outline" onClick={() => setLogoutConfirmOpen(false)}>
                إلغاء
              </Button>
              <Button
                variant="destructive"
                onClick={() => {
                  setLogoutConfirmOpen(false);
                  onLogout();
                }}
              >
                <LogOut className="h-4 w-4" strokeWidth={1.9} />
                <span>تسجيل الخروج</span>
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
