import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Admin } from '../src/pages/Admin';
import { jsonResponse, mockFetch } from './helpers';

const adminMe = {
  username: 'root',
  email: 'root@example.com',
  is_instance_admin: true,
  key: null,
};

const users = [
  {
    id: 'u1',
    username: 'alice',
    email: 'alice@example.com',
    is_instance_admin: true,
    created_at: '2026-10-19T00:00:00.000Z',
  },
  {
    id: 'u2',
    username: 'bob',
    email: 'bob@example.com',
    is_instance_admin: false,
    created_at: '2026-10-19T00:00:00.000Z',
  },
];

function renderAdmin() {
  return render(
    <MemoryRouter>
      <Admin />
    </MemoryRouter>,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('Instance admin (T10)', () => {
  it('lists users for the first account and resets a password', async () => {
    const fetchMock = mockFetch({
      'GET /api/v1/me': adminMe,
      'GET /api/v1/admin/users': users,
      'POST /api/v1/admin/users/u2/password-reset': { ok: true },
    });
    renderAdmin();

    expect(await screen.findByText('bob')).toBeInTheDocument();
    expect(screen.getByText('alice')).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: 'Reset password' })[1] as HTMLElement);
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'new-secret-123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/v1/admin/users/u2/password-reset',
        expect.objectContaining({ method: 'POST' }),
      ),
    );
    expect(await screen.findByText('Password reset.')).toBeInTheDocument();
  });

  it('hides admin from non-first accounts (no API call)', async () => {
    const fetchMock = mockFetch({
      'GET /api/v1/me': { ...adminMe, is_instance_admin: false },
      'GET /api/v1/admin/users': users,
    });
    renderAdmin();

    expect(await screen.findByText('Instance admin access only.')).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/admin/users'))).toBe(false);
  });

  it('renders the forbidden state when the session is missing (401)', async () => {
    mockFetch({
      'GET /api/v1/me': jsonResponse({ error: 'invalid_credential', hint: 'no session' }, 401),
    });
    renderAdmin();
    expect(await screen.findByText('Instance admin access only.')).toBeInTheDocument();
  });

  it('renders the forbidden state when the API answers 403', async () => {
    mockFetch({
      'GET /api/v1/me': adminMe,
      'GET /api/v1/admin/users': jsonResponse({ error: 'forbidden', hint: 'admin only' }, 403),
    });
    renderAdmin();
    expect(await screen.findByText('Instance admin access only.')).toBeInTheDocument();
  });
});
