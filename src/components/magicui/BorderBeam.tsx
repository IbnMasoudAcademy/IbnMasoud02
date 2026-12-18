import { cn } from '@/lib/utils';

export function BorderBeam({
  className,
  duration = 9,
  colorFrom = '#C89B3C',
  colorTo = '#3FCF95',
}: {
  className?: string;
  duration?: number;
  colorFrom?: string;
  colorTo?: string;
}) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'pointer-events-none absolute inset-0 rounded-[inherit] border border-transparent [mask-clip:padding-box,border-box] [mask-composite:intersect] [mask-image:linear-gradient(transparent,transparent),linear-gradient(#000,#000)]',
        className
      )}
    >
      <div
        className="animate-border-beam absolute aspect-square w-24"
        style={{
          offsetPath: 'rect(0 auto auto 0 round 16px)',
          background: `linear-gradient(to left, ${colorFrom}, ${colorTo}, transparent)`,
          ['--duration' as string]: `${duration}s`,
        }}
      />
    </div>
  );
}
