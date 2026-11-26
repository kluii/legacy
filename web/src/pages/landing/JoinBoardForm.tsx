import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useT } from '../../lib/i18n';

const URL_TOKEN = /\/b\/([A-Za-z0-9_-]+)/;
const BARE_TOKEN = /^[A-Za-z0-9_-]+$/;

export function parseShareToken(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const match = trimmed.match(URL_TOKEN);
  if (match) return match[1];
  if (BARE_TOKEN.test(trimmed)) return trimmed;
  return null;
}

export function JoinBoardForm() {
  const t = useT();
  const navigate = useNavigate();
  const [value, setValue] = useState('');
  const [error, setError] = useState(false);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const token = parseShareToken(value);
    if (!token) {
      setError(true);
      return;
    }
    setError(false);
    navigate(`/b/${token}`);
  }

  return (
    <form className="kl-join" onSubmit={submit} noValidate>
      <label className="kl-join-label" htmlFor="kl-board-link">
        {t('landing.join_label')}
      </label>
      <div className="kl-join-row">
        <input
          id="kl-board-link"
          className="kl-input"
          value={value}
          onChange={(event) => {
            setValue(event.target.value);
            if (error) setError(false);
          }}
          placeholder={t('landing.join_placeholder')}
          aria-invalid={error || undefined}
          aria-describedby={error ? 'kl-join-error' : 'kl-join-note'}
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
        />
        <button type="submit" className="kl-btn kl-btn--ghost kl-join-submit">
          {t('landing.join_action')}
        </button>
      </div>
      {error ? (
        <p id="kl-join-error" className="kl-error" role="alert">
          {t('landing.join_error')}
        </p>
      ) : (
        <p id="kl-join-note" className="kl-note">
          {t('landing.cta_hint')}
        </p>
      )}
    </form>
  );
}
