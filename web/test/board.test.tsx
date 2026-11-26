import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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

const isoDay = (offsetDays: number) =>
  new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);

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
      tags: ['ops', 'urgent'],
      due_at: '2000-01-01T00:00:00.000Z',
      assignee: 'alice',
    }),
    card({ id: 'card2', column_id: 'c2', title: 'Ship it', due_at: '2999-01-01T00:00:00.000Z' }),
    card({ id: 'card3', column_id: 'c2', title: 'Due in 48h', due_at: isoDay(2) }),
    card({ id: 'card4', column_id: 'c2', title: 'Due later', due_at: isoDay(3) }),
  ],
  member_names: [
    { name: 'alice', position: 1 },
    { name: 'bob', position: 2 },
  ],
  tag_colors: [
    { name: 'ops', color: '#6798ff' },
    { name: 'urgent', color: '#e879b9' },
  ],
};

const anonymousMe = jsonResponse({ error: 'invalid_credential', hint: 'no session' }, 401);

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

describe('Board view', () => {
  it('renders columns, every tag chip and deadline tones without presence', async () => {
    mockFetch({
      'GET /api/v1/boards': [{ id: 'b1', name: 'Launch', role: 'rw' }],
      'GET /api/v1/boards/b1/state': state,
      'GET /api/v1/me': anonymousMe,
    });
    renderBoard();

    expect(await screen.findByRole('heading', { name: 'Launch' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'To Do' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Done' })).toBeInTheDocument();
    expect(screen.getByTestId('card-card1')).toHaveTextContent('Set up repo');
    expect(screen.getByTestId('card-card2')).toHaveTextContent('Ship it');
    expect(within(screen.getByTestId('card-card1')).getAllByTestId('tag-chip')).toHaveLength(2);
    expect(within(screen.getByTestId('card-card1')).getByTestId('due-chip')).toHaveAttribute(
      'data-tone',
      'overdue',
    );
    expect(within(screen.getByTestId('card-card2')).getByTestId('due-chip')).toHaveAttribute(
      'data-tone',
      'neutral',
    );
    expect(within(screen.getByTestId('card-card3')).getByTestId('due-chip')).toHaveAttribute(
      'data-tone',
      'soon',
    );
    expect(within(screen.getByTestId('card-card4')).getByTestId('due-chip')).toHaveAttribute(
      'data-tone',
      'neutral',
    );
    expect(screen.queryByTestId('presence-bar')).not.toBeInTheDocument();
  });

  it('opens quick fill from a board-level modal and POSTs bulk', async () => {
    const fetchMock = mockFetch({
      'GET /api/v1/boards': [{ id: 'b1', name: 'Launch', role: 'rw' }],
      'GET /api/v1/boards/b1/state': state,
      'GET /api/v1/me': anonymousMe,
      'POST /api/v1/boards/b1/cards/bulk': {
        cards: [card({ id: 'new1', title: 'one' }), card({ id: 'new2', title: 'two', position: 2048 })],
      },
    });
    renderBoard();

    await screen.findByRole('heading', { name: 'Launch' });
    expect(screen.queryByLabelText('One non-empty line becomes one card.')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Quick fill' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('One non-empty line becomes one card.'), {
      target: { value: 'one\n\n two \n' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add cards' }));

    await waitFor(() => expect(screen.getByText('one')).toBeInTheDocument());
    expect(screen.getByText('two')).toBeInTheDocument();
    const call = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/cards/bulk'));
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({ column: 'c1', lines: ['one', 'two'] });
  });

  it('opens the card read-only first, then edits it from there', async () => {
    const fetchMock = mockFetch({
      'GET /api/v1/boards': [{ id: 'b1', name: 'Launch', role: 'rw' }],
      'GET /api/v1/boards/b1/state': state,
      'GET /api/v1/me': anonymousMe,
      'GET /api/v1/cards/card1/comments': [],
      'PATCH /api/v1/cards/card1': card({
        id: 'card1',
        title: 'Set up repo',
        tags: ['ops', 'urgent', 'infra'],
        due_at: '2026-12-24T00:00:00.000Z',
      }),
    });
    renderBoard();

    fireEvent.click(await screen.findByText('Set up repo'));
    // Reading a card must not open a form: that was the whole point of the split.
    const display = await screen.findByTestId('card-display-modal');
    expect(within(display).getByTestId('card-display-title')).toHaveTextContent('Set up repo');
    expect(within(display).getByTestId('card-display-description')).toHaveTextContent('clone and install');
    expect(within(display).queryByLabelText('Title')).not.toBeInTheDocument();

    fireEvent.click(within(display).getByRole('button', { name: 'Edit card' }));
    const dialog = await screen.findByTestId('card-editor-modal');
    const select = within(dialog).getByLabelText('Assignee') as HTMLSelectElement;
    expect(Array.from(select.options).map((option) => option.value)).toEqual(['', 'alice', 'bob']);

    fireEvent.change(within(dialog).getByLabelText('Tags'), { target: { value: 'infra' } });
    fireEvent.keyDown(within(dialog).getByLabelText('Tags'), { key: 'Enter' });
    fireEvent.change(within(dialog).getByLabelText('Deadline'), { target: { value: '2026-12-24' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(screen.getByTestId('card-card1')).toHaveTextContent('infra'));
    const call = fetchMock.mock.calls.find(
      ([url, init]) => String(url).endsWith('/cards/card1') && init?.method === 'PATCH',
    );
    expect(JSON.parse(String(call?.[1]?.body))).toMatchObject({
      tags: ['ops', 'urgent', 'infra'],
      due_at: '2026-12-24',
    });

    // Saving returns to the read view with the new content, not to a closed dialog.
    const back = await screen.findByTestId('card-display-modal');
    expect(within(back).getByTestId('card-display-title')).toHaveTextContent('Set up repo');
  });

  it('shows the agent ghost CTA to anonymous viewers with a return param', async () => {
    mockFetch({
      'GET /api/v1/boards': [{ id: 'b1', name: 'Launch', role: 'rw' }],
      'GET /api/v1/boards/b1/state': state,
      'GET /api/v1/me': anonymousMe,
    });
    renderBoard();

    const cta = await screen.findByRole('link', { name: 'Connect an agent' });
    expect(cta).toHaveAttribute('href', '/auth?return=%2Fb%2Ftoken-one');
    expect(screen.queryByText('Log in / sign up to connect your agent')).not.toBeInTheDocument();
  });
});
