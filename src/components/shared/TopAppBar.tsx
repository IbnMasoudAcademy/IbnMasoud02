import { Bell, ChevronDown, Eye, Moon, Sun, WifiOff, Wrench } from 'lucide-react';
import type { FontSizeKey, ThemeMode } from '@/lib/theme';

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
  onLogout?: () => void;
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
  syncState = 'saved',
  pendingCount = 0,
  previewBadge = false,
  onExitPreview,
}: TopAppBarProps) {
  return (
    <header className="sticky top-0 z-40 border-b border-border bg-card/95 backdrop-blur-md safe-top no-print">
      {previewBadge && (
        <div className="flex flex-wrap items-center justify-between gap-2 bg-[var(--gold)] px-3 py-2 text-sm font-bold text-[#1D1500]">
          <div className="flex items-center gap-2">
            <Eye className="h-4 w-4 shrink-0" strokeWidth={1.9} />
            <span>وضع معاينة كطالب</span>
          </div>
          {onExitPreview && (
            <button
              type="button"
              onClick={onExitPreview}
              className="min-h-[40px] rounded-xl bg-black/15 px-3 py-1 text-xs font-bold hover:bg-black/25 cursor-pointer"
            >
              العودة للوحة المعلم
            </button>
          )}
        </div>
      )}

      {/* Top Bar: Subject Switcher right; Quick Dark/Light toggle, Notifications 🔔, and «أدوات» left */}
      <div className="mx-auto flex min-h-[58px] max-w-5xl items-center justify-between gap-1.5 sm:gap-2 px-2 sm:px-4">
        {/* Right: Brand + Subject/Class Switcher */}
        <div className="flex flex-1 items-center gap-1.5 sm:gap-2 min-w-0">
          <img
            src="./icons/icon-192.png"
            alt="أكاديمية ابن مسعود"
            width={34}
            height={34}
            className="h-8 w-8 sm:h-8.5 sm:w-8.5 shrink-0 rounded-xl border border-border bg-white p-0.5 object-contain"
          />
          <div className="min-w-0 flex-1">
            {onOpenSwitcher && switcherLabel ? (
              <button
                type="button"
                onClick={onOpenSwitcher}
                className="flex min-h-[42px] sm:min-h-[44px] max-w-full sm:max-w-[280px] items-center gap-1 sm:gap-1.5 rounded-xl border border-border bg-muted/70 px-2 sm:px-3 py-1.5 text-xs sm:text-sm font-bold text-foreground hover:bg-muted transition-colors cursor-pointer"
                title="تبديل المادة"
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

        {/* Left Controls */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          {syncState === 'pending' && pendingCount > 0 && (
            <span
              className="inline-flex items-center gap-1 rounded-full bg-[var(--partbg)] px-2 py-1 text-[11px] font-bold text-[var(--part)]"
              title="مزامنة معلّقة"
            >
              <span className="h-2 w-2 rounded-full bg-[var(--part)] animate-pulse" />
              <span dir="ltr" className="tabular-nums">{pendingCount}</span>
            </span>
          )}

          {/* Quick Sun/Moon Toggle visible on BOTH Mobile and Desktop */}
          <button
            type="button"
            onClick={onToggleTheme}
            className="inline-flex h-10 w-10 sm:h-11 sm:w-11 items-center justify-center rounded-xl text-foreground hover:bg-muted transition-colors cursor-pointer"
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
            className="relative inline-flex h-10 w-10 sm:h-11 sm:w-11 items-center justify-center rounded-xl text-foreground hover:bg-muted transition-colors cursor-pointer"
            aria-label="الإشعارات"
            title="الإشعارات"
          >
            <Bell className="h-5 w-5" strokeWidth={1.9} />
            {unreadCount > 0 && (
              <span
                dir="ltr"
                className="absolute top-1 right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--no)] px-1 text-[11px] font-bold text-white tabular-nums"
              >
                {unreadCount > 9 ? '9+' : unreadCount}
              </span>
            )}
          </button>

          {/* Compact «أدوات» button (houses Settings, Logout, Resources & Quick Tools) */}
          {onOpenTools && (
            <button
              type="button"
              onClick={onOpenTools}
              className="inline-flex h-10 sm:h-11 items-center gap-1 sm:gap-1.5 rounded-xl border border-border/80 bg-muted/50 px-2.5 sm:px-3 text-xs font-bold text-foreground hover:border-[var(--g)] hover:bg-muted transition-colors cursor-pointer"
              aria-label="أدوات"
              title="أدوات"
            >
              <Wrench className="h-4 w-4 text-[var(--g)]" strokeWidth={1.9} />
              <span>أدوات</span>
            </button>
          )}
        </div>
      </div>

      {/* Non-blocking in-flow offline status strip */}
      {syncState === 'offline' && (
        <div
          role="status"
          className="flex items-center justify-center gap-1.5 border-t border-[var(--gold)]/40 bg-[var(--partbg)] px-3 py-1 text-[11px] font-bold text-[var(--part)]"
        >
          <WifiOff className="h-3.5 w-3.5 shrink-0" />
          <span>غير متصل — تقدّمك محفوظ محلياً</span>
        </div>
      )}
    </header>
  );
}
