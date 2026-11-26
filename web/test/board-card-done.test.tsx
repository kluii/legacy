import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BoardState, Card } from '../src/api/types';
import { Board } from '../src/pages/Board';
import { jsonResponse, mockFetch } from './helpers';

/**
 * Round-2 pilot feedback: "ability to check them done", plus the two-modal
 * split (a display modal and a new-card modal are different modals).
 */

function card(overrides: Partial<Card>): Card {
  return {
    id: 'card-x',
    column_id: 'c1',
    title: 'Card',
    description: null,
    assignee: null,
    tags: [],
    due_at: null,
    done: false,
    position: 1024,
    created_at: '2026-10-19T00:00:00.000Z',
    updated_at: '2026-10-19T00:00:00.000Z',
    ...overrides,
  };
}

const state: BoardState = {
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
  cards: [
    card({ id: 'card1', title: 'Set up repo', tags: ['ops'], assignee: 'alice' }),
    card({ id: 'card2', column_id: 'c2', title: 'Ship it', done: true }),
  ],
  member_names: [{ name: 'alice', position: 1 }],
  tag_colors: [{ name: 'ops', color: '#6798ff' }],
};

const anonymousMe = jsonResponse({ error: 'invalid_credential', hint: 'no session' }, 401);

function openStream(): Response {
  return new Response(new ReadableStream({ start: () => undefined }), {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

function renderBoard() {
  return render(
    <MemoryRouter initialEntries={['/b/token-one']}>
      <Routes>
        <Route path="/b/:token" element={<Board />} />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('checking a card done', () => {
  it('toggles the checkbox on the card itself and keeps the card in its column', async () => {
    const checked = card({ id: 'card1', title: 'Set up repo', tags: ['ops'], assignee: 'alice', done: true });
    const fetchMock = mockFetch({
      'GET /api/v1/boards': [{ id: 'b1', name: 'Launch', role: 'rw' }],
      'GET /api/v1/boards/b1/state': state,
      'GET /api/v1/me': anonymousMe,
      'GET /api/v1/boards/b1/events': openStream(),
      'PATCH /api/v1/cards/card1': checked,
    });
    renderBoard();

    await screen.findByRole('heading', { name: 'Launch' });
    const checkbox = within(screen.getByTestId('card-card1')).getByTestId('card-done-checkbox');
    expect(checkbox).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(checkbox);

    expect(checkbox).toHaveAttribute('aria-checked', 'true');
    const call = fetchMock.mock.calls.find(
      ([url, init]) => String(url).endsWith('/cards/card1') && init?.method === 'PATCH',
    );
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({ done: true });
    // The card did not move: its column is untouched in the payload.
    expect(JSON.parse(String(call?.[1]?.body))).not.toHaveProperty('column');
    expect(within(screen.getByTestId('column-c1')).getByTestId('card-card1')).toBeInTheDocument();
  });

  it('shows an already-checked card struck through', async () => {
    mockFetch({
      'GET /api/v1/boards': [{ id: 'b1', name: 'Launch', role: 'rw' }],
      'GET /api/v1/boards/b1/state': state,
      'GET /api/v1/me': anonymousMe,
      'GET /api/v1/boards/b1/events': openStream(),
    });
    renderBoard();

    const doneCard = await screen.findByTestId('card-card2');
    expect(within(doneCard).getByTestId('card-done-checkbox')).toHaveAttribute('aria-checked', 'true');
    expect(doneCard.querySelector('.line-through')).not.toBeNull();
  });

  it('rolls the checkbox back when the write fails, instead of lying', async () => {
    mockFetch({
      'GET /api/v1/boards': [{ id: 'b1', name: 'Launch', role: 'rw' }],
      'GET /api/v1/boards/b1/state': state,
      'GET /api/v1/me': anonymousMe,
      'GET /api/v1/boards/b1/events': openStream(),
      'PATCH /api/v1/cards/card1': jsonResponse({ error: 'forbidden', hint: 'board is read-only now' }, 403),
    });
    renderBoard();

    await screen.findByRole('heading', { name: 'Launch' });
    const checkbox = within(screen.getByTestId('card-card1')).getByTestId('card-done-checkbox');
    fireEvent.click(checkbox);

    await waitFor(() => expect(checkbox).toHaveAttribute('aria-checked', 'false'));
    expect(await screen.findByText('board is read-only now')).toBeInTheDocument();
  });
});

describe('display modal vs editor', () => {
  it('renders the card as content with no form fields', async () => {
    mockFetch({
      'GET /api/v1/boards': [{ id: 'b1', name: 'Launch', role: 'rw' }],
      'GET /api/v1/boards/b1/state': state,
      'GET /api/v1/me': anonymousMe,
      'GET /api/v1/boards/b1/events': openStream(),
      'GET /api/v1/cards/card1/comments': [],
    });
    renderBoard();

    fireEvent.click(await screen.findByText('Set up repo'));
    const display = await screen.findByTestId('card-display-modal');
    expect(within(display).getByTestId('card-display-title')).toHaveTextContent('Set up repo');
    expect(within(display).queryByRole('textbox', { name: 'Title' })).not.toBeInTheDocument();
    expect(within(display).queryByRole('combobox')).not.toBeInTheDocument();
    expect(within(display).getByRole('button', { name: 'Edit card' })).toBeInTheDocument();
  });

  it('shows a plain mark, not a control, once the card is done in the modal', async () => {
    const checked = card({ id: 'card1', title: 'Set up repo', tags: ['ops'], assignee: 'alice', done: true });
    mockFetch({
      'GET /api/v1/boards': [{ id: 'b1', name: 'Launch', role: 'rw' }],
      'GET /api/v1/boards/b1/state': state,
      'GET /api/v1/me': anonymousMe,
      'GET /api/v1/boards/b1/events': openStream(),
      'GET /api/v1/cards/card2/comments': [],
      'PATCH /api/v1/cards/card1': checked,
    });
    renderBoard();

    // card2 is the one already checked in this fixture.
    fireEvent.click(await screen.findByText('Ship it'));
    const display = await screen.findByTestId('card-display-modal');
    // Round-3: the tick only appears on the card once it is checked, and in the
    // modal a done card shows the same mark — the state, not a toggle.
    expect(within(display).getByTestId('card-done-mark')).toBeInTheDocument();
    expect(within(display).queryByTestId('card-done-toggle')).not.toBeInTheDocument();
  });

  it('offers no write controls at all on a read-only board', async () => {
    mockFetch({
      'GET /api/v1/boards': [{ id: 'b1', name: 'Launch', role: 'ro' }],
      'GET /api/v1/boards/b1/state': { ...state, level: 'ro' },
      'GET /api/v1/me': anonymousMe,
      'GET /api/v1/boards/b1/events': openStream(),
      'GET /api/v1/cards/card1/comments': [],
    });
    renderBoard();

    fireEvent.click(await screen.findByText('Set up repo'));
    const display = await screen.findByTestId('card-display-modal');
    expect(within(display).getByTestId('card-display-title')).toHaveTextContent('Set up repo');
    expect(within(display).queryByTestId('card-done-toggle')).not.toBeInTheDocument();
    expect(within(display).getByTestId('card-done-mark')).toBeInTheDocument();
    expect(within(display).queryByRole('button', { name: 'Edit card' })).not.toBeInTheDocument();
    expect(within(display).queryByRole('button', { name: 'Delete card' })).not.toBeInTheDocument();
    expect(
      within(screen.getByTestId('card-card1')).queryByTestId('card-done-checkbox'),
    ).not.toBeInTheDocument();
  });
});

describe('long column titles', () => {
  it('wraps the full name instead of cutting it to an ellipsis', async () => {
    const longName = 'En attente de validation par le client';
    mockFetch({
      'GET /api/v1/boards': [{ id: 'b1', name: 'Launch', role: 'rw' }],
      'GET /api/v1/boards/b1/state': {
        ...state,
        columns: [{ id: 'c1', name: longName, position: 1024 }],
        cards: [],
      },
      'GET /api/v1/me': anonymousMe,
      'GET /api/v1/boards/b1/events': openStream(),
    });
    renderBoard();

    const heading = await screen.findByRole('heading', { name: longName });
    expect(heading).toHaveTextContent(longName);
    // No clamp and no ellipsis: the whole name is in the DOM and visible.
    expect(heading.className).not.toContain('truncate');
    expect(heading.className).not.toContain('line-clamp');
    expect(heading.className).toContain('break-words');
  });
});
