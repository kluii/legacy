import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError, api } from '../../api/client';
import type { BoardImportResult, TrelloImportReport } from '../../api/types';
import { useT } from '../../lib/i18n';
import { Button } from '../ui/button';
import { useAsciiFrames } from '../../lib/ascii-loaders';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { Input, Label } from '../ui/input';

const MAX_BYTES = 5 * 1024 * 1024;

function readText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}

export type ImportReportState = {
  imported: BoardImportResult['imported'];
  losses: BoardImportResult['losses'];
};

function boardPath(shareUrl: string): string {
  try {
    return new URL(shareUrl, globalThis.location?.origin ?? 'http://localhost').pathname;
  } catch {
    return shareUrl;
  }
}

function Report({ report }: { report: TrelloImportReport }) {
  const t = useT();
  return (
    <div
      data-testid="import-report"
      className="flex flex-col gap-2 rounded-md border border-border bg-canvas p-3"
    >
      <p className="text-sm font-medium text-foreground">{report.board_name}</p>
      <p className="font-mono text-[11px] text-ash">
        {t('boards.import_report', {
          columns: report.columns,
          cards: report.cards,
          labels: report.labels,
          members: report.members,
          comments: report.comments,
        })}
      </p>
      <div className="flex flex-col gap-1">
        <span className="text-[13px] font-medium text-ash">{t('boards.import_losses')}</span>
        {report.losses.length === 0 ? (
          <span className="text-xs text-ash">{t('boards.import_no_losses')}</span>
        ) : (
          <ul className="max-h-40 overflow-y-auto font-mono text-[11px] text-ash">
            {report.losses.map((loss, index) => (
              <li key={`${loss.item}-${index}`} className="border-t border-border-soft py-1 first:border-t-0">
                <span>{loss.item}</span> — <span>{loss.reason}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {report.notes.length > 0 && (
        <div className="flex flex-col gap-1">
          <span className="text-[13px] font-medium text-ash">{t('boards.import_notes')}</span>
          <ul className="max-h-40 overflow-y-auto font-mono text-[11px] text-ash">
            {report.notes.map((note, index) => (
              <li key={`${note}-${index}`} className="border-t border-border-soft py-1 first:border-t-0">
                {note}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function ImportBoardDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const navigate = useNavigate();
  const [source, setSource] = useState<'klui' | 'trello'>('klui');
  const [data, setData] = useState<unknown>(null);
  const [report, setReport] = useState<TrelloImportReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const spinFrame = useAsciiFrames(['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏']);

  function reset() {
    setSource('klui');
    setData(null);
    setReport(null);
    setError(null);
    setPending(false);
  }

  async function pick(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    setData(null);
    setReport(null);
    setError(null);
    if (!file) return;
    if (file.size > MAX_BYTES) {
      setError(t('boards.import_too_large'));
      return;
    }
    try {
      setData(JSON.parse(await readText(file)));
    } catch {
      setError(t('boards.import_invalid'));
    }
  }

  function finish(result: BoardImportResult) {
    const state: ImportReportState = { imported: result.imported, losses: result.losses };
    onOpenChange(false);
    reset();
    navigate(boardPath(result.board.share_url ?? `/b/${result.board.id}`), { state });
  }

  async function preview() {
    if (data === null) return;
    setPending(true);
    setError(null);
    try {
      setReport(await api.previewTrelloImport(data));
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.hint : t('common.error'));
    } finally {
      setPending(false);
    }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (data === null) return;
    setPending(true);
    setError(null);
    try {
      finish(source === 'klui' ? await api.importKluiBoard({ data }) : await api.importTrelloBoard({ data }));
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.hint : t('common.error'));
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('boards.import_title')}</DialogTitle>
        </DialogHeader>
        <form className="flex flex-col gap-3" onSubmit={submit}>
          <p className="text-sm text-ash">{t('boards.import_hint')}</p>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="import-source">{t('boards.import_format')}</Label>
            <select
              id="import-source"
              value={source}
              onChange={(event) => {
                setSource(event.target.value as 'klui' | 'trello');
                setData(null);
                setReport(null);
                setError(null);
              }}
              className="h-10 rounded-md border border-input bg-canvas px-3 text-sm text-foreground outline-none transition-colors hover:border-border-hover focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
            >
              <option value="klui">{t('boards.import_format_klui')}</option>
              <option value="trello">{t('boards.import_format_trello')}</option>
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="import-file">{t('boards.import_file')}</Label>
            <Input
              id="import-file"
              type="file"
              accept=".json,application/json"
              disabled={pending}
              onChange={(event) => void pick(event)}
            />
          </div>

          {report && <Report report={report} />}

          {error && (
            <p role="alert" className="rounded-md border border-border-muted p-2 text-sm text-ash">
              {error}
            </p>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                reset();
                onOpenChange(false);
              }}
            >
              {t('common.cancel')}
            </Button>
            {source === 'trello' && !report ? (
              <Button type="button" disabled={data === null || pending} onClick={() => void preview()}>
                {t('boards.import_preview')}
              </Button>
            ) : (
              <Button type="submit" disabled={data === null || pending}>
                {pending ? (
                  <span aria-hidden="true" className="tabular-nums">
                    {spinFrame}…
                  </span>
                ) : source === 'trello' ? (
                  t('boards.import_confirm')
                ) : (
                  t('boards.import_submit')
                )}
              </Button>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
