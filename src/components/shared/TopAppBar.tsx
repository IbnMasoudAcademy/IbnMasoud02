import { useState } from 'react';
import { Bell, ChevronDown, Eye, LogOut, Moon, Settings, Sun, WifiOff, Wrench } from 'lucide-react';
import type { FontSizeKey, ThemeMode } from '@/lib/theme';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';

interface TopAppBarProps {
  title: string;
  switcherLabel?: string;
  onOpenSwitcher?: () => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  fontSize?: FontSizeKey;
  onCycleFontSize?: () => void;
  unreadCount: number;
  onOpenNotifications: () => void;
  onOpenTools?: () => void;
  onOpenSettings?: () => void;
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
  unreadCount,
  onOpenNotifications,
  onOpenTools,
  onOpenSettings,
  syncState = 'saved',
  pendingCount = 0,
  previewBadge = false,
  onExitPreview,
  onLogout,
}: TopAppBarProps) {
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);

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

        <div className="mx-auto flex min-h-[60px] max-w-5xl items-center justify-between gap-1.5 sm:gap-2 px-2 sm:px-4">
          {/* Brand + Subject/Class Switcher */}
          <div className="flex flex-1 items-center gap-1.5 sm:gap-2 min-w-0">
            <img
              src="./icons/icon-192.png"
              alt="أكاديمية ابن مسعود"
              width={36}
              height={36}
              className="h-8.5 w-8.5 sm:h-9.5 sm:w-9.5 shrink-0 rounded-xl border border-border bg-white p-0.5 object-contain"
            />
            <div className="min-w-0 flex-1">
              {onOpenSwitcher && switcherLabel ? (
                <button
                  type="button"
                  onClick={onOpenSwitcher}
                  className="flex min-h-[44px] max-w-full sm:max-w-[270px] items-center gap-1 rounded-xl border border-border bg-muted/70 px-2 sm:px-3 py-1.5 text-xs sm:text-sm font-bold text-foreground hover:bg-muted transition-colors cursor-pointer"
                  title="تبديل المادة / الفرقة"
                >
                  <span className="truncate">{switcherLabel}</span>
                  <ChevronDown className="h-4 w-4 shrink-0 text-[var(--g)]" strokeWidth={1.9} />
                </button>
              ) : (
                <span className="block truncate font-heading text-sm sm:text-base font-bold text-foreground">
                  {title}
                </span>
              )}
            </div>
          </div>

          {/* Compact Utility Controls — WCAG 2.5.8 >= 44x44px tap targets */}
          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            {syncState === 'offline' ? (
              <span
                className="inline-flex items-center gap-1 rounded-full bg-[var(--nobg)] px-2 py-1 text-[11px] font-bold text-[var(--no)]"
                title="العمل دون إنترنت"
              >
                <WifiOff className="h-3.5 w-3.5" strokeWidth={1.9} />
                <span className="hidden md:inline">غير متصل</span>
              </span>
            ) : syncState === 'pending' && pendingCount > 0 ? (
              <span
                className="inline-flex items-center gap-1 rounded-full bg-[var(--partbg)] px-2 py-1 text-[11px] font-bold text-[var(--part)]"
                title="جارٍ مزامنة التقدم"
              >
                <span className="h-2 w-2 rounded-full bg-[var(--part)] animate-pulse" />
                <span dir="ltr" className="tabular-nums">{pendingCount}</span>
              </span>
            ) : null}

            {/* Compact "أدوات" button consolidating secondary links & utilities */}
            {onOpenTools && (
              <button
                type="button"
                onClick={onOpenTools}
                className="inline-flex h-11 items-center gap-1.5 rounded-xl border border-border/80 bg-muted/50 px-2.5 text-xs font-bold text-foreground hover:border-[var(--g)] hover:bg-muted transition-colors cursor-pointer"
                aria-label="أدوات ومصادر إضافية"
                title="أدوات ومصادر إضافية"
              >
                <Wrench className="h-4 w-4 text-[var(--g)]" strokeWidth={1.9} />
                <span>أدوات</span>
              </button>
            )}

            {/* Settings button (⚙) right next to Tools */}
            {onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="inline-flex h-11 w-11 items-center justify-center rounded-xl text-foreground hover:bg-muted transition-colors cursor-pointer"
                aria-label="الإعدادات"
                title="الإعدادات والمظهر والخطوط"
              >
                <Settings className="h-5 w-5" strokeWidth={1.9} />
              </button>
            )}

            {/* Quick Dark/Light toggle on wider screens (also accessible inside Settings on all sizes) */}
            <button
              type="button"
              onClick={onToggleTheme}
              className="hidden sm:inline-flex h-11 w-11 items-center justify-center rounded-xl text-foreground hover:bg-muted transition-colors cursor-pointer"
              aria-label={theme === 'dark' ? 'الوضع النهاري' : 'الوضع الليلي'}
              title={theme === 'dark' ? 'الوضع النهاري' : 'الوضع الليلي'}
            >
              {theme === 'dark' ? (
                <Sun className="h-5 w-5 text-[var(--gold)]" strokeWidth={1.9} />
              ) : (
                <Moon className="h-5 w-5" strokeWidth={1.9} />
              )}
            </button>

            {/* Notifications Bell */}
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

            {/* Logout button */}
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

        {/* Non-blocking in-flow offline status strip (never overlaps Status Bar or blocks TopAppBar taps) */}
        {syncState === 'offline' && (
          <div
            role="status"
            className="flex items-center justify-center gap-1.5 border-t border-[var(--gold)]/40 bg-[var(--partbg)] px-3 py-1 text-[11px] font-bold text-[var(--part)]"
          >
            <WifiOff className="h-3.5 w-3.5 shrink-0" />
            <span>وضع عدم الاتصال — تقدّمك محفوظ محلياً وسيُزامن تلقائياً عند عودة الإنترنت</span>
          </div>
        )}
      </header>

      {/* Explicit Logout Confirmation Dialog */}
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
