import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Trash2 } from 'lucide-react';
import { ApiError, api } from '../api/client';
import type { BoardState, Connection } from '../api/types';
import { PageShell } from '../components/PageShell';
import { Button } from '../components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../components/ui/dialog';
import { Input, Label } from '../components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { AgentKeysCard } from '../components/settings/AgentKeysCard';
import { ConnectionsTable } from '../components/settings/ConnectionsTable';
import { MembersEditor } from '../components/settings/MembersEditor';
import { ShareCard } from '../components/settings/ShareCard';
import { TagPaletteEditor } from '../components/settings/TagPaletteEditor';
import { WebhookCard } from '../components/settings/WebhookCard';
import { useT } from '../lib/i18n';

export function BoardSettings() {
  const t = useT();
  const { token = '' } = useParams<{ token: string }>();
  const navigate = useNavigate();
  const [board, setBoard] = useState<BoardState | null>(null);
  const [connections, setConnections] = useState<Connection[]>([]);
  const [notCreator, setNotCreator] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const boards = await api.listBoards(token);
      const shareBoard = boards[0];
      if (!shareBoard) {
        setError(t('board.not_found_title'));
        return;
      }
      let sessionBoard: (typeof boards)[number] | undefined;
      try {
        const mine = await api.listBoards(null);
        sessionBoard = mine.find((item) => item.id === shareBoard.id);
      } catch {
        sessionBoard = undefined;
      }
      const rank = { ro: 0, rw: 1, creator: 2 } as const;
      const useSession = sessionBoard !== undefined && rank[sessionBoard.role] >= rank[shareBoard.role];
      const state = await api.boardState(shareBoard.id, useSession ? null : token);
      if (useSession && sessionBoard) state.level = sessionBoard.role;
      setBoard(state);
      const creator = state.level === 'creator';
      setNotCreator(!creator);
      if (creator) setConnections(await api.listConnections(shareBoard.id));
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.hint : t('common.error'));
    } finally {
      setLoading(false);
    }
  }, [token, t]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return (
      <PageShell>
        <p className="font-mono text-[11px] text-ash">{t('common.loading')}</p>
      </PageShell>
    );
  }

  if (!board) {
    return (
      <PageShell>
        <p role="alert" className="text-sm text-ash">
          {error ?? t('common.error')}
        </p>
      </PageShell>
    );
  }

  if (notCreator) {
    return (
      <PageShell>
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-1">
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">{t('settings.title')}</h1>
            <p className="text-sm text-ash">{t('settings.not_creator')}</p>
          </div>
          <TagPaletteEditor
            boardId={board.id}
            palette={board.tag_colors}
            readOnly
            onSaved={() => undefined}
          />
        </div>
      </PageShell>
    );
  }

  return (
    <PageShell>
      <div className="flex flex-col gap-5">
        <div>
          <Link
            to={`/b/${token}`}
            className="mb-2 inline-flex items-center gap-1.5 text-sm text-ash outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <ArrowLeft className="size-3.5" aria-hidden="true" />
            {board.name}
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">{t('settings.title')}</h1>
        </div>

        {board.archived && (
          <p className="rounded-md border border-border-muted bg-surface p-3 text-sm text-ash">
            {t('settings.archived_banner')}
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-ash">
            {error}
          </p>
        )}

        {/* Grouped sections: Access → Content → Integrations → Lifecycle, in
            usage order (the link is the reason the board exists; the delete
            button stays last). Same cards, same tests hooks — labels only. */}
        <SettingsGroup id="settings-group-access" label={t('settings.group_access')}>
          <ShareCard
            boardId={board.id}
            shareUrl={board.share_url}
            mode={board.share_mode}
            onChanged={(share) =>
              setBoard((current) =>
                current ? { ...current, share_url: share.share_url, share_mode: share.mode } : current,
              )
            }
          />
          <ConnectionsTable boardId={board.id} connections={connections} onChanged={setConnections} />
        </SettingsGroup>

        <SettingsGroup id="settings-group-content" label={t('settings.group_content')}>
          <MembersEditor
            boardId={board.id}
            members={board.member_names}
            onSaved={(members) =>
              setBoard((current) => (current ? { ...current, member_names: members } : current))
            }
          />
          <TagPaletteEditor
            boardId={board.id}
            palette={board.tag_colors}
            readOnly={false}
            onSaved={(palette) =>
              setBoard((current) => (current ? { ...current, tag_colors: palette } : current))
            }
          />
        </SettingsGroup>

        <SettingsGroup id="settings-group-integrations" label={t('settings.group_integrations')}>
          <AgentKeysCard boardId={board.id} />
          <WebhookCard boardId={board.id} />
        </SettingsGroup>

        <SettingsGroup id="settings-group-lifecycle" label={t('settings.group_lifecycle')}>
          <ArchiveCard
            board={board}
            onUpdated={(patch) => setBoard((current) => (current ? { ...current, ...patch } : current))}
          />
          <DangerZone
            board={board}
            onDeleted={() => navigate('/boards')}
            onError={(message) => setError(message)}
          />
        </SettingsGroup>
      </div>
    </PageShell>
  );
}

