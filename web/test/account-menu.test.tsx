import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PageShell } from '../src/components/PageShell';
import { appliedTheme, applyTheme, getScheme, setScheme } from '../src/lib/color-scheme';
import { jsonResponse, mockFetch } from './helpers';

function memoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key) => store.get(key) ?? null,
    key: (index) => Array.from(store.keys())[index] ?? null,
    removeItem: (key) => void store.delete(key),
    setItem: (key, value) => void store.set(key, String(value)),
  };
}

if (!window.localStorage) {
  Object.defineProperty(window, 'localStorage', { configurable: true, value: memoryStorage() });
}

const me = {
  username: 'alice',
  email: 'alice@example.com',
  is_instance_admin: false,
  key: null,
};

function renderShell(initialEntry = '/boards') {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route
          path="/boards"
          element={
            <PageShell>
              <div>shell-body</div>
            </PageShell>
          }
        />
        <Route path="/account" element={<div>account-page</div>} />
        <Route path="/" element={<div>home-landing</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

function stubMatchMedia(matches: boolean) {
  const listeners = new Set<(event: MediaQueryListEvent) => void>();
  let current = matches;
  const query = {
    get matches() {
      return current;
    },
    media: '(prefers-color-scheme: dark)',
    onchange: null,
    addEventListener: (_: string, listener: (event: MediaQueryListEvent) => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: (event: MediaQueryListEvent) => void) =>
      listeners.delete(listener),
    addListener: (listener: (event: MediaQueryListEvent) => void) => listeners.add(listener),
    removeListener: (listener: (event: MediaQueryListEvent) => void) => listeners.delete(listener),
    dispatchEvent: () => false,
  } as unknown as MediaQueryList;
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => query),
  );
  return {
    query,
    emit(next: boolean) {
      current = next;
      for (const listener of listeners) listener({ matches: next } as MediaQueryListEvent);
    },
  };
}

beforeEach(() => {
  window.localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
  document.querySelector('meta[name="theme-color"]')?.remove();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe('account menu (PageShell)', () => {
  it('shows initials and the account menu with settings and sign out; theme is its own control', async () => {
    mockFetch({ 'GET /api/v1/me': jsonResponse(me, 200) });
    renderShell();

    const trigger = await screen.findByRole('button', { name: 'Account menu' });
    expect(trigger).toHaveTextContent('AL');
    expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Account' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Log in' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Create board' })).not.toBeInTheDocument();

    fireEvent.click(trigger);
    expect(await screen.findByRole('link', { name: 'Account settings' })).toHaveAttribute('href', '/account');
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument();
    // The theme control left the account popover on purpose: an anonymous
    // visitor must be able to switch themes (round-2 pilot feedback).
    expect(screen.queryByRole('radio', { name: 'Dark' })).not.toBeInTheDocument();
  });

  it('uses a dot for single-letter usernames', async () => {
    mockFetch({ 'GET /api/v1/me': jsonResponse({ ...me, username: 'z' }, 200) });
    renderShell();
    expect(await screen.findByRole('button', { name: 'Account menu' })).toHaveTextContent('Z·');
  });

  it('switches theme from its own header control and persists it', async () => {
    mockFetch({ 'GET /api/v1/me': jsonResponse(me, 200) });
    renderShell();

    fireEvent.click(await screen.findByRole('button', { name: 'Theme' }));
    fireEvent.click(await screen.findByRole('radio', { name: 'Light' }));

    expect(document.documentElement.dataset.theme).toBe('light');
    expect(window.localStorage.getItem('klui-theme')).toBe('light');

    // Choosing a theme closes the popover (it is a menu, not a form).
    await waitFor(() => expect(screen.queryByRole('radio', { name: 'Dark' })).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Theme' }));
    fireEvent.click(await screen.findByRole('radio', { name: 'Dark' }));
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(window.localStorage.getItem('klui-theme')).toBe('dark');
  });

  it('applies the media query for System and follows later changes', async () => {
    const media = stubMatchMedia(false);
    mockFetch({ 'GET /api/v1/me': jsonResponse(me, 200) });
    renderShell();

    fireEvent.click(await screen.findByRole('button', { name: 'Theme' }));
    fireEvent.click(await screen.findByRole('radio', { name: 'System' }));

    expect(window.localStorage.getItem('klui-theme')).toBe('system');
    expect(document.documentElement.dataset.theme).toBe('light');

    media.emit(true);
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe('dark'));
  });

  it('offers the theme switch to anonymous visitors too', async () => {
    mockFetch({ 'GET /api/v1/me': jsonResponse({ error: 'unauthorized', hint: 'no session' }, 401) });
    renderShell();

    await screen.findByRole('link', { name: 'Log in' });
    fireEvent.click(screen.getByRole('button', { name: 'Theme' }));
    fireEvent.click(await screen.findByRole('radio', { name: 'Light' }));

    expect(document.documentElement.dataset.theme).toBe('light');
    expect(window.localStorage.getItem('klui-theme')).toBe('light');
  });

  it('signs out from the menu, then lands on /', async () => {
    const fetchMock = mockFetch({
      'GET /api/v1/me': jsonResponse(me, 200),
      'POST /api/v1/auth/logout': jsonResponse({ ok: true }, 200),
    });
    renderShell();

    fireEvent.click(await screen.findByRole('button', { name: 'Account menu' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/v1/auth/logout',
        expect.objectContaining({ method: 'POST' }),
      ),
    );
    expect(await screen.findByText('home-landing')).toBeInTheDocument();
  });

  it('keeps anonymous users on language plus Log in / Create board, with no avatar', async () => {
    mockFetch({ 'GET /api/v1/me': jsonResponse({ error: 'unauthorized', hint: 'no session' }, 401) });
    renderShell();

    expect(await screen.findByRole('link', { name: 'Log in' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Create board' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Account menu' })).not.toBeInTheDocument();
    expect(screen.queryByText('Account settings')).not.toBeInTheDocument();
  });
});

describe('color-scheme lib', () => {
  it('round-trips valid schemes and falls back to dark', () => {
    setScheme('light');
    expect(getScheme()).toBe('light');
    expect(window.localStorage.getItem('klui-theme')).toBe('light');

    setScheme('system');
    expect(getScheme()).toBe('system');

    window.localStorage.setItem('klui-theme', 'neon');
    expect(getScheme()).toBe('dark');
  });

  it('applies the theme to the document and its theme-color meta', () => {
    applyTheme('light');
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(document.querySelector('meta[name="theme-color"]')).toHaveAttribute('content', '#fafaf9');

    applyTheme('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.querySelector('meta[name="theme-color"]')).toHaveAttribute('content', '#0a0a0a');
  });

  it('resolves system through matchMedia', () => {
    stubMatchMedia(true);
    expect(appliedTheme('system')).toBe('dark');
    expect(appliedTheme('light')).toBe('light');

    vi.stubGlobal('matchMedia', undefined);
    expect(appliedTheme('system')).toBe('dark');
  });
});
