import { useId, useState } from 'react';
import type { TagColor } from '../../api/types';
import { X } from 'lucide-react';
import { Input, Label } from '../ui/input';
import { TagChip } from '../TagChip';
import { useT } from '../../lib/i18n';

const MAX_TAGS = 8;

export function TagPicker({
  id,
  tags,
  palette,
  readOnly,
  onChange,
}: {
  id: string;
  tags: string[];
  palette: TagColor[];
  readOnly: boolean;
  onChange: (tags: string[]) => void;
}) {
  const t = useT();
  const listId = useId();
  const [draft, setDraft] = useState('');

  function add(raw: string) {
    const name = raw.trim().replace(/,$/, '').trim();
    if (!name || tags.includes(name) || tags.length >= MAX_TAGS) return;
    onChange([...tags, name]);
    setDraft('');
  }

  const colorFor = (name: string) => palette.find((tag) => tag.name === name)?.color;
  const suggestions = palette.filter((tag) => !tags.includes(tag.name));

  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{t('board.card_tags')}</Label>
      <div className="flex flex-wrap gap-1.5">
        {tags.map((tag) => (
          <span key={tag} className="inline-flex items-center gap-1">
            <TagChip tag={tag} color={colorFor(tag)} />
            {!readOnly && (
              <button
                type="button"
                aria-label={`${t('board.remove_tag')} ${tag}`}
                onClick={() => onChange(tags.filter((item) => item !== tag))}
                className="rounded-sm text-mist outline-none hover:text-ash focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                <X className="size-3" aria-hidden="true" />
              </button>
            )}
          </span>
        ))}
      </div>
      {!readOnly && tags.length < MAX_TAGS && (
        <>
          <Input
            id={id}
            value={draft}
            list={listId}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ',') {
                event.preventDefault();
                add(draft);
              } else if (event.key === 'Backspace' && !draft && tags.length > 0) {
                onChange(tags.slice(0, -1));
              }
            }}
            placeholder={t('board.tags_placeholder')}
            maxLength={32}
          />
          <datalist id={listId}>
            {suggestions.map((tag) => (
              <option key={tag.name} value={tag.name} />
            ))}
          </datalist>
        </>
      )}
    </div>
  );
}