/** Cluster label above a settings group — matches the small section caps used on Boards. */
function SettingsGroup({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h2 id={id} className="pt-2 font-mono text-[11px] uppercase tracking-wider text-mist">
        {label}
      </h2>
      <div className="flex flex-col gap-4">{children}</div>
    </section>
  );
}

function ArchiveCard({
  board,
  onUpdated,
}: {
  board: BoardState;
  onUpdated: (patch: Partial<BoardState>) => void;
}) {
  const t = useT();
  const [preset, setPreset] = useState(board.archive_after_days ? String(board.archive_after_days) : 'never');
  const [customDate, setCustomDate] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      const updated = await api.updateBoardMeta(
        board.id,
        preset === 'custom'
          ? { archive_on: customDate || null }
          : { archive_after_days: preset === 'never' ? null : Number(preset) },
      );
      onUpdated({
        archive_after_days: updated.archive_after_days,
        archive_at: updated.archive_at,
        archived_at: updated.archived_at,
        archived: updated.archived_at !== null,
      });
      setError(null);
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.hint : t('common.error'));
    }
  }

  async function restore() {
    if (!globalThis.confirm?.(t('settings.restore_confirm'))) return;
    try {
      const updated = await api.restoreBoard(
        board.id,
        preset === 'custom'
          ? { archive_on: customDate || null }
          : { archive_after_days: preset === 'never' ? null : Number(preset) },
      );
      onUpdated({
        archived: false,
        archived_at: updated.archived_at,
        archive_at: updated.archive_at,
        archive_after_days: updated.archive_after_days,
      });
      setError(null);
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.hint : t('common.error'));
    }
  }

  return (
    <form onSubmit={save} className="flex flex-col gap-3 rounded-lg border border-border-soft bg-surface p-5">
      <h2 className="text-[13px] font-medium text-ash">{t('settings.archive')}</h2>
      {board.archive_at && (
        <p className="text-xs text-ash">
          {t('settings.archive_at', { date: new Date(board.archive_at).toLocaleDateString() })}
        </p>
      )}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="settings-archive-preset">{t('settings.archive_after')}</Label>
        <Select value={preset} onValueChange={setPreset}>
          <SelectTrigger id="settings-archive-preset">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="10">{t('boards.archive_days_count', { days: 10 })}</SelectItem>
            <SelectItem value="20">{t('boards.archive_days_count', { days: 20 })}</SelectItem>
            <SelectItem value="30">{t('boards.archive_days_count', { days: 30 })}</SelectItem>
            <SelectItem value="never">{t('settings.archive_never')}</SelectItem>
            <SelectItem value="custom">{t('settings.archive_custom')}</SelectItem>
          </SelectContent>
        </Select>
      </div>
      {preset === 'custom' && (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="settings-custom-date">{t('settings.archive_custom')}</Label>
          <Input
            id="settings-custom-date"
            type="date"
            value={customDate}
            onChange={(event) => setCustomDate(event.target.value)}
            required
          />
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm">
          {t('settings.save_archive')}
        </Button>
        {board.archived && (
          <Button type="button" size="sm" variant="outline" onClick={() => void restore()}>
            {t('settings.restore')}
          </Button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-xs text-ash">
          {error}
        </p>
      )}
    </form>
  );
}

function DangerZone({
  board,
  onDeleted,
  onError,
}: {
  board: BoardState;
  onDeleted: () => void;
  onError: (message: string) => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [confirmation, setConfirmation] = useState('');

  async function remove() {
    try {
      await api.deleteBoard(board.id);
      onDeleted();
    } catch (cause) {
      onError(cause instanceof ApiError ? cause.hint : t('common.error'));
    }
  }

  return (
    <section className="flex flex-col gap-2 rounded-lg border border-border-muted bg-surface-muted p-5">
      <h2 className="text-[13px] font-medium text-fg-muted">{t('settings.danger')}</h2>
      <p className="text-xs text-ash">{t('settings.delete_hint')}</p>
      <div>
        <Button type="button" variant="outline" className="danger-ink" onClick={() => setOpen(true)}>
          <Trash2 className="size-3.5" aria-hidden="true" />
          {t('settings.delete_now')}
        </Button>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('settings.delete_now')}</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            <p className="text-sm text-ash">{t('settings.delete_hint')}</p>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="delete-confirmation">{t('settings.type_name')}</Label>
              <Input
                id="delete-confirmation"
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
                placeholder={board.name}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                {t('settings.cancel')}
              </Button>
              <Button type="button" disabled={confirmation !== board.name} onClick={() => void remove()}>
                {t('settings.delete_forever')}
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
