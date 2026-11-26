import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ApiError, api } from '../api/client';
import type { BoardSummary, BoardTemplate } from '../api/types';
import { ImportBoardDialog } from '../components/board/ImportBoardDialog';
import { CountdownChip } from '../components/CountdownChip';
import { PageShell } from '../components/PageShell';
import { Button } from '../components/ui/button';
import { Card, CardContent } from '../components/ui/card';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../components/ui/dialog';
import { Input, Label } from '../components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { useCopy } from '../hooks/useCopy';
import { t, useT } from '../lib/i18n';
import { Trash2 } from 'lucide-react';
import { parseShareToken } from './landing/JoinBoardForm';

function boardPath(shareUrl: string): string {
  try {
    return new URL(shareUrl, globalThis.location?.origin ?? 'http://localhost').pathname;
  } catch {
    return shareUrl;
  }
}

export function Boards() {
  useT();
  const navigate = useNavigate();
  const location = useLocation();
  const [boards, setBoards] = useState<BoardSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [importing, setImporting] = useState(false);
  const { copied, copy } = useCopy();

  const load = useCallback(async () => {
    try {
      setBoards(await api.listBoards());
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) {
        navigate(`/auth?return=${encodeURIComponent(location.pathname + location.search)}`);
        return;
      }
      setError(cause instanceof ApiError ? cause.hint : t('common.error'));
    }
  }, [navigate, location.pathname, location.search]);

  useEffect(() => {
    void load();
  }, [load]);

  async function remove(board: BoardSummary) {
    if (!globalThis.confirm?.(t('boards.delete_confirm'))) return;
    try {
      await api.deleteBoard(board.id);
      setBoards((current) => current?.filter((item) => item.id !== board.id) ?? null);
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.hint : t('common.error'));
    }
  }

  const myBoards = boards?.filter((board) => board.role === 'creator') ?? [];
  const connected = boards?.filter((board) => board.role !== 'creator') ?? [];

  // The one-link story applies here too: paste a share link, land on the board.
  const [joinValue, setJoinValue] = useState('');
  const [joinError, setJoinError] = useState(false);
  function joinByLink(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const token = parseShareToken(joinValue);
    if (!token) {
      setJoinError(true);
      return;
    }
    setJoinError(false);
    navigate(`/b/${token}`);
  }

  return (
    <PageShell>
      <div className="flex flex-col gap-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">{t('boards.title')}</h1>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => setImporting(true)}>
              {t('boards.import')}
            </Button>
            <Button type="button" onClick={() => setCreating(true)}>
              {t('boards.new_board')}
            </Button>
          </div>
        </div>

        {error && (
          <p role="alert" className="rounded-md border border-border-muted p-2 text-sm text-ash">
            {error}
          </p>
        )}

        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_18rem] lg:items-start">
          <div className="flex flex-col gap-8">
            {boards === null && !error && (
              <p className="font-mono text-[11px] text-ash">{t('common.loading')}</p>
            )}

            <section className="flex flex-col gap-3" aria-labelledby="my-boards-heading">
              <h2 id="my-boards-heading" className="text-[13px] font-medium text-ash">
                {t('boards.my_boards')}
              </h2>
              {boards !== null && myBoards.length === 0 && (
                <p className="text-sm text-ash">{t('boards.empty')}</p>
              )}
              <ul className="flex flex-col gap-2">
                {myBoards.map((board) => (
                  <li key={board.id}>
                    <Card>
                      <CardContent className="flex flex-wrap items-center gap-3 p-4">
                        <div className="flex min-w-0 flex-1 flex-col gap-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="truncate text-[15px] font-medium">{board.name}</span>
                            <span className="rounded border border-border bg-surface-2 px-2 py-0.5 font-mono text-[11px] text-ash">
                              {board.archived ? t('boards.status_archived') : t('boards.status_active')}
                            </span>
                            {/* An archived board wears its Archived chip; the ACTIVE
                                countdown under it ("Archives in 10 days") described a
                                date already gone. Purge countdown lives on the board. */}
                            {!board.archived && <CountdownChip archiveAt={board.archive_at} />}
                          </div>
                          {typeof board.member_count === 'number' && (
                            <span className="font-mono text-[11px] text-mist">
                              {board.member_count === 1
                                ? t('boards.member_count_one')
                                : t('boards.member_count', { count: board.member_count })}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {board.share_url && (
                            <>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => void copy(board.share_url ?? '')}
                              >
                                {copied ? t('common.copied') : t('boards.copy_link')}
                              </Button>
                              <Link
                                to={boardPath(board.share_url)}
                                className="text-sm text-indigo underline-offset-4 hover:underline"
                              >
                                {t('boards.open')}
                              </Link>
                            </>
                          )}
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="danger-ink"
                            onClick={() => void remove(board)}
                          >
                            <Trash2 className="size-3.5" aria-hidden="true" />
                            {t('boards.delete_now')}
                          </Button>
                        </div>
                      </CardContent>
                    </Card>
                  </li>
                ))}
              </ul>
            </section>

            <section className="flex flex-col gap-3" aria-labelledby="connected-boards-heading">
              <h2 id="connected-boards-heading" className="text-[13px] font-medium text-ash">
                {t('boards.connected')}
              </h2>
              {boards !== null && connected.length === 0 && (
                <div className="flex flex-col gap-2 rounded-lg border border-dashed border-border bg-surface-muted p-4">
                  <p className="text-sm text-ash">{t('boards.empty_connected')}</p>
                  <form className="flex flex-wrap items-center gap-2" onSubmit={joinByLink} noValidate>
                    <label htmlFor="boards-join-link" className="text-xs text-mist">
                      {t('boards.join_label')}
                    </label>
                    <Input
                      id="boards-join-link"
                      value={joinValue}
                      onChange={(event) => setJoinValue(event.target.value)}
                      aria-invalid={joinError || undefined}
                      aria-describedby={joinError ? 'boards-join-error' : undefined}
                      placeholder={t('boards.join_placeholder')}
                      inputMode="url"
                      autoComplete="off"
                      spellCheck={false}
                      className="h-9 min-w-0 flex-1 font-mono text-sm"
                    />
                    <Button type="submit" variant="outline" size="sm">
                      {t('boards.join_action')}
                    </Button>
                    {joinError && (
                      <p id="boards-join-error" role="alert" className="w-full text-xs text-ash">
                        {t('boards.join_error')}
                      </p>
                    )}
                  </form>
                </div>
              )}
              <ul className="flex flex-col gap-2">
                {connected.map((board) => (
                  <li key={board.id}>
                    <Card>
                      <CardContent className="flex flex-wrap items-center gap-3 p-4">
                        <span className="min-w-0 flex-1 truncate text-[15px] font-medium">{board.name}</span>
                        <span className="rounded border border-border bg-surface-2 px-2 py-0.5 font-mono text-[11px] text-ash">
                          {board.role}
                        </span>
                        {board.archived && (
                          <span className="rounded border border-border bg-surface-2 px-2 py-0.5 font-mono text-[11px] text-ash">
                            {t('boards.status_archived')}
                          </span>
                        )}
                      </CardContent>
                    </Card>
                  </li>
                ))}
              </ul>
            </section>
          </div>

          <aside className="flex flex-col gap-3">
            <section className="rounded-lg border border-border-soft bg-surface p-5">
              <h2 className="mb-3 text-[13px] font-medium text-ash">{t('boards.overview')}</h2>
              <dl className="flex flex-col gap-2 text-sm">
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-ash">{t('boards.my_boards')}</dt>
                  <dd className="font-mono text-[13px] text-foreground">{myBoards.length}</dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-ash">{t('boards.connected')}</dt>
                  <dd className="font-mono text-[13px] text-foreground">{connected.length}</dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-ash">{t('boards.status_archived')}</dt>
                  <dd className="font-mono text-[13px] text-foreground">
                    {(boards ?? []).filter((board) => board.archived).length}
                  </dd>
                </div>
              </dl>
            </section>
            <section className="rounded-lg border border-border-soft bg-surface p-5">
              <h2 className="mb-2 text-[13px] font-medium text-ash">{t('account.agent')}</h2>
              <p className="text-xs leading-relaxed text-ash">{t('account.agent_hint')}</p>
              <Link
                to="/account"
                className="mt-3 inline-block text-sm text-indigo underline-offset-4 hover:underline"
              >
                {t('nav.account')}
              </Link>
            </section>
          </aside>
        </div>
      </div>

      <CreateBoardDialog
        open={creating}
        onOpenChange={setCreating}
        onCreated={(board) => setBoards((current) => [...(current ?? []), board])}
      />

      <ImportBoardDialog open={importing} onOpenChange={setImporting} />
    </PageShell>
  );
}

function CreateBoardDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (board: BoardSummary) => void;
}) {
  const [name, setName] = useState('');
  const [members, setMembers] = useState('');
  const [preset, setPreset] = useState('10');
  const [template, setTemplate] = useState<BoardTemplate>('classic');
  const [customDate, setCustomDate] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const names = members
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);
    if (!name.trim() || names.length === 0) {
      setError(t('boards.members_hint'));
      return;
    }
    setPending(true);
    setError(null);
    try {
      const board = await api.createBoard({
        name: name.trim(),
        members: names,
        ...(preset === 'never'
          ? { archive_after_days: null }
          : preset === 'custom'
            ? { archive_on: customDate || null }
            : { archive_after_days: Number(preset) }),
        ...(template !== 'classic' ? { template } : {}),
      });
      onCreated({
        id: board.id,
        name: board.name,
        role: 'creator',
        archived: board.archived,
        member_count: board.member_names.length,
        archive_at: board.archive_at,
        share_url: board.share_url,
      });
      setName('');
      setMembers('');
      setPreset('10');
      setTemplate('classic');
      setCustomDate('');
      onOpenChange(false);
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.hint : t('common.error'));
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('boards.create_title')}</DialogTitle>
        </DialogHeader>
        <form className="flex flex-col gap-3" onSubmit={submit}>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="board-name">{t('boards.name')}</Label>
            <Input id="board-name" value={name} onChange={(event) => setName(event.target.value)} required />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="board-members">{t('boards.members')}</Label>
            <Input
              id="board-members"
              value={members}
              onChange={(event) => setMembers(event.target.value)}
              placeholder={t('boards.members_placeholder')}
              required
            />
            <p className="font-mono text-[11px] text-mist">{t('boards.members_hint')}</p>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="board-archive">{t('boards.archive_after')}</Label>
            <Select value={preset} onValueChange={setPreset}>
              <SelectTrigger id="board-archive">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="10">{t('boards.archive_days_count', { days: 10 })}</SelectItem>
                <SelectItem value="20">{t('boards.archive_days_count', { days: 20 })}</SelectItem>
                <SelectItem value="30">{t('boards.archive_days_count', { days: 30 })}</SelectItem>
                <SelectItem value="never">{t('boards.archive_never')}</SelectItem>
                <SelectItem value="custom">{t('boards.archive_custom')}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="board-template">{t('boards.preset')}</Label>
            <Select value={template} onValueChange={(next) => setTemplate(next as BoardTemplate)}>
              <SelectTrigger id="board-template">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="classic">{t('boards.preset_classic')}</SelectItem>
                <SelectItem value="review">{t('boards.preset_review')}</SelectItem>
                <SelectItem value="blank">{t('boards.preset_blank')}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {preset === 'custom' && (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="board-custom-date">{t('boards.archive_custom')}</Label>
              <Input
                id="board-custom-date"
                type="date"
                value={customDate}
                onChange={(event) => setCustomDate(event.target.value)}
                required
              />
            </div>
          )}
          {error && (
            <p role="alert" className="text-sm text-ash">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" disabled={pending}>
              {t('boards.create')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
