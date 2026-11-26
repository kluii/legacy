import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BoardState } from '../src/api/types';
import { Board } from '../src/pages/Board';
import { jsonResponse, mockFetch } from './helpers';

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
  member_names: [{ name: 'alice', position: 0 }],
  tag_colors: [],
};

function openStream(): Response {
  return new Response(new ReadableStream({ start: () => undefined }), {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

function sseStream(body: string): Response {
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode(body));
        controller.close();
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

const baseRoutes = {
  'GET /api/v1/boards': [{ id: 'b1', name: 'Launch', role: 'rw' }],
  'GET /api/v1/boards/b1/state': state,
  'GET /api/v1/me': jsonResponse({ error: 'invalid_credential', hint: 'no session' }, 401),
  'GET /api/v1/boards/b1/events': openStream(),
};

afterEach(() => vi.unstubAllGlobals());

describe('auto-connect', () => {
  it('sends the share bearer and surfaces a dismissible failure banner', async () => {
    const fetchMock = mockFetch({
      ...baseRoutes,
      'POST /api/v1/boards/b1/links/open': jsonResponse({ error: 'forbidden', hint: 'no link' }, 403),
    });
    const { unmount } = renderBoard();

    expect(await screen.findByTestId('connect-error')).toHaveTextContent(
      'Your agent connection could not be set up.',
    );
    const call = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/boards/b1/links/open'));
    const headers = call?.[1]?.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer sl_token-one');

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByTestId('connect-error')).not.toBeInTheDocument();
    unmount();
  });
});

describe('stream terminal states', () => {
  it('stops on forbidden and shows the access-lost state', async () => {
    mockFetch({
      ...baseRoutes,
      'POST /api/v1/boards/b1/links/open': { connected: true, board_id: 'b1', level: 'rw' },
      'GET /api/v1/boards/b1/events': sseStream(
        'event: forbidden\ndata: {"error":"forbidden","hint":"revoked"}\n\n',
      ),
    });
    renderBoard();

    expect(
      await screen.findByRole('heading', { name: 'Access to this board was revoked' }),
    ).toBeInTheDocument();
  });

  it('stops on board.purged and shows the gone state', async () => {
    mockFetch({
      ...baseRoutes,
      'POST /api/v1/boards/b1/links/open': { connected: true, board_id: 'b1', level: 'rw' },
      'GET /api/v1/boards/b1/events': sseStream('event: board.purged\ndata: {"id":"b1"}\n\n'),
    });
    renderBoard();

    expect(await screen.findByRole('heading', { name: "This board doesn't exist" })).toBeInTheDocument();
  });

  it('shows the stale banner while the stream is backing off', async () => {
    mockFetch({
      ...baseRoutes,
      'POST /api/v1/boards/b1/links/open': { connected: true, board_id: 'b1', level: 'rw' },
      'GET /api/v1/boards/b1/events': jsonResponse({ error: 'stream_failed', hint: 'down' }, 500),
    });
    const { unmount } = renderBoard();

    expect(await screen.findByTestId('stale-banner')).toHaveTextContent('Offline');
    unmount();
  });

  it('refetches full state on snapshot.required', async () => {
    const fetchMock = mockFetch({
      ...baseRoutes,
      'POST /api/v1/boards/b1/links/open': { connected: true, board_id: 'b1', level: 'rw' },
      'GET /api/v1/boards/b1/events': sseStream('event: snapshot.required\ndata: {"reason":"cursor"}\n\n'),
    });
    const { unmount } = renderBoard();

    await screen.findByRole('heading', { name: 'Launch' });
    await waitFor(() => {
      const stateCalls = fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/boards/b1/state'));
      expect(stateCalls.length).toBeGreaterThanOrEqual(2);
    });
    unmount();
  });

  it('downgrades a share-token viewer when board.updated carries mode=ro', async () => {
    mockFetch({
      ...baseRoutes,
      'GET /api/v1/boards': (init?: RequestInit) => {
        const headers = (init?.headers ?? {}) as Record<string, string>;
        return headers.Authorization
          ? jsonResponse([{ id: 'b1', name: 'Launch', role: 'rw' }])
          : jsonResponse({ error: 'invalid_credential', hint: 'no session' }, 401);
      },
      'POST /api/v1/boards/b1/links/open': { connected: true, board_id: 'b1', level: 'rw' },
      'GET /api/v1/boards/b1/events': sseStream(
        'event: board.updated\ndata: {"mode":"ro","share_version":2}\n\n',
      ),
    });
    renderBoard();

    await screen.findByRole('heading', { name: 'Launch' });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Add column' })).not.toBeInTheDocument());
  });
});
