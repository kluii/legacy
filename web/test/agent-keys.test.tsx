import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BoardKey, BoardState } from '../src/api/types';
import { BoardSettings } from '../src/pages/BoardSettings';
import { jsonResponse, mockFetch } from './helpers';

const state: BoardState = {
  id: 'b1',
  name: 'Launch',
  level: 'creator',
  archived: false,
  archive_after_days: null,
  archive_at: null,
  archived_at: null,
  share_url: 'https://klui.test/b/token-one',
  share_mode: 'ro',
  columns: [],
  cards: [],
  member_names: [{ name: 'alice', position: 1 }],
  tag_colors: [],
};

const keys: BoardKey[] = [
  {
    id: 'k1',
    level: 'ro',
    label: 'review-agent',
    last4: '1234',
    created_at: '2026-10-01T00:00:00.000Z',
    last_used_at: '2026-10-19T00:00:00.000Z',
    expires_at: '2026-10-31T00:00:00.000Z',
    revoked_at: null,
  },
  {
    id: 'k2',
    level: 'rw',
    label: null,
    last4: '9999',
    created_at: '2026-10-02T00:00:00.000Z',
    last_used_at: null,
    expires_at: null,
    revoked_at: '2026-10-10T00:00:00.000Z',
  },
];

function renderSettings() {
  return render(
    <MemoryRouter initialEntries={['/b/token-one/settings']}>
      <Routes>
        <Route path="/b/:token/settings" element={<BoardSettings />} />
      </Routes>
    </MemoryRouter>,
  );
}

function settingsFetch(extra: Record<string, unknown> = {}) {
  return mockFetch({
    'GET /api/v1/boards': [{ id: 'b1', name: 'Launch', role: 'creator' }],
    'GET /api/v1/boards/b1/state': state,
    'GET /api/v1/boards/b1/connections': [],
    'GET /api/v1/boards/b1/keys': keys,
    ...extra,
  });
}

afterEach(() => vi.unstubAllGlobals());

describe('Agent keys card', () => {
  it('renders key metadata, levels, last4, dates and the revoked chip', async () => {
    settingsFetch();
    renderSettings();

    expect(await screen.findByText('review-agent')).toBeInTheDocument();
    expect(screen.getByText('untitled')).toBeInTheDocument();
    expect(screen.getByText(/1234/)).toBeInTheDocument();
    expect(screen.getByText(/9999/)).toBeInTheDocument();
    expect(screen.getByText('revoked')).toBeInTheDocument();
    expect(screen.getByText('REST-only — MCP needs the account key')).toBeInTheDocument();
    expect(screen.getByText('ro')).toBeInTheDocument();
    expect(screen.getByText('rw')).toBeInTheDocument();
  });

  it('creates a key with the chosen level, label and TTL, then shows the plaintext once', async () => {
    const fetchMock = settingsFetch({
      'POST /api/v1/boards/b1/keys': {
        ...keys[0],
        id: 'k3',
        key: 'klub_abcdefghijklmnopqrstuvwxyz012345',
      },
    });
    renderSettings();

    await screen.findByText('review-agent');
    fireEvent.click(screen.getByLabelText('Access'));
    fireEvent.click(await screen.findByRole('option', { name: 'Read & write' }));
    fireEvent.change(screen.getByLabelText('Label (optional)'), { target: { value: 'ci-agent' } });
    fireEvent.click(screen.getByLabelText('Expiry'));
    fireEvent.click(await screen.findByRole('option', { name: /^14/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Create key' }));

    expect(await screen.findByText('klub_abcdefghijklmnopqrstuvwxyz012345')).toBeInTheDocument();
    expect(screen.getByText('shown once — copy it now')).toBeInTheDocument();

    const call = fetchMock.mock.calls.find(
      ([url, init]) => String(url).endsWith('/boards/b1/keys') && init?.method === 'POST',
    );
    expect(call).toBeTruthy();
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({
      level: 'rw',
      label: 'ci-agent',
      expires_in_days: 14,
    });

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByText('klub_abcdefghijklmnopqrstuvwxyz012345')).not.toBeInTheDocument();
  });

  it('revokes an active key and removes it from the list', async () => {
    const fetchMock = settingsFetch({
      'DELETE /api/v1/boards/b1/keys/k1': { revoked: true, id: 'k1' },
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderSettings();

    await screen.findByText('review-agent');
    fireEvent.click(screen.getAllByRole('button', { name: 'Revoke key' })[0]);

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/v1/boards/b1/keys/k1',
        expect.objectContaining({ method: 'DELETE' }),
      ),
    );
    await waitFor(() => expect(screen.queryByText('review-agent')).not.toBeInTheDocument());
  });

  it('shows the server cap hint on 409', async () => {
    const hint = 'a board holds at most 20 active agent keys; revoke one to mint another';
    settingsFetch({
      'POST /api/v1/boards/b1/keys': jsonResponse({ error: 'cap_reached', hint }, 409),
    });
    renderSettings();

    await screen.findByText('review-agent');
    fireEvent.click(screen.getByRole('button', { name: 'Create key' }));

    expect(await screen.findByText(hint)).toBeInTheDocument();
  });
});
