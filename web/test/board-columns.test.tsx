import type { ReactNode } from 'react';
import type { DragEndEvent } from '@dnd-kit/core';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BoardState, Column } from '../src/api/types';
import { Board } from '../src/pages/Board';
import { deferredResponse, jsonResponse, mockFetch } from './helpers';

vi.mock('@dnd-kit/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@dnd-kit/core')>();
  return {
    ...actual,
    DndContext: ({
      children,
      onDragEnd,
    }: {
      children?: ReactNode;
      onDragEnd?: (event: DragEndEvent) => void;
    }) => (
      <>
        {children}
        <button
          type="button"
          data-testid="fake-column-drag"
          onClick={() =>
            onDragEnd?.({
              active: { id: 'c1' },
              over: { id: 'c2' },
            } as unknown as DragEndEvent)
          }
        >
          fake
        </button>
      </>
    ),
  };
});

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
  'GET /api/v1/boards': (init?: RequestInit) => {
    const headers = (init?.headers ?? {}) as Record<string, string>;
    return headers.Authorization
      ? jsonResponse([{ id: 'b1', name: 'Launch', role: 'rw' }])
      : jsonResponse({ error: 'invalid_credential', hint: 'no session' }, 401);
  },
  'GET /api/v1/boards/b1/state': state,
  'GET /api/v1/me': jsonResponse({ error: 'invalid_credential', hint: 'no session' }, 401),
  'GET /api/v1/boards/b1/events': openStream(),
  'POST /api/v1/boards/b1/links/open': { connected: true, board_id: 'b1', level: 'rw' },
};

function columnNames(): string[] {
  return screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent ?? '');
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('anonymous column operations', () => {
  it('sends the bearer token on create, rename and delete', async () => {
    const fetchMock = mockFetch({
      ...baseRoutes,
      'POST /api/v1/boards/b1/columns': {
        id: 'c3',
        name: 'Review',
        position: 3072,
      },
      'PATCH /api/v1/columns/c1': { id: 'c1', name: 'Renamed', position: 1024 } satisfies Column,
      'DELETE /api/v1/columns/c1': { deleted: true, id: 'c1' },
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderBoard();

    await screen.findByRole('heading', { name: 'Launch' });

    fireEvent.click(screen.getByRole('button', { name: 'Add column' }));
    fireEvent.change(screen.getByLabelText('Column name'), { target: { value: 'Review' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await screen.findByRole('heading', { name: 'Review' });

    fireEvent.click(screen.getAllByRole('button', { name: 'Rename column' })[0]);
    fireEvent.change(screen.getByLabelText('Column name'), { target: { value: 'Renamed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByRole('heading', { name: 'Renamed' });

    fireEvent.click(screen.getAllByRole('button', { name: 'Delete column' })[0]);
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Renamed' })).not.toBeInTheDocument());

    for (const suffix of ['/boards/b1/columns', '/columns/c1']) {
      const calls = fetchMock.mock.calls.filter(([url]) => String(url).endsWith(suffix));
      expect(calls.length).toBeGreaterThan(0);
      for (const call of calls) {
        const headers = call[1]?.headers as Record<string, string>;
        expect(headers.Authorization).toBe('Bearer sl_token-one');
      }
    }
  });

  it('sends the target index and rolls the optimistic order back on error', async () => {
    const patch = deferredResponse({ error: 'internal_error', hint: 'nope' }, 500);
    const fetchMock = mockFetch({
      ...baseRoutes,
      'PATCH /api/v1/columns/c1': () => patch.promise,
    });
    renderBoard();

    await screen.findByRole('heading', { name: 'Launch' });
    expect(columnNames()).toEqual(['To Do', 'Done']);

    fireEvent.click(screen.getByTestId('fake-column-drag'));
    expect(columnNames()).toEqual(['Done', 'To Do']);

    patch.resolve();
    await waitFor(() => expect(columnNames()).toEqual(['To Do', 'Done']));

    const call = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/columns/c1'));
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({ position: 1 });
    const headers = call?.[1]?.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer sl_token-one');
    expect(await screen.findByRole('alert')).toHaveTextContent('nope');
  });
});
