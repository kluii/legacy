import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BoardState } from '../src/api/types';
import { BoardSettings } from '../src/pages/BoardSettings';
import { jsonResponse, mockFetch } from './helpers';

const state: BoardState = {
  id: 'b1',
  name: 'Launch',
  level: 'creator',
  archived: false,
  archive_after_days: 10,
  archive_at: '2026-11-01T00:00:00.000Z',
  archived_at: null,
  share_url: 'https://klui.test/b/token-one',
  share_mode: 'ro',
  columns: [{ id: 'c1', name: 'To Do', position: 1024 }],
  cards: [],
  member_names: [
    { name: 'alice', position: 1 },
    { name: 'bob', position: 2 },
  ],
  tag_colors: [{ name: 'ops', color: '#6798ff' }],
};

const connections = [
  {
    user_id: 'u1',
    username: 'alice',
    level: 'rw',
    created_at: '2026-10-19T00:00:00.000Z',
  },
];

function renderSettings() {
  return render(
    <MemoryRouter initialEntries={['/b/token-one/settings']}>
      <Routes>
        <Route path="/b/:token/settings" element={<BoardSettings />} />
        <Route path="/boards" element={<div>boards-home</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

function settingsFetch(extra: Record<string, unknown> = {}) {
  return mockFetch({
    'GET /api/v1/boards': [{ id: 'b1', name: 'Launch', role: 'creator' }],
    'GET /api/v1/boards/b1/state': state,
    'GET /api/v1/boards/b1/connections': connections,
    'GET /api/v1/boards/b1/webhook': { webhook: null },
    ...extra,
  });
}

const webhook = {
  url: 'https://hooks.example.com/klui',
  created_at: '2026-10-19T00:00:00.000Z',
  last_delivery_at: '2026-10-19T12:00:00.000Z',
  last_status: 200,
};

afterEach(() => vi.unstubAllGlobals());

describe('Board settings (T10)', () => {
  it('renders share link, members and the connections table from fixtures', async () => {
    settingsFetch();
    renderSettings();

    expect(await screen.findByRole('heading', { name: 'Board settings' })).toBeInTheDocument();
    expect(screen.getByDisplayValue('https://klui.test/b/token-one')).toBeInTheDocument();
    expect(screen.getByDisplayValue('alice')).toBeInTheDocument();
    expect(screen.getByDisplayValue('bob')).toBeInTheDocument();
    expect(screen.getByText('alice', { selector: 'td' })).toBeInTheDocument();
  });

  it('shows the tag palette and saves a creator color change', async () => {
    const fetchMock = settingsFetch({
      'PUT /api/v1/boards/b1/tags': [{ name: 'ops', color: '#123456' }],
    });
    renderSettings();

    expect(await screen.findByText('Tag palette')).toBeInTheDocument();
    const swatch = screen.getByLabelText('Color for ops');
    fireEvent.change(swatch, { target: { value: '#123456' } });
    fireEvent.blur(swatch);

    await waitFor(() => {
      const call = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/boards/b1/tags'));
      expect(call).toBeTruthy();
      expect(JSON.parse(String(call?.[1]?.body))).toEqual({ ops: '#123456' });
    });
  });

  it('toggling the share mode calls PUT /share {mode}', async () => {
    const fetchMock = settingsFetch({
      'PUT /api/v1/boards/b1/share': {
        share_url: 'https://klui.test/b/token-one',
        mode: 'rw',
        share_version: 1,
      },
    });
    renderSettings();

    fireEvent.click(await screen.findByRole('button', { name: 'Read & write' }));
    await waitFor(() => {
      const call = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/boards/b1/share'));
      expect(call).toBeTruthy();
      expect(JSON.parse(String(call?.[1]?.body))).toEqual({ mode: 'rw' });
    });
  });

  // Round-3: a state payload WITHOUT share_mode must NOT be displayed as a
  // guessed read-only — the real mode comes from the server only.
  it('shows no guessed mode when the state payload omits share_mode', async () => {
    const legacyState = { ...state };
    delete legacyState.share_mode; // round-3: NEVER guess — display the real server mode or nothing
    vi.stubGlobal(
      'fetch',
      mockFetch({
        'GET /api/v1/boards': [{ id: 'b1', name: 'Launch', role: 'creator' }],
        'GET /api/v1/boards/b1/state': {
          ...legacyState,
          share_url: 'https://klui.test/b/token-one',
        },
      }),
    );
    renderSettings();

    const ro = await screen.findByRole('button', { name: 'Read only' });
    const rw = screen.getByRole('button', { name: 'Read & write' });
    expect(ro.getAttribute('aria-pressed')).toBe('false');
    expect(rw.getAttribute('aria-pressed')).toBe('false');
    expect(ro).toBeDisabled();
    expect(rw).toBeDisabled();
    expect(screen.getByText(/Real link mode not in this payload/)).toBeInTheDocument();
  });

  it('revoking a connection calls DELETE /connections/:user_id', async () => {
    const fetchMock = settingsFetch({
      'DELETE /api/v1/boards/b1/connections/u1': { revoked: true, user_id: 'u1' },
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderSettings();

    fireEvent.click(await screen.findByRole('button', { name: 'Revoke' }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/v1/boards/b1/connections/u1',
        expect.objectContaining({ method: 'DELETE' }),
      ),
    );
  });

  it('Delete now requires typing the board name', async () => {
    const fetchMock = settingsFetch({
      'DELETE /api/v1/boards/b1': { deleted: true, id: 'b1' },
    });
    renderSettings();

    fireEvent.click(await screen.findByRole('button', { name: 'Delete now' }));
    const confirmButton = await screen.findByRole('button', { name: 'Delete forever' });
    expect(confirmButton).toBeDisabled();

    fireEvent.change(screen.getByLabelText('Type the board name to confirm'), {
      target: { value: 'Launch' },
    });
    expect(confirmButton).toBeEnabled();
    fireEvent.click(confirmButton);

    await waitFor(() => expect(screen.getByText('boards-home')).toBeInTheDocument());
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/boards/b1',
      expect.objectContaining({ method: 'DELETE' }),
    );
  });

  it('non-creator sees the read-only notice', async () => {
    mockFetch({
      'GET /api/v1/boards': [{ id: 'b1', name: 'Launch', role: 'rw' }],
      'GET /api/v1/boards/b1/state': { ...state, level: 'rw' },
    });
    renderSettings();
    expect(await screen.findByText('Only the creator can change board settings.')).toBeInTheDocument();
  });

  it('webhook card with none set renders the URL input and hint', async () => {
    settingsFetch();
    renderSettings();

    expect(await screen.findByRole('heading', { name: 'Outgoing webhook' })).toBeInTheDocument();
    expect(await screen.findByLabelText('Webhook URL')).toBeInTheDocument();
    expect(
      await screen.findByText('One POST per board event, JSON, X-Klui-Event-Id header, one retry.'),
    ).toBeInTheDocument();
  });

  it('saving a webhook PUTs {url} and switches to the set view', async () => {
    const fetchMock = settingsFetch({
      'PUT /api/v1/boards/b1/webhook': webhook,
    });
    renderSettings();

    const input = await screen.findByLabelText('Webhook URL');
    fireEvent.change(input, { target: { value: webhook.url } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      const call = fetchMock.mock.calls.find(
        ([url, init]) => String(url) === '/api/v1/boards/b1/webhook' && init?.method === 'PUT',
      );
      expect(call).toBeTruthy();
      expect(JSON.parse(String(call?.[1]?.body))).toEqual({ url: webhook.url });
    });
    expect(await screen.findByDisplayValue(webhook.url)).toBeInTheDocument();
    expect(screen.getByText('ok')).toBeInTheDocument();
    expect(screen.getByText(/Last delivery/)).toBeInTheDocument();
  });

  it('shows unreachable for last_status 0 and the raw code otherwise', async () => {
    settingsFetch({
      'GET /api/v1/boards/b1/webhook': { webhook: { ...webhook, last_status: 0 } },
    });
    const first = renderSettings();
    expect(await screen.findByText('unreachable')).toBeInTheDocument();
    first.unmount();

    settingsFetch({
      'GET /api/v1/boards/b1/webhook': { webhook: { ...webhook, last_status: 503 } },
    });
    renderSettings();
    expect(await screen.findByText('503')).toBeInTheDocument();
  });

  it('replacing a webhook PUTs the new URL again', async () => {
    const nextUrl = 'https://hooks.example.com/next';
    const fetchMock = settingsFetch({
      'GET /api/v1/boards/b1/webhook': { webhook },
      'PUT /api/v1/boards/b1/webhook': { ...webhook, url: nextUrl },
    });
    renderSettings();

    fireEvent.click(await screen.findByRole('button', { name: 'Replace' }));
    const input = screen.getByLabelText('Webhook URL');
    expect(input).toHaveValue(webhook.url);
    fireEvent.change(input, { target: { value: nextUrl } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      const call = fetchMock.mock.calls.find(
        ([url, init]) => String(url) === '/api/v1/boards/b1/webhook' && init?.method === 'PUT',
      );
      expect(call).toBeTruthy();
      expect(JSON.parse(String(call?.[1]?.body))).toEqual({ url: nextUrl });
    });
    expect(await screen.findByDisplayValue(nextUrl)).toBeInTheDocument();
  });

  it('removing a webhook confirms then DELETEs it', async () => {
    const fetchMock = settingsFetch({
      'GET /api/v1/boards/b1/webhook': { webhook },
      'DELETE /api/v1/boards/b1/webhook': { revoked: true },
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderSettings();

    fireEvent.click(await screen.findByRole('button', { name: 'Remove' }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/v1/boards/b1/webhook',
        expect.objectContaining({ method: 'DELETE' }),
      ),
    );
    expect(await screen.findByLabelText('Webhook URL')).toBeInTheDocument();
  });

  it('renders the server hint verbatim when saving a webhook fails', async () => {
    settingsFetch({
      'PUT /api/v1/boards/b1/webhook': () =>
        jsonResponse({ error: 'invalid_webhook', hint: 'URL must be public https://.' }, 400),
    });
    renderSettings();

    fireEvent.change(await screen.findByLabelText('Webhook URL'), {
      target: { value: 'http://localhost/hook' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('URL must be public https://.')).toBeInTheDocument();
  });
});
