import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { scrollInputIntoView } from '@/lib/nativeAndroid';

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

export function DialogContent({
  className,
  children,
  title,
  description,
  sheet = false,
  preventOutsideClose = false,
  hideClose = false,
  onPointerDownOutside,
  onInteractOutside,
  onEscapeKeyDown,
  ...props
}: React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & {
  title?: string;
  description?: string;
  sheet?: boolean;
  preventOutsideClose?: boolean;
  hideClose?: boolean;
}) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] data-[state=open]:animate-in data-[state=closed]:animate-out" />
      <DialogPrimitive.Content
        data-prevent-outside-close={preventOutsideClose ? 'true' : undefined}
        onFocusCapture={(e) => {
          if (
            sheet &&
            e.target instanceof HTMLElement &&
            (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')
          ) {
            scrollInputIntoView(e.target);
          }
        }}
        onPointerDownOutside={(e) => {
          if (preventOutsideClose) e.preventDefault();
          onPointerDownOutside?.(e);
        }}
        onInteractOutside={(e) => {
          if (preventOutsideClose) e.preventDefault();
          onInteractOutside?.(e);
        }}
        onEscapeKeyDown={(e) => {
          if (preventOutsideClose) e.preventDefault();
          onEscapeKeyDown?.(e);
        }}
        className={cn(
          'fixed z-50 bg-card text-foreground border border-border shadow-2xl outline-none flex flex-col max-h-[90dvh]',
          sheet
            ? 'inset-x-0 bottom-0 rounded-t-3xl sm:inset-auto sm:top-1/2 sm:left-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 sm:w-full sm:max-w-lg sm:rounded-2xl safe-bottom'
            : 'top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[calc(100vw-2rem)] max-w-lg rounded-2xl',
          className
        )}
        {...props}
      >
        {sheet && (
          <div className="mx-auto mt-2.5 h-1.5 w-12 rounded-full bg-border sm:hidden shrink-0" />
        )}
        <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-3.5 shrink-0">
          <div className="min-w-0">
            {title && (
              <DialogPrimitive.Title className="font-heading text-base font-bold text-foreground">
                {title}
              </DialogPrimitive.Title>
            )}
            {description && (
              <DialogPrimitive.Description className="mt-0.5 text-xs text-muted-foreground">
                {description}
              </DialogPrimitive.Description>
            )}
          </div>
          {!hideClose && (
            <DialogPrimitive.Close
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-muted-foreground hover:bg-muted hover:text-foreground transition-colors cursor-pointer"
              aria-label="إغلاق"
            >
              <X className="h-5 w-5" />
            </DialogPrimitive.Close>
          )}
        </div>
        <div className="overflow-y-auto px-4 py-4 flex-1">{children}</div>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}
