import { useEffect, useState } from 'react';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { cn } from './utils';

/**
 * Home-grown ASCII loaders (Will's direction, 2026-10-23) — deliberately NOT a
 * third-party canvas player: JSX text in the app's mono font, colors via
 * semantic tokens (theme toggles repaint for free), real DOM text (screen
 * readers get the aria-label), prefers-reduced-motion shows a static frame.
 */

const BRAILLE = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
const BAR = [
  '░░░░░░░░',
  '━░░░░░░░',
  '██░░░░░░',
  '███░░░░░',
  '████░░░░',
  '█████░░░',
  '██████░░',
  '███████░',
  '████████',
];

export function useAsciiFrames(frames: readonly string[], ms = 90): string {
  const reduced = useReducedMotion();
  const [index, setIndex] = useState(0);
  useEffect(() => {
    if (reduced) return;
    const timer = setInterval(() => setIndex((i) => (i + 1) % frames.length), ms);
    return () => clearInterval(timer);
  }, [frames, ms, reduced]);
  return reduced ? frames[0] : frames[index];
}

/** Dot spinner for short in-page waits (session check, test delivery, key gen…). */
export function AsciiSpinner({ label }: { label: string }) {
  const frame = useAsciiFrames(BRAILLE);
  return (
    <span
      role="status"
      aria-label={label}
      className="inline-flex items-center gap-2 font-mono text-[11px] text-mist"
    >
      <span aria-hidden="true" className="tabular-nums">
        {frame}
      </span>
      {label}
    </span>
  );
}

/** Progress bar for uploads/exports — `value` 0..1, ASCII only. */
export function AsciiBar({ label, value }: { label: string; value: number }) {
  const filled = Math.min(BAR.length, Math.max(1, Math.round(value * BAR.length)));
  const frame = BAR[filled - 1];
  return (
    <span
      role="status"
      aria-label={label}
      className="inline-flex items-center gap-2 font-mono text-[11px] text-mist"
    >
      <span aria-hidden="true" className="whitespace-pre">
        {frame}
      </span>
      {label}
    </span>
  );
}

/**
 * Board-page skeleton: three ghost columns whose card rows pulse (the ASCII
 * cousin of the reference skeleton-loader mock). Pure characters + one Tailwind
 * pulse with per-row delays — no extra CSS, theme-aware via tokens.
 */
const GHOST_ROW = '▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒';

export function AsciiBoardSkeleton({ label }: { label: string }) {
  const reduced = useReducedMotion();
  return (
    <div
      role="status"
      aria-label={label}
      className="flex gap-3 overflow-x-auto font-mono text-[11px] leading-relaxed"
      data-testid="board-skeleton"
    >
      {[0, 1, 2].map((column) => (
        <div key={column} className="w-56 shrink-0 border border-border-soft p-2" aria-hidden="true">
          <div className="mb-2 text-mist">┌ {column === 0 ? '·····' : '·····'} ··· ┐</div>
          <div className="flex flex-col gap-1.5">
            {[0, 1, 2, 3].map((row) => {
              const visible = column + row < 4;
              return visible ? (
                <div
                  key={row}
                  className={cn('whitespace-pre text-surface-2', !reduced && 'animate-pulse')}
                  style={{ animationDelay: `${((column * 4 + row) % 5) * 0.25}s` }}
                >
                  {GHOST_ROW}
                </div>
              ) : null;
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
