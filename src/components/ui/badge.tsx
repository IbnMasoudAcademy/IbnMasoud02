import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold transition-colors whitespace-nowrap',
  {
    variants: {
      variant: {
        default: 'bg-[var(--g)]/12 text-[var(--g)] border border-[var(--g)]/20',
        solid: 'bg-[var(--g)] text-[var(--onG)]',
        gold: 'bg-[var(--partbg)] text-[var(--part)] border border-[var(--gold)]/30',
        success: 'bg-[var(--okbg)] text-[var(--ok)]',
        danger: 'bg-[var(--nobg)] text-[var(--no)]',
        muted: 'bg-muted text-muted-foreground border border-border',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
