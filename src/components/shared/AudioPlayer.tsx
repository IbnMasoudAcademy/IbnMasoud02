import { useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, RotateCw, Volume2 } from 'lucide-react';
import { Button } from '@/components/ui/button';

const SPEEDS = [0.75, 1, 1.25, 1.5, 2];

function fmtTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

interface AudioPlayerProps {
  src: string;
  title?: string;
  initialPos?: number;
  onSavePosition?: (posSec: number) => void;
}

export function AudioPlayer({ src, title, initialPos = 0, onSavePosition }: AudioPlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(initialPos);
  const [duration, setDuration] = useState(0);
  const [speedIdx, setSpeedIdx] = useState(1); // 1x default
  const lastSavedRef = useRef(0);

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    el.playbackRate = SPEEDS[speedIdx];
  }, [speedIdx]);

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    const onLoaded = () => {
      setDuration(el.duration || 0);
      if (initialPos > 2 && initialPos < (el.duration || 99999)) {
        el.currentTime = initialPos;
        setCurrentTime(initialPos);
      }
    };
    const onTime = () => {
      setCurrentTime(el.currentTime);
      if (Math.abs(el.currentTime - lastSavedRef.current) >= 8) {
        lastSavedRef.current = el.currentTime;
        onSavePosition?.(Math.floor(el.currentTime));
      }
    };
    const onEnded = () => {
      setPlaying(false);
      onSavePosition?.(0);
    };
    el.addEventListener('loadedmetadata', onLoaded);
    el.addEventListener('timeupdate', onTime);
    el.addEventListener('ended', onEnded);
    return () => {
      el.removeEventListener('loadedmetadata', onLoaded);
      el.removeEventListener('timeupdate', onTime);
      el.removeEventListener('ended', onEnded);
    };
  }, [initialPos, onSavePosition, src]);

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el) return;
    if (playing) {
      el.pause();
      setPlaying(false);
      onSavePosition?.(Math.floor(el.currentTime));
    } else {
      el.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
    }
  };

  const skip = (delta: number) => {
    const el = audioRef.current;
    if (!el) return;
    el.currentTime = Math.max(0, Math.min(duration || 9999, el.currentTime + delta));
    setCurrentTime(el.currentTime);
  };

  const cycleSpeed = () => setSpeedIdx((i) => (i + 1) % SPEEDS.length);

  if (!src) return null;

  return (
    <div className="rounded-2xl border border-border bg-muted/60 p-3.5 space-y-2.5">
      <audio ref={audioRef} src={src} preload="metadata" />
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--g)]/15 text-[var(--g)]">
            <Volume2 className="h-4 w-4" />
          </span>
          <span className="truncate text-xs font-semibold text-foreground">{title || 'صوتية الدرس'}</span>
        </div>
        <button
          type="button"
          onClick={cycleSpeed}
          className="min-h-[34px] rounded-lg border border-border bg-card px-2.5 text-xs font-bold text-[var(--g)] hover:bg-muted cursor-pointer tabular-nums"
          title="تغيير سرعة التشغيل"
        >
          {SPEEDS[speedIdx]}x
        </button>
      </div>

      <div className="flex items-center gap-2">
        <Button size="icon" variant="default" className="h-10 w-10 rounded-full" onClick={togglePlay} aria-label={playing ? 'إيقاف مؤقت' : 'تشغيل'}>
          {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
        </Button>
        <Button size="icon" variant="ghost" className="h-9 w-9" onClick={() => skip(-15)} title="تراجع 15 ثانية">
          <RotateCw className="h-4 w-4" />
        </Button>
        <Button size="icon" variant="ghost" className="h-9 w-9" onClick={() => skip(15)} title="تقديم 15 ثانية">
          <RotateCcw className="h-4 w-4" />
        </Button>

        <div className="flex-1 flex flex-col gap-1">
          <input
            type="range"
            min={0}
            max={duration || 100}
            value={currentTime}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (audioRef.current) audioRef.current.currentTime = v;
              setCurrentTime(v);
            }}
            className="w-full accent-[var(--g)] cursor-pointer"
          />
          <div className="flex justify-between text-[11px] text-muted-foreground tabular-nums">
            <span>{fmtTime(currentTime)}</span>
            <span>{fmtTime(duration)}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
