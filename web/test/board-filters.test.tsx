import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BoardState, Card } from '../src/api/types';
import { Board } from '../src/pages/Board';
import { jsonResponse, mockFetch } from './helpers';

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
    card({
      id: 'card1',
      title: 'Set up repo',
      description: 'clone and install',
      tags: ['ops'],
      assignee: 'alice',
    }),
    card({ id: 'card2', column_id: 'c2', title: 'Ship it', tags: ['release'], assignee: 'bob' }),
    card({ id: 'card3', column_id: 'c2', title: 'Write docs' }),
  ],
  member_names: [
    { name: 'alice', position: 1 },
    { name: 'bob', position: 2 },
  ],
  tag_colors: [
    { name: 'ops', color: '#6798ff' },
    { name: 'release', color: '#e879b9' },
  ],
};

function openStream(): Response {
  return new Response(new ReadableStream({ start: () => undefined }), {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

function renderBoard(board: BoardState = state) {
  mockFetch({
    'GET /api/v1/boards': [{ id: 'b1', name: 'Launch', role: board.level }],
    'GET /api/v1/boards/b1/state': board,
    'GET /api/v1/me': jsonResponse({ error: 'invalid_credential', hint: 'no session' }, 401),
    'GET /api/v1/boards/b1/events': openStream(),
  });
  return render(
    <MemoryRouter initialEntries={['/b/token-one']}>
      <Routes>
        <Route path="/b/:token" element={<Board />} />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => vi.unstubAllGlobals());

/** The filters live behind one labelled trigger now, not three bare selects. */
async function openFilters() {
  await screen.findByRole('heading', { name: 'Launch' });
  fireEvent.click(screen.getByTestId('board-filter-trigger'));
  return screen.findByRole('dialog');
}

describe('board filters', () => {
  it('keeps every control labelled and shows the resulting count', async () => {
    renderBoard();
    const panel = await openFilters();

    expect(within(panel).getByText('Filter cards')).toBeInTheDocument();
    expect(within(panel).getByLabelText('Assigned to')).toBeInTheDocument();
    expect(within(panel).getByLabelText('Tagged')).toBeInTheDocument();
    expect(within(panel).getByLabelText('Text')).toBeInTheDocument();
    expect(within(panel).getByTestId('filter-count')).toHaveTextContent('3 of 3 cards');
  });

  it('filters by assignee, keeps empty columns visible, and resets to all cards', async () => {
    renderBoard();
    const panel = await openFilters();

    fireEvent.click(within(panel).getByLabelText('Assigned to'));
    fireEvent.click(await screen.findByRole('option', { name: 'alice' }));

    expect(screen.getByTestId('card-card1')).toBeInTheDocument();
    expect(screen.queryByTestId('card-card2')).not.toBeInTheDocument();
    expect(screen.queryByTestId('card-card3')).not.toBeInTheDocument();
    // The per-column count is gone by request (round-3); the panel's own count
    // is what tells the reader the filter is running.
    expect(within(panel).getByTestId('filter-count')).toHaveTextContent('1 of 3 cards');
    // The active filter is visible on the board, so an empty column is never a
    // mystery: the chip says which filter is running.
    expect(within(screen.getByTestId('active-filters')).getByText('Assigned to: alice')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getByTestId('card-card1')).toBeInTheDocument();
    expect(screen.getByTestId('card-card2')).toBeInTheDocument();
    expect(screen.getByTestId('card-card3')).toBeInTheDocument();
    expect(screen.queryByTestId('active-filters')).not.toBeInTheDocument();
  });

  it('filters by a tag used on the board', async () => {
    renderBoard();
    const panel = await openFilters();

    // Multi-choice (round-3): tags are toggle buttons, not a single select.
    fireEvent.click(within(panel).getByTestId('filter-tag-release'));

    expect(screen.queryByTestId('card-card1')).not.toBeInTheDocument();
    expect(screen.getByTestId('card-card2')).toBeInTheDocument();
    expect(screen.queryByTestId('card-card3')).not.toBeInTheDocument();
  });

  it('matches a card carrying ANY of several selected tags', async () => {
    renderBoard();
    const panel = await openFilters();

    fireEvent.click(within(panel).getByTestId('filter-tag-ops'));
    // "release" is already on card2; selecting both must keep card1 AND card2.
    expect(screen.getByTestId('card-card1')).toBeInTheDocument();
    fireEvent.click(within(panel).getByTestId('filter-tag-release'));
    expect(screen.getByTestId('filter-tag-ops')).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('filter-tag-release')).toHaveAttribute('aria-checked', 'true');

    expect(screen.getByTestId('card-card1')).toBeInTheDocument();
    expect(screen.getByTestId('card-card2')).toBeInTheDocument();
    expect(screen.queryByTestId('card-card3')).not.toBeInTheDocument();
    expect(within(panel).getByTestId('filter-count')).toHaveTextContent('2 of 3 cards');

    // Deselecting one narrows the result back down.
    fireEvent.click(screen.getByTestId('filter-tag-ops'));
    expect(screen.queryByTestId('card-card1')).not.toBeInTheDocument();
    expect(screen.getByTestId('card-card2')).toBeInTheDocument();
  });

  it('filters case-insensitively over title and description', async () => {
    renderBoard();
    const panel = await openFilters();

    fireEvent.change(within(panel).getByLabelText('Text'), { target: { value: 'CLONE' } });

    expect(screen.getByTestId('card-card1')).toBeInTheDocument();
    expect(screen.queryByTestId('card-card2')).not.toBeInTheDocument();
    expect(screen.queryByTestId('card-card3')).not.toBeInTheDocument();
  });
});

describe('purge countdown', () => {
  it('renders the purge date as archived_at + 30 days', async () => {
    const archivedAt = new Date(Date.now() - 18 * 86_400_000).toISOString();
    renderBoard({ ...state, archived: true, archived_at: archivedAt });

    expect(await screen.findByText('Purge in 12 days')).toBeInTheDocument();
  });

  it('shows only the archived state when archived_at is missing', async () => {
    renderBoard({ ...state, archived: true, archived_at: null });

    expect(await screen.findByText('This board is archived and read-only.')).toBeInTheDocument();
    expect(screen.queryByText(/Purge in/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Purge today/)).not.toBeInTheDocument();
  });
});
