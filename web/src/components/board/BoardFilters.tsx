import { useState } from 'react';
import { ListFilter, X } from 'lucide-react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { useT } from '../../lib/i18n';
import { cn } from '../../lib/utils';

export interface BoardFilterState {
  assignee: string;
  /** A card matches when it carries ANY of these tags (empty = no tag filter). */
  tags: string[];
  text: string;
}

export const EMPTY_FILTERS: BoardFilterState = { assignee: '', tags: [], text: '' };

/** Radix Select cannot hold an empty string value, so "no filter" gets a sentinel. */
const ANY = '__any__';

/**
 * Board filters — a labelled panel instead of three bare dropdowns.
 *
 * Round-2 pilot feedback: "the filter selector is not intuitive, you don't know
 * what does what". Three unlabelled selects in a row gave no hint of which one
 * filtered on people, which on tags, and which was a text box; the "All" default
 * was identical in two of them. Each control now carries its own label, the
 * panel states how many cards the filter leaves, and the active filters are
 * shown as removable chips so the board can never look empty for an unexplained
 * reason.
 */
export function BoardFilters({
  members,
  tags,
  value,
  shown,
  total,
  onChange,
}: {
  members: string[];
  tags: string[];
  value: BoardFilterState;
  shown: number;
  total: number;
  onChange: (next: BoardFilterState) => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const active = Boolean(value.assignee || value.tags.length > 0 || value.text);
  const count = Number(Boolean(value.assignee)) + value.tags.length + Number(Boolean(value.text));

  function set<K extends keyof BoardFilterState>(key: K, next: string) {
    onChange({ ...value, [key]: next });
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            size="sm"
            // Same family as Quick fill / Export / Board settings (round-3:
            // "align the filter button with the others"): outline at rest,
            // secondary once a filter is running.
            variant={active ? 'secondary' : 'outline'}
            aria-label={t('board.filter_open')}
            data-testid="board-filter-trigger"
            className="h-8"
          >
            <ListFilter className="size-3.5" aria-hidden="true" />
            {t('board.filter_open')}
            {active && (
              <span className="rounded-full bg-canvas px-1.5 font-mono text-[10px] text-foreground">
                {count}
              </span>
            )}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-[288px] p-3">
          <div className="flex flex-col gap-3">
            <p className="text-[13px] font-medium text-foreground">{t('board.filter_title')}</p>

            <div className="flex flex-col gap-1">
              <label htmlFor="filter-assignee" className="text-[11px] font-medium text-ash">
                {t('board.filter_assignee_label')}
              </label>
              <Select
                value={value.assignee || ANY}
                onValueChange={(next) => set('assignee', next === ANY ? '' : next)}
              >
                <SelectTrigger
                  id="filter-assignee"
                  aria-label={t('board.filter_assignee_label')}
                  className="h-8 text-xs"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ANY}>{t('board.filter_anyone')}</SelectItem>
                  {members.map((member) => (
                    <SelectItem key={member} value={member}>
                      {member}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1">
              <span id="filter-tag-label" className="text-[11px] font-medium text-ash">
                {t('board.filter_tag_label')}
              </span>
              {tags.length === 0 ? (
                <p className="text-[11px] text-mist">{t('board.filter_no_tags')}</p>
              ) : (
                /* Multi-choice (round-3): a card matches ANY selected tag. A
                   single-select forced the reader to run the filter once per
                   tag to answer "what is still open across these three". */
                <div
                  role="group"
                  aria-labelledby="filter-tag-label"
                  data-testid="filter-tag-group"
                  className="flex flex-wrap gap-1.5"
                >
                  {tags.map((tag) => {
                    const on = value.tags.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        role="checkbox"
                        aria-checked={on}
                        data-testid={`filter-tag-${tag}`}
                        onClick={() =>
                          onChange({
                            ...value,
                            tags: on ? value.tags.filter((item) => item !== tag) : [...value.tags, tag],
                          })
                        }
                        className={cn(
                          'rounded border px-1.5 py-0.5 text-[11px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50',
                          on
                            ? 'border-indigo bg-indigo/15 text-foreground'
                            : 'border-border text-ash hover:border-border-hover hover:text-foreground',
                        )}
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="filter-text" className="text-[11px] font-medium text-ash">
                {t('board.filter_text_label')}
              </label>
              <Input
                id="filter-text"
                aria-label={t('board.filter_text_label')}
                value={value.text}
                onChange={(event) => set('text', event.target.value)}
                placeholder={t('board.filter_text_hint')}
                className="h-8 text-xs"
              />
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-border-soft pt-2">
              <p className="font-mono text-[11px] text-ash" data-testid="filter-count">
                {t('board.filter_count', { shown, total })}
              </p>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={!active}
                onClick={() => onChange(EMPTY_FILTERS)}
              >
                {t('board.filter_reset')}
              </Button>
            </div>
          </div>
        </PopoverContent>
      </Popover>

      {active && (
        <div className="flex flex-wrap items-center gap-1.5" data-testid="active-filters">
          {value.assignee && (
            <FilterChip
              label={`${t('board.filter_assignee_label')}: ${value.assignee}`}
              onClear={() => set('assignee', '')}
            />
          )}
          {value.tags.map((tag) => (
            <FilterChip
              key={tag}
              label={`${t('board.filter_tag_label')}: ${tag}`}
              onClear={() => onChange({ ...value, tags: value.tags.filter((item) => item !== tag) })}
            />
          ))}
          {value.text && <FilterChip label={`"${value.text}"`} onClear={() => set('text', '')} />}
          <Button type="button" size="sm" variant="ghost" onClick={() => onChange(EMPTY_FILTERS)}>
            {t('board.filter_clear')}
          </Button>
        </div>
      )}
    </div>
  );
}

function FilterChip({ label, onClear }: { label: string; onClear: () => void }) {
  const t = useT();
  return (
    <span
      className={cn(
        'inline-flex max-w-[14rem] items-center gap-1 rounded border border-border bg-surface-2 px-1.5 py-0.5 text-[11px] text-ash',
      )}
    >
      <span className="truncate">{label}</span>
      <button
        type="button"
        aria-label={`${t('common.remove')} ${label}`}
        onClick={onClear}
        className="shrink-0 rounded-sm text-mist outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <X className="size-3" aria-hidden="true" />
      </button>
    </span>
  );
}
