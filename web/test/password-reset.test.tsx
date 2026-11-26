/**
 * Password reset UI (Phase 4): the Auth page panel — request by email, confirm
 * from the ?reset= link, both without touching the sign-in tabs.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Auth } from '../src/pages/Auth';
import { jsonResponse, mockFetch } from './helpers';

const sessionless = {
  'GET /api/v1/me': jsonResponse({ error: 'invalid_credential', hint: 'missing' }, 401),
  'GET /api/v1/auth/github': jsonResponse({ error: 'oauth_disabled', hint: 'not configured' }, 404),
};

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/auth" element={<Auth />} />
        <Route path="/boards" element={<div>boards-home</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('password reset UI', () => {
  it('request: posts the email, then shows the enumeration-safe confirmation', async () => {
    const fetchMock = mockFetch({
      ...sessionless,
      'POST /api/v1/auth/password-reset/request': jsonResponse({ ok: true }, 200),
    });
    renderAt('/auth?mode=login');

    fireEvent.click(await screen.findByRole('button', { name: 'Forgot your password?' }));
    fireEvent.change(await screen.findByLabelText('Email'), { target: { value: 'alice@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send the reset link' }));

    await screen.findByText(/a reset link is on its way/i);
    const call = fetchMock.mock.calls.find(([url]) => String(url).includes('/password-reset/request'));
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({ email: 'alice@example.com' });
  });

  it('request: surfaces a clean 503 hint when the instance has no SMTP', async () => {
    mockFetch({
      ...sessionless,
      'POST /api/v1/auth/password-reset/request': jsonResponse(
        { error: 'email_unavailable', hint: 'password reset is not configured; ask the admin' },
        503,
      ),
    });
    renderAt('/auth?mode=login');

    fireEvent.click(await screen.findByRole('button', { name: 'Forgot your password?' }));
    fireEvent.change(await screen.findByLabelText('Email'), { target: { value: 'a@b.co' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send the reset link' }));

    await screen.findByText(/ask the admin/i);
  });

  it('confirm (?reset=token): posts the new password and lands on the sign-in tab', async () => {
    const fetchMock = mockFetch({
      ...sessionless,
      'POST /api/v1/auth/password-reset/confirm': jsonResponse({ ok: true }, 200),
    });
    renderAt('/auth?reset=klp_abc123');

    const passwordInput = await screen.findByLabelText('New password');
    fireEvent.change(passwordInput, { target: { value: 'new-sup3r-secret' } });
    fireEvent.click(screen.getByRole('button', { name: 'Set the new password' }));

    await waitFor(() => expect(screen.getByText('Welcome back')).toBeInTheDocument());
    const call = fetchMock.mock.calls.find(([url]) => String(url).includes('/password-reset/confirm'));
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({
      token: 'klp_abc123',
      password: 'new-sup3r-secret',
    });
  });
});
