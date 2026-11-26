import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BoardState, Card } from '../src/api/types';
import { Board } from '../src/pages/Board';
import { deferredResponse, jsonResponse, mockFetch } from './helpers';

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
  cards: [],
  member_names: [{ name: 'alice', position: 1 }],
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

function baseRoutes() {
  return {
    'GET /api/v1/boards': (init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      return headers.Authorization
        ? jsonResponse([{ id: 'b1', name: 'Launch', role: 'rw' }])
        : jsonResponse({ error: 'invalid_credential', hint: 'no session' }, 401);
    },
    'GET /api/v1/boards/b1/state': state,
    'GET /api/v1/me': anonymousMe,
  };
}

async function openModalFrom(columnId: string) {
  const column = await screen.findByTestId(`column-${columnId}`);
  fireEvent.click(within(column).getByRole('button', { name: /add card/i }));
  return screen.findByRole('dialog');
}

/** The composer hides every optional field behind one disclosure. */
async function openDetails(dialog: HTMLElement) {
  fireEvent.click(within(dialog).getByRole('button', { name: /add details/i }));
  return dialog;
}

afterEach(() => vi.unstubAllGlobals());

describe('add card modal', () => {
  it('renders one Add card button per column, focuses the title and preselects the column', async () => {
    mockFetch(baseRoutes());
    renderBoard();

    await screen.findByRole('heading', { name: 'Launch' });
    expect(screen.getAllByRole('button', { name: /add card/i })).toHaveLength(2);

    const dialog = await openModalFrom('c2');
    expect(within(dialog).getByLabelText('Title')).toHaveFocus();
    expect(within(dialog).getByLabelText('Column')).toHaveTextContent('Done');
    // The optional fields are not a wall of inputs up front any more: they sit
    // behind one disclosure, collapsed (the DOM keeps them, `hidden` hides them).
    const toggle = within(dialog).getByRole('button', { name: /add details/i });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    const details = dialog.querySelector('[id^="add-card-details-"]');
    expect(details).toHaveAttribute('hidden');
  });

  it('posts the form payload, upserts the returned card, closes and clears the form', async () => {
    const created = card({
      id: 'new-1',
      column_id: 'c2',
      title: 'Modal card',
      description: 'details',
      assignee: 'alice',
      tags: ['ops'],
      due_at: '2026-12-24',
    });
    const fetchMock = mockFetch({
      ...baseRoutes(),
      'POST /api/v1/boards/b1/cards': created,
    });
    renderBoard();

    const dialog = await openModalFrom('c1');
    fireEvent.change(within(dialog).getByLabelText('Title'), { target: { value: '  Modal card  ' } });
    fireEvent.click(within(dialog).getByLabelText('Column'));
    fireEvent.click(await screen.findByRole('option', { name: 'Done' }));
    await openDetails(dialog);
    fireEvent.change(within(dialog).getByLabelText('Description'), { target: { value: 'details' } });
    fireEvent.click(within(dialog).getByLabelText('Assignee'));
    fireEvent.click(await screen.findByRole('option', { name: 'alice' }));
    fireEvent.change(within(dialog).getByLabelText('Tags'), { target: { value: 'ops' } });
    fireEvent.keyDown(within(dialog).getByLabelText('Tags'), { key: 'Enter' });
    fireEvent.change(within(dialog).getByLabelText('Deadline'), { target: { value: '2026-12-24' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add card' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await screen.findByTestId('card-new-1')).toHaveTextContent('Modal card');

    const call = fetchMock.mock.calls.find(
      ([url, init]) => String(url).endsWith('/api/v1/boards/b1/cards') && init?.method === 'POST',
    );
    expect(call).toBeDefined();
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({
      title: 'Modal card',
      description: 'details',
      assignee: 'alice',
      tags: ['ops'],
      due_at: '2026-12-24',
      column: 'c2',
    });
    const headers = call?.[1]?.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer sl_token-one');

    const reopened = await openModalFrom('c1');
    expect(within(reopened).getByLabelText('Title')).toHaveValue('');
    expect(within(reopened).getByRole('button', { name: /add details/i })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    fireEvent.click(within(reopened).getByRole('button', { name: /add details/i }));
    expect(within(reopened).getByLabelText('Description')).toHaveValue('');
    expect(within(reopened).getByLabelText('Assignee')).toHaveTextContent('No assignee');
    expect(within(reopened).getByLabelText('Column')).toHaveTextContent('To Do');
  });

  it('disables submit while pending so a double click posts once', async () => {
    const pending = deferredResponse(card({ id: 'new-1', title: 'One post' }));
    const fetchMock = mockFetch({
      ...baseRoutes(),
      'POST /api/v1/boards/b1/cards': () => pending.promise,
    });
    renderBoard();

    const dialog = await openModalFrom('c1');
    fireEvent.change(within(dialog).getByLabelText('Title'), { target: { value: 'One post' } });
    const submit = within(dialog).getByRole('button', { name: 'Add card' });
    fireEvent.click(submit);
    fireEvent.click(submit);

    expect(submit).toBeDisabled();
    expect(
      fetchMock.mock.calls.filter(
        ([url, init]) => String(url).endsWith('/api/v1/boards/b1/cards') && init?.method === 'POST',
      ),
    ).toHaveLength(1);

    pending.resolve();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await screen.findByTestId('card-new-1')).toHaveTextContent('One post');
  });

  it('closes on Escape without posting', async () => {
    const fetchMock = mockFetch(baseRoutes());
    renderBoard();

    const dialog = await openModalFrom('c1');
    fireEvent.change(within(dialog).getByLabelText('Title'), { target: { value: 'Never sent' } });
    fireEvent.keyDown(dialog, { key: 'Escape' });

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(
      fetchMock.mock.calls.filter(
        ([url, init]) => String(url).endsWith('/api/v1/boards/b1/cards') && init?.method === 'POST',
      ),
    ).toHaveLength(0);
  });

  it('renders the server hint verbatim and keeps the modal open', async () => {
    mockFetch({
      ...baseRoutes(),
      'POST /api/v1/boards/b1/cards': jsonResponse({ error: 'invalid', hint: 'column is locked' }, 500),
    });
    renderBoard();

    const dialog = await openModalFrom('c1');
    fireEvent.change(within(dialog).getByLabelText('Title'), { target: { value: 'Blocked' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add card' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('column is locked');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});
