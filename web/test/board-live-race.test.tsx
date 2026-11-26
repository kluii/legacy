import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BoardState, Card, Column } from '../src/api/types';
import { Board } from '../src/pages/Board';
import { deferredResponse, jsonResponse, mockFetch } from './helpers';

/**
 * Pilot feedback (2026-10-21): through a slow tunnel the SSE echo of a mutation
 * can land BEFORE the POST response resolves. A blind append after that response
 * renders the entity twice. These tests replay that exact ordering: the stream
 * stays open, the echo is injected while the POST is still pending, then the
 * POST resolves — the DOM must end with exactly one node.
 */

const column = (overrides: Partial<Column> = {}): Column => ({
  id: 'c9',
  name: 'Fresh',
  position: 3072,
  ...overrides,
});

const card = (overrides: Partial<Card>): Card => ({
  id: 'card-9',
  column_id: 'c1',
  title: 'Echoed card',
  description: null,
  assignee: null,
  tags: [],
  due_at: null,
  done: false,
  position: 3072,
  created_at: '2026-10-21T00:00:00.000Z',
  updated_at: '2026-10-21T00:00:00.000Z',
  ...overrides,
});

const baseState: BoardState = {
  id: 'b1',
  name: 'Launch',
  level: 'rw',
  archived: false,
  archive_after_days: 10,
  archive_at: '2026-11-01T00:00:00.000Z',
  archived_at: null,
  columns: [
    { id: 'c1', name: 'To Do', position: 1024 },
    { id: 'c2', name: 'Done', position: 2048 },
  ],
  cards: [],
  member_names: [{ name: 'alice', position: 0 }],
  tag_colors: [],
};

function makeStream() {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream({
    start(c) {
      controller = c;
    },
  });
  const response = new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
  return {
    response,
    emit: (chunk: string) => controller.enqueue(new TextEncoder().encode(chunk)),
  };
}

function renderBoard() {
  render(
    <MemoryRouter initialEntries={['/b/sl_token']}>
      <Routes>
        <Route path="/b/:token" element={<Board />} />
        <Route path="/auth*" element={<div>auth-route</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('live board mutation races (pilot-feedback round)', () => {
  it('a POST /columns response arriving AFTER its SSE echo must not duplicate the column', async () => {
    const stream = makeStream();
    const pendingColumns = deferredResponse(column());
    mockFetch({
      'GET /api/v1/me': jsonResponse({ error: 'unauthorized', hint: 'anon' }, 401),
      'GET /api/v1/boards': [
        { id: 'b1', name: 'Launch', role: 'creator', share_url: 'https://klui.test/b/sl_token' },
      ],
      'GET /api/v1/boards/b1/state': jsonResponse(baseState),
      'POST /api/v1/boards/b1/columns': () => pendingColumns.promise,
      'GET /api/v1/boards/b1/events': stream.response,
    });

    renderBoard();
    await screen.findByText('To Do');

    fireEvent.click(screen.getByRole('button', { name: /add column/i }));
    fireEvent.change(screen.getByPlaceholderText(/column|colonne/i), { target: { value: 'Fresh' } });
    fireEvent.submit(screen.getByRole('button', { name: /^[Aa]dd$/ }).closest('form')!);

    // The SSE echo lands while the POST is still in flight:
    stream.emit(`event: column.created\ndata: ${JSON.stringify({ column: column() })}\n\n`);
    await waitFor(() => expect(screen.getByText('Fresh')).toBeInTheDocument());
    expect(screen.getAllByText('Fresh')).toHaveLength(1);

    // Now the POST resolves — the former blind append must NOT add a second node.
    pendingColumns.resolve();
    await waitFor(() => expect(screen.getAllByText('Fresh')).toHaveLength(1));
    expect(screen.getAllByText('Fresh')).toHaveLength(1);
  });

  it('a bulk card response arriving AFTER card.created echoes must not duplicate cards', async () => {
    const stream = makeStream();
    const cards = [
      card({ id: 'card-a' }),
      card({ id: 'card-b', title: 'Second', column_id: 'c1', position: 4096 }),
    ];
    const pendingBulk = deferredResponse({ cards });
    mockFetch({
      'GET /api/v1/me': jsonResponse({ error: 'unauthorized', hint: 'anon' }, 401),
      'GET /api/v1/boards': [
        { id: 'b1', name: 'Launch', role: 'creator', share_url: 'https://klui.test/b/sl_token' },
      ],
      'GET /api/v1/boards/b1/state': jsonResponse(baseState),
      'POST /api/v1/boards/b1/cards/bulk': () => pendingBulk.promise,
      'GET /api/v1/boards/b1/events': stream.response,
      'GET /api/v1/boards/b1/export.md': new Response('# empty', { status: 200 }),
    });

    renderBoard();
    await screen.findByText('To Do');

    fireEvent.click(screen.getByRole('button', { name: /quick fill/i }));
    const dialog = await screen.findByRole('dialog');
    expect(document.querySelector('#quickfill-column')).not.toBeNull();
    fireEvent.change(within(dialog).getByLabelText(/target column/i), { target: { value: 'c1' } });
    const lines = document.querySelector<HTMLTextAreaElement>('#quickfill-lines');
    expect(lines).not.toBeNull();
    fireEvent.change(lines!, { target: { value: 'Echoed card\nSecond' } });
    fireEvent.click(within(dialog).getByRole('button', { name: /add cards/i }));

    for (const c of cards) {
      stream.emit(`event: card.created\ndata: ${JSON.stringify({ card: c })}\n\n`);
    }
    await waitFor(() => expect(screen.getByText('Echoed card')).toBeInTheDocument());
    expect(screen.getAllByText('Echoed card')).toHaveLength(1);

    pendingBulk.resolve();
    await waitFor(() => expect(screen.getAllByText('Echoed card')).toHaveLength(1));
    expect(screen.getAllByText('Echoed card')).toHaveLength(1);
    expect(screen.getAllByText('Second')).toHaveLength(1);
  });

  it('delete removes the card from the DOM immediately and survives an SSE echo of the deletion', async () => {
    const stream = makeStream();
    const withCard: BoardState = { ...baseState, cards: [card({ id: 'card-x1', title: 'Doomed' })] };
    mockFetch({
      'GET /api/v1/me': jsonResponse({ error: 'unauthorized', hint: 'anon' }, 401),
      'GET /api/v1/boards': [
        { id: 'b1', name: 'Launch', role: 'creator', share_url: 'https://klui.test/b/sl_token' },
      ],
      'GET /api/v1/boards/b1/state': jsonResponse(withCard),
      'GET /api/v1/boards/b1/events': stream.response,
      'GET /api/v1/boards/b1/export.md': new Response('# empty', { status: 200 }),
      'DELETE /api/v1/cards/card-x1': { deleted: true, id: 'card-x1' },
    });

    renderBoard();
    await screen.findByText('Doomed').then((el) => el.click());
    const modal = await screen.findByRole('dialog');
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    fireEvent.click(within(modal).getByRole('button', { name: /delete card/i }));

    // The card should already be gone — the SSE echo of the deletion is idempotent.
    await waitFor(() => expect(screen.queryByText('Doomed')).not.toBeInTheDocument());
    stream.emit(`event: card.deleted\ndata: ${JSON.stringify({ id: 'card-x1' })}\n\n`);
    expect(screen.queryByText('Doomed')).not.toBeInTheDocument();
  });
});
