import { useEffect, useState } from 'react';
import { ApiError, api } from '../../api/client';
import type { TagColor } from '../../api/types';
import { TagChip } from '../TagChip';
import { useT } from '../../lib/i18n';

export function TagPaletteEditor({
  boardId,
  palette,
  readOnly,
  onSaved,
}: {
  boardId: string;
  palette: TagColor[];
  readOnly: boolean;
  onSaved: (palette: TagColor[]) => void;
}) {
  const t = useT();
  const [colors, setColors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setColors(Object.fromEntries(palette.map((tag) => [tag.name, tag.color])));
  }, [palette]);

  async function save(name: string, color: string) {
    try {
      onSaved(await api.setTagColors(boardId, { [name]: color }));
      setError(null);
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.hint : t('common.error'));
    }
  }

  return (
    <section className="flex flex-col gap-3 rounded-lg border border-border-soft bg-surface p-5">
      <div className="flex flex-col gap-1">
        <h2 className="text-[13px] font-medium text-ash">{t('settings.tags')}</h2>
        <p className="text-xs text-ash">{t('settings.tags_hint')}</p>
      </div>
      {palette.length === 0 ? (
        <p className="text-sm text-ash">{t('settings.tags_empty')}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {palette.map((tag) => (
            <li
              key={tag.name}
              className="flex items-center justify-between gap-3 rounded-md border border-border-soft px-3 py-2"
            >
              <TagChip tag={tag.name} color={colors[tag.name] ?? tag.color} />
              {readOnly ? (
                <span className="font-mono text-[11px] text-ash">{tag.color}</span>
              ) : (
                <span className="flex items-center gap-2">
                  <input
                    type="color"
                    aria-label={`${t('settings.tag_color')} ${tag.name}`}
                    value={colors[tag.name] ?? tag.color}
                    onChange={(event) => {
                      const color = event.target.value;
                      setColors((current) => ({ ...current, [tag.name]: color }));
                    }}
                    onBlur={(event) => void save(tag.name, event.target.value)}
                    className="size-7 cursor-pointer rounded-sm border border-border-muted bg-transparent p-0"
                  />
                  <span className="font-mono text-[11px] text-ash">{colors[tag.name] ?? tag.color}</span>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" className="text-xs text-ash">
          {error}
        </p>
      )}
    </section>
  );
}
