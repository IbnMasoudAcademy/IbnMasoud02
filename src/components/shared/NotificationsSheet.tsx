import { Bell, CheckCheck } from 'lucide-react';
import type { NotificationRow } from '@/lib/types';
import { formatArDate } from '@/lib/utils';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';

export function NotificationsSheet({
  open,
  onOpenChange,
  notifications,
  onMarkAllRead,
  onSelectNotification,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  notifications: NotificationRow[];
  onMarkAllRead: () => void;
  onSelectNotification?: (n: NotificationRow) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent sheet title="الإشعارات اللحظية" description="تحديثات الامتحانات والدروس والرسائل فور صدورها">
        <div className="space-y-3">
          {notifications.some((n) => !n.is_read) && (
            <div className="flex justify-end">
              <Button size="sm" variant="outline" onClick={onMarkAllRead}>
                <CheckCheck className="h-4 w-4" />
                <span>تحديد الكل كمقروء</span>
              </Button>
            </div>
          )}

          {notifications.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 text-center text-muted-foreground">
              <Bell className="h-8 w-8 mb-2 opacity-40" />
              <p className="text-sm font-medium">لا توجد إشعارات حالياً</p>
            </div>
          ) : (
            <div className="space-y-2">
              {notifications.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => {
                    onSelectNotification?.(n);
                    onOpenChange(false);
                  }}
                  className={`w-full rounded-2xl border p-3 text-right transition-colors cursor-pointer ${
                    n.is_read
                      ? 'border-border bg-card hover:bg-muted/50'
                      : 'border-[var(--g)]/30 bg-[var(--g)]/8 hover:bg-[var(--g)]/12'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-heading text-xs font-bold text-foreground">{n.title}</span>
                    {!n.is_read && <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--g)] mt-1" />}
                  </div>
                  {n.body && <p className="mt-1 text-xs text-muted-foreground leading-relaxed">{n.body}</p>}
                  <div className="mt-1.5 text-[10px] text-muted-foreground">{formatArDate(n.created_at)}</div>
                </button>
              ))}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
