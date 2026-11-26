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

type CommentFixture = {
  id: string;
  body: string;
  author_type: 'human' | 'agent';
  author_label: string;
  created_at: string;
};

function comment(overrides: Partial<CommentFixture>): CommentFixture {
  return {
    id: 'cm1',
    body: 'First take',
    author_type: 'human',
    author_label: 'alice',
    created_at: '2026-10-01T00:00:00.000Z',
    ...overrides,
  };
}

function boardState(overrides: Partial<BoardState> = {}): BoardState {
  return {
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
    cards: [card({ id: 'card1', title: 'Set up repo' })],
    member_names: [{ name: 'alice', position: 1 }],
    tag_colors: [],
    ...overrides,
  };
}

function openStream(): Response {
  return new Response(new ReadableStream({ start: () => undefined }), {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

function sseStream(body: string, delay = 20): Response {
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream({
      start(controller) {
        setTimeout(() => {
          controller.enqueue(encoder.encode(body));
          controller.close();
        }, delay);
      },
    }),
    { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
  );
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

const anonymousMe = jsonResponse({ error: 'invalid_credential', hint: 'no session' }, 401);

function baseRoutes(state: BoardState, events: Response = openStream()) {
  return {
    'GET /api/v1/boards': [{ id: 'b1', name: 'Launch', role: state.level }],
    'GET /api/v1/boards/b1/state': state,
    'GET /api/v1/me': anonymousMe,
    'GET /api/v1/boards/b1/events': events,
  };
}

afterEach(() => vi.unstubAllGlobals());

describe('card comments', () => {
  it('lists comments with author, type chip and date, then POSTs a new comment', async () => {
    const fetchMock = mockFetch({
      ...baseRoutes(boardState()),
      'GET /api/v1/cards/card1/comments': [comment({})],
      'POST /api/v1/cards/card1/comments': (init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as { body: string; author_label?: string };
        return jsonResponse(
          comment({
            id: 'cm2',
            body: body.body,
            author_label: body.author_label ?? 'guest',
            author_type: 'agent',
          }),
          201,
        );
      },
    });
    renderBoard();

    fireEvent.click(await screen.findByText('Set up repo'));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('First take')).toBeInTheDocument();
    const first = within(dialog).getByTestId('comment-cm1');
    expect(within(first).getByText('alice')).toBeInTheDocument();
    expect(within(first).getByText('human')).toBeInTheDocument();
    expect(within(first).getByText('2026-10-01')).toBeInTheDocument();

    // The composer is collapsed in a reading view; open it first.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add a comment' }));
    fireEvent.change(within(dialog).getByLabelText('Comment'), { target: { value: 'Ship the modal' } });
    fireEvent.change(within(dialog).getByLabelText('Author label'), { target: { value: 'bob' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Post comment' }));

    expect(await within(dialog).findByText('Ship the modal')).toBeInTheDocument();
    const call = fetchMock.mock.calls.find(
      ([url, init]) => String(url).endsWith('/cards/card1/comments') && init?.method === 'POST',
    );
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({ body: 'Ship the modal', author_label: 'bob' });
  });

  it('shows the delete control only to the board creator and DELETEs the comment', async () => {
    const fetchMock = mockFetch({
      ...baseRoutes(boardState({ level: 'creator' })),
      'GET /api/v1/cards/card1/comments': [comment({})],
      'DELETE /api/v1/comments/cm1': jsonResponse({ deleted: true, id: 'cm1' }),
    });
    renderBoard();

    fireEvent.click(await screen.findByText('Set up repo'));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText('First take');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete comment' }));

    await waitFor(() => expect(within(dialog).queryByText('First take')).not.toBeInTheDocument());
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/comments/cm1'))).toBe(true);
  });

  it('hides moderation controls from non-creators', async () => {
    mockFetch({
      ...baseRoutes(boardState({ level: 'rw' })),
      'GET /api/v1/cards/card1/comments': [comment({})],
    });
    renderBoard();

    fireEvent.click(await screen.findByText('Set up repo'));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText('First take');
    expect(within(dialog).queryByRole('button', { name: 'Delete comment' })).not.toBeInTheDocument();
  });

  it('appends comment.created events to the open card', async () => {
    mockFetch({
      ...baseRoutes(
        boardState(),
        sseStream(
          'event: comment.created\ndata: {"card_id":"card1","comment":{"id":"cm2","body":"Live note","author_type":"agent","author_label":"bot","created_at":"2026-10-02T00:00:00.000Z"}}\n\n',
        ),
      ),
      'GET /api/v1/cards/card1/comments': [comment({})],
    });
    renderBoard();

    fireEvent.click(await screen.findByText('Set up repo'));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('First take')).toBeInTheDocument();
    expect(await within(dialog).findByText('Live note')).toBeInTheDocument();
    expect(within(dialog).getByText('agent')).toBeInTheDocument();
  });

  it('removes comment.deleted events from the open card', async () => {
    mockFetch({
      ...baseRoutes(
        boardState(),
        sseStream('event: comment.deleted\ndata: {"card_id":"card1","comment_id":"cm1"}\n\n', 300),
      ),
      'GET /api/v1/cards/card1/comments': [
        comment({}),
        comment({ id: 'cm2', body: 'Keep me', created_at: '2026-10-02T00:00:00.000Z' }),
      ],
    });
    renderBoard();

    fireEvent.click(await screen.findByText('Set up repo'));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('First take')).toBeInTheDocument();
    await waitFor(() => expect(within(dialog).queryByText('First take')).not.toBeInTheDocument());
    expect(within(dialog).getByText('Keep me')).toBeInTheDocument();
  });
});
