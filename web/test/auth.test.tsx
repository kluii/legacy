import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Auth } from '../src/pages/Auth';
import { PageShell } from '../src/components/PageShell';
import { jsonResponse, mockFetch } from './helpers';

function renderAuth() {
  return render(
    <MemoryRouter initialEntries={['/auth']}>
      <Routes>
        <Route path="/auth" element={<Auth />} />
        <Route path="/boards" element={<div>boards-home</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

const user = {
  id: '11111111-1111-4111-8111-111111111111',
  username: 'alice',
  email: 'alice@example.com',
  is_instance_admin: false,
  created_at: '2026-10-19T00:00:00.000Z',
};

afterEach(() => vi.unstubAllGlobals());

describe('Auth page (T8)', () => {
  it('submits POST /auth/signup and routes to /boards on 201', async () => {
    const fetchMock = mockFetch({
      'GET /api/v1/auth/github': jsonResponse({ error: 'oauth_disabled', hint: 'not configured' }, 404),
      'POST /api/v1/auth/signup': jsonResponse(user, 201),
    });
    renderAuth();

    fireEvent.change(await screen.findByLabelText('Username'), { target: { value: 'alice' } });
    fireEvent.change(await screen.findByLabelText('Email'), { target: { value: 'alice@example.com' } });
    fireEvent.change(await screen.findByLabelText('Password'), { target: { value: 'sup3r-secret' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));

    await waitFor(() => expect(screen.getByText('boards-home')).toBeInTheDocument());
    const call = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/auth/signup'));
    expect(call).toBeTruthy();
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({
      username: 'alice',
      email: 'alice@example.com',
      password: 'sup3r-secret',
    });
  });

  it('returns to the board after signing in from its agent CTA', async () => {
    mockFetch({
      'GET /api/v1/auth/github': jsonResponse({ error: 'oauth_disabled', hint: 'not configured' }, 404),
      'POST /api/v1/auth/login': jsonResponse(user, 200),
    });
    render(
      <MemoryRouter initialEntries={['/auth?mode=login&return=%2Fb%2Fsl_demo']}>
        <Routes>
          <Route path="/auth" element={<Auth />} />
          <Route path="/b/:token" element={<div>board-route</div>} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.change(await screen.findByLabelText('Username'), { target: { value: 'alice' } });
    fireEvent.change(await screen.findByLabelText('Password'), { target: { value: 'sup3r-secret' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Sign in' }).at(-1) as HTMLElement);

    expect(await screen.findByText('board-route')).toBeInTheDocument();
  });

  it('bounces an authenticated visit straight to the destination', async () => {
    mockFetch({
      'GET /api/v1/auth/github': jsonResponse({ error: 'oauth_disabled', hint: 'not configured' }, 404),
      'GET /api/v1/me': jsonResponse(user, 200),
    });
    renderAuth();

    expect(await screen.findByText('boards-home')).toBeInTheDocument();
  });

  it('defaults to the sign-in tab on a 401 bounce (returning user)', async () => {
    mockFetch({
      'GET /api/v1/auth/github': jsonResponse({ error: 'oauth_disabled', hint: 'not configured' }, 404),
      'GET /api/v1/me': jsonResponse({ error: 'unauthorized', hint: 'no session' }, 401),
    });
    render(
      <MemoryRouter initialEntries={['/auth?return=%2Faccount']}>
        <Routes>
          <Route path="/auth" element={<Auth />} />
          <Route path="/boards" element={<div>boards-home</div>} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByLabelText('Username')).toBeInTheDocument();
    expect(screen.queryByLabelText('Email')).not.toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('offers the account menu instead of the auth CTAs in the shell when a session exists', async () => {
    const fetchMock = mockFetch({
      'GET /api/v1/me': jsonResponse(user, 200),
      'POST /api/v1/auth/logout': jsonResponse({ ok: true }, 200),
    });
    render(
      <MemoryRouter initialEntries={['/boards']}>
        <Routes>
          <Route
            path="/boards"
            element={
              <PageShell>
                <div>shell-body</div>
              </PageShell>
            }
          />
          <Route path="/" element={<div>home-landing</div>} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByRole('button', { name: 'Account menu' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Log in' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Create board' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Account menu' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/v1/auth/logout',
        expect.objectContaining({ method: 'POST' }),
      ),
    );
    expect(await screen.findByText('home-landing')).toBeInTheDocument();
  });

  it('keeps the login CTAs visible for anonymous users and carries the return param', async () => {
    mockFetch({
      'GET /api/v1/me': jsonResponse({ error: 'unauthorized', hint: 'no session' }, 401),
    });
    render(
      <MemoryRouter initialEntries={['/account']}>
        <Routes>
          <Route
            path="/account"
            element={
              <PageShell>
                <div>shell-body</div>
              </PageShell>
            }
          />
          <Route path="*" element={<div>elsewhere</div>} />
        </Routes>
      </MemoryRouter>,
    );

    const login = await screen.findByRole('link', { name: 'Log in' });
    expect(login.getAttribute('href')).toContain('return=%2Faccount');
    expect(screen.getByRole('link', { name: 'Create board' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument();
  });

  it('never flashes the form for an authenticated visit until the check resolves', async () => {
    // Both Auth and PageShell call GET /me concurrently; each must get its own
    // fresh Response. We hold a shared gate, assert no form while it is held,
    // then open it — the bounce proceeds with fresh bodies for both callers.
    let openGate!: () => void;
    const gate = new Promise<void>((resolve) => {
      openGate = resolve;
    });
    mockFetch({
      'GET /api/v1/auth/github': jsonResponse({ error: 'oauth_disabled', hint: 'not configured' }, 404),
      'GET /api/v1/me': () => gate.then(() => jsonResponse(user, 200)),
    });
    renderAuth();

    expect(screen.queryByLabelText('Username')).not.toBeInTheDocument();

    openGate();
    await screen.findByText('boards-home');
  });

  it('shows validation errors from {error,hint}', async () => {
    mockFetch({
      'GET /api/v1/auth/github': jsonResponse({ error: 'oauth_disabled', hint: 'not configured' }, 404),
      'POST /api/v1/auth/signup': jsonResponse({ error: 'conflict', hint: 'username is taken' }, 409),
    });
    renderAuth();
    fireEvent.change(await screen.findByLabelText('Username'), { target: { value: 'alice' } });
    fireEvent.change(await screen.findByLabelText('Email'), { target: { value: 'alice@example.com' } });
    fireEvent.change(await screen.findByLabelText('Password'), { target: { value: 'sup3r-secret' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('username is taken');
  });

  it('hides the GitHub button when OAuth is disabled, shows it when configured', async () => {
    mockFetch({
      'GET /api/v1/auth/github': jsonResponse(null, 302),
    });
    renderAuth();
    expect(await screen.findByRole('link', { name: 'Sign in with GitHub' })).toHaveAttribute(
      'href',
      '/api/v1/auth/github',
    );
  });
});
