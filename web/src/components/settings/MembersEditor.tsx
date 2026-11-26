import { useEffect, useState } from 'react';
import { ApiError, api } from '../../api/client';
import type { MemberName } from '../../api/types';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { useT } from '../../lib/i18n';

export function MembersEditor({
  boardId,
  members,
  onSaved,
}: {
  boardId: string;
  members: MemberName[];
  onSaved: (members: MemberName[]) => void;
}) {
  const t = useT();
  const [names, setNames] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    setNames([...members].sort((a, b) => a.position - b.position).map((member) => member.name));
  }, [members]);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const clean = names.map((name) => name.trim()).filter(Boolean);
    try {
      const result = await api.setMembers(boardId, clean);
      onSaved(result.member_names);
      setError(null);
      setStatus(t('settings.saved'));
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.hint : t('common.error'));
    }
  }

  return (
    <form onSubmit={save} className="flex flex-col gap-3 rounded-lg border border-border-soft bg-surface p-5">
      <h2 className="text-[13px] font-medium text-ash">{t('settings.members')}</h2>
      <p className="text-[13px] text-ash">{t('settings.members_hint')}</p>
      <ul className="flex flex-col gap-2">
        {names.map((name, index) => (
          <li key={index} className="flex items-center gap-2">
            <Input
              aria-label={t('settings.member_name')}
              value={name}
              onChange={(event) =>
                setNames((current) =>
                  current.map((item, position) => (position === index ? event.target.value : item)),
                )
              }
            />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={`${t('common.remove')} ${name}`}
              onClick={() => setNames((current) => current.filter((_, position) => position !== index))}
            >
              {t('common.remove')}
            </Button>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setNames((current) => [...current, ''])}
        >
          {t('settings.add_member')}
        </Button>
        <Button type="submit" size="sm">
          {t('settings.save_members')}
        </Button>
        {status && (
          <span role="status" className="text-[13px] text-ash">
            {status}
          </span>
        )}
      </div>
      {error && (
        <p role="alert" className="text-[13px] text-ash">
          {error}
        </p>
      )}
    </form>
  );
}
