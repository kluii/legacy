import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Boards } from '../src/pages/Boards';
import { jsonResponse, mockFetch } from './helpers';

const preview = {
  board_name: 'Trello launch',
  columns: 3,
  cards: 7,
  labels: 2,
  members: 4,
  comments: 5,
  losses: [{ item: 'attachments', reason: 'not supported' }],
  notes: ['checklists become card text'],
};

const imported = {
  board: { id: 'b9', name: 'Imported', share_url: 'https://klui.test/b/new-token' },
  imported: { columns: 3, cards: 7, members: 4, comments: 5 },
  losses: [{ item: 'attachments', reason: 'not supported' }],
};

function renderBoards() {
  return render(
    <MemoryRouter initialEntries={['/boards']}>
      <Routes>
        <Route path="/boards" element={<Boards />} />
        <Route path="/b/:token" element={<div>board-page</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

function selectFile(contents: string) {
  const file = new File([contents], 'board.json', { type: 'application/json' });
  fireEvent.change(screen.getByLabelText('File'), { target: { files: [file] } });
  return file;
}

afterEach(() => vi.unstubAllGlobals());

describe('Board import UI', () => {
  it('imports a Klui export and navigates to the new board', async () => {
    const fetchMock = mockFetch({
      'GET /api/v1/boards': [],
      'POST /api/v1/boards/import/klui': imported,
    });
    renderBoards();

    fireEvent.click(await screen.findByRole('button', { name: 'Import' }));
    selectFile(JSON.stringify({ board: { name: 'Imported' } }));
    const submit = screen.getByRole('button', { name: 'Import board' });
    await waitFor(() => expect(submit).toBeEnabled());
    fireEvent.click(submit);

    expect(await screen.findByText('board-page')).toBeInTheDocument();
    const call = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/boards/import/klui'));
    expect(call).toBeTruthy();
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({ data: { board: { name: 'Imported' } } });
  });

  it('previews Trello without creating a board, then confirms with the same data', async () => {
    const fetchMock = mockFetch({
      'GET /api/v1/boards': [],
      'POST /api/v1/boards/import/trello/preview': preview,
      'POST /api/v1/boards/import/trello': { ...imported, report: preview },
    });
    renderBoards();

    fireEvent.click(await screen.findByRole('button', { name: 'Import' }));
    fireEvent.change(screen.getByLabelText('Format'), { target: { value: 'trello' } });
    selectFile(JSON.stringify({ name: 'Trello launch' }));
    const previewButton = screen.getByRole('button', { name: 'Preview import' });
    await waitFor(() => expect(previewButton).toBeEnabled());
    fireEvent.click(previewButton);

    expect(await screen.findByText('Trello launch')).toBeInTheDocument();
    expect(screen.getByText('attachments')).toBeInTheDocument();
    expect(screen.getByText('not supported')).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/boards/import/trello'))).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Confirm import' }));
    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/boards/import/trello'))).toBe(true),
    );
    expect(await screen.findByText('board-page')).toBeInTheDocument();
    const previewCall = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/import/trello/preview'));
    const confirmCall = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/import/trello'));
    expect(JSON.parse(String(confirmCall?.[1]?.body))).toEqual(JSON.parse(String(previewCall?.[1]?.body)));
  });

  it('shows the server hint verbatim on a 400', async () => {
    const hint = 'data.cards[0].title is required';
    mockFetch({
      'GET /api/v1/boards': [],
      'POST /api/v1/boards/import/klui': jsonResponse({ error: 'invalid_input', hint }, 400),
    });
    renderBoards();

    fireEvent.click(await screen.findByRole('button', { name: 'Import' }));
    selectFile(JSON.stringify({ cards: [{}] }));
    const submit = screen.getByRole('button', { name: 'Import board' });
    await waitFor(() => expect(submit).toBeEnabled());
    fireEvent.click(submit);

    expect(await screen.findByText(hint)).toBeInTheDocument();
  });

  it('rejects a file above 5 MB before any import request', async () => {
    const fetchMock = mockFetch({ 'GET /api/v1/boards': [] });
    renderBoards();

    fireEvent.click(await screen.findByRole('button', { name: 'Import' }));
    const file = new File(['{}'], 'huge.json', { type: 'application/json' });
    Object.defineProperty(file, 'size', { value: 5 * 1024 * 1024 + 1 });
    fireEvent.change(screen.getByLabelText('File'), { target: { files: [file] } });

    expect(await screen.findByText('File is too large — 5 MB max.')).toBeInTheDocument();
    expect(fetchMock.mock.calls.filter(([url]) => String(url).includes('/import/'))).toHaveLength(0);
  });
});
