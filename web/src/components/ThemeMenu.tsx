import { useEffect, useState } from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import { applyTheme, getScheme, setScheme, type Scheme } from '../lib/color-scheme';
import { t } from '../lib/i18n';
import { cn } from '../lib/utils';

const OPTIONS: { value: Scheme; icon: typeof Sun }[] = [
  { value: 'dark', icon: Moon },
  { value: 'light', icon: Sun },
  { value: 'system', icon: Monitor },
];

/**
 * Theme switch in the header, for EVERYONE.
 *
 * Round-2 pilot feedback: "no need of an account to switch theme". The control
 * used to live inside the account popover, so an anonymous visitor opening a
 * share link was stuck on whatever the boot script picked. It is now its own
 * button next to the language switch — the preference is localStorage-only, so
 * it never needed a session in the first place.
 */
export function ThemeMenu() {
  const [scheme, setSchemeState] = useState<Scheme>(() => getScheme());
  const [open, setOpen] = useState(false);

  // Another tab (or the boot script) may have changed it; re-read on mount.
  useEffect(() => {
    setSchemeState(getScheme());
  }, []);

  function choose(next: Scheme) {
    setScheme(next);
    applyTheme(next);
    setSchemeState(next);
  }

  const Current = OPTIONS.find((option) => option.value === scheme)?.icon ?? Moon;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={t('nav.theme')}
          title={t('nav.theme')}
          className="flex size-8 items-center justify-center rounded-full text-ash outline-none transition-colors hover:bg-surface-2 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <Current className="size-4" aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[176px] p-1">
        <div role="radiogroup" aria-label={t('nav.theme')}>
          {OPTIONS.map(({ value, icon: Icon }) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={scheme === value}
              onClick={() => {
                choose(value);
                setOpen(false);
              }}
              className={cn(
                'flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-[13px] outline-none transition-colors hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-ring/50',
                scheme === value ? 'text-foreground' : 'text-ash',
              )}
            >
              <Icon className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="flex-1">{t(`nav.theme_${value}`)}</span>
              <span aria-hidden="true" className="text-indigo">
                {scheme === value ? '✓' : ''}
              </span>
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
