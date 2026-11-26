import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DigestPref } from '../src/api/types';
import { Account } from '../src/pages/Account';
import { jsonResponse, mockFetch } from './helpers';

const me = {
  username: 'alice',
  email: 'alice@example.com',
  is_instance_admin: false,
  key: null,
};

const digest: DigestPref = {
  enabled: false,
  hour: 8,
  webhook_url: null,
  email_ready: false,
  last_digest_at: null,
};

type FetchMock = ReturnType<typeof mockFetch>;

function patchCalls(fetchMock: FetchMock) {
  return fetchMock.mock.calls.filter(
    ([input, init]) => String(input).endsWith('/api/v1/me/digest') && init?.method === 'PATCH',
  );
}

function renderAccount() {
  return render(
    <MemoryRouter>
      <Account />
    </MemoryRouter>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Daily digest card', () => {
  it('renders the persisted state, including the email not configured chip', async () => {
    mockFetch({
      'GET /api/v1/me': me,
      'GET /api/v1/me/digest': {
        ...digest,
        enabled: true,
        webhook_url: 'https://hooks.example.com/digest',
      },
    });
    renderAccount();

    expect(await screen.findByText('Daily digest')).toBeInTheDocument();
    expect(await screen.findByTestId('digest-enabled')).toBeChecked();
    // Radix select: the trigger carries the current value as text, not a form value.
    expect(screen.getByTestId('digest-hour')).toHaveTextContent('08:00');
    expect(screen.getByTestId('digest-webhook')).toHaveValue('https://hooks.example.com/digest');
    expect(screen.getByTestId('digest-last-sent')).toHaveTextContent('Never sent');
    expect(screen.getByTestId('digest-email-chip')).toHaveTextContent('email not configured');
  });

  it('PATCHes enabled and flips the toggle instantly', async () => {
    const fetchMock = mockFetch({
      'GET /api/v1/me': me,
      'GET /api/v1/me/digest': digest,
      'PATCH /api/v1/me/digest': (init?: RequestInit) =>
        jsonResponse({
          ...digest,
          ...(JSON.parse(String(init?.body)) as Partial<DigestPref>),
        }),
    });
    renderAccount();

    const toggle = await screen.findByTestId('digest-enabled');
    fireEvent.click(toggle);
    expect(toggle).toBeChecked();
    await waitFor(() => {
      const calls = patchCalls(fetchMock);
      expect(calls).toHaveLength(1);
      expect(JSON.parse(String(calls[0][1]?.body))).toEqual({ enabled: true });
    });
  });

  it('PATCHes the integer hour when the select changes', async () => {
    const fetchMock = mockFetch({
      'GET /api/v1/me': me,
      'GET /api/v1/me/digest': digest,
      'PATCH /api/v1/me/digest': (init?: RequestInit) =>
        jsonResponse({
          ...digest,
          ...(JSON.parse(String(init?.body)) as Partial<DigestPref>),
        }),
    });
    renderAccount();

    fireEvent.click(await screen.findByTestId('digest-hour'));
    fireEvent.click(await screen.findByRole('option', { name: '09:00' }));

    await waitFor(() => {
      const calls = patchCalls(fetchMock);
      expect(calls).toHaveLength(1);
      expect(JSON.parse(String(calls[0][1]?.body))).toEqual({ hour: 9 });
    });
  });

  it('saves an https webhook URL', async () => {
    const fetchMock = mockFetch({
      'GET /api/v1/me': me,
      'GET /api/v1/me/digest': digest,
      'PATCH /api/v1/me/digest': (init?: RequestInit) =>
        jsonResponse({
          ...digest,
          ...(JSON.parse(String(init?.body)) as Partial<DigestPref>),
        }),
    });
    renderAccount();

    const input = await screen.findByTestId('digest-webhook');
    fireEvent.change(input, { target: { value: 'https://discord.com/api/webhooks/123/token' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      const calls = patchCalls(fetchMock);
      expect(calls).toHaveLength(1);
      expect(JSON.parse(String(calls[0][1]?.body))).toEqual({
        webhook_url: 'https://discord.com/api/webhooks/123/token',
      });
    });
    expect(await screen.findByRole('button', { name: 'Clear' })).toBeInTheDocument();
  });

  it('clears the webhook with null after confirmation', async () => {
    const fetchMock = mockFetch({
      'GET /api/v1/me': me,
      'GET /api/v1/me/digest': { ...digest, webhook_url: 'https://hooks.example.com/digest' },
      'PATCH /api/v1/me/digest': (init?: RequestInit) =>
        jsonResponse({
          ...digest,
          ...(JSON.parse(String(init?.body)) as Partial<DigestPref>),
        }),
    });
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderAccount();

    fireEvent.click(await screen.findByRole('button', { name: 'Clear' }));

    await waitFor(() => {
      const calls = patchCalls(fetchMock);
      expect(calls).toHaveLength(1);
      expect(JSON.parse(String(calls[0][1]?.body))).toEqual({ webhook_url: null });
    });
    expect(confirmSpy).toHaveBeenCalled();
    await waitFor(() => expect(screen.getByTestId('digest-webhook')).toHaveValue(''));
  });

  it('shows the server hint verbatim when http:// is rejected', async () => {
    const hint = 'Webhook URL must use https://.';
    mockFetch({
      'GET /api/v1/me': me,
      'GET /api/v1/me/digest': digest,
      'PATCH /api/v1/me/digest': () => jsonResponse({ error: 'invalid_webhook_url', hint }, 400),
    });
    renderAccount();

    const input = await screen.findByTestId('digest-webhook');
    fireEvent.change(input, { target: { value: 'http://example.com/hook' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(hint);
  });

  it('sends a test and renders the delivered channels', async () => {
    const fetchMock = mockFetch({
      'GET /api/v1/me': me,
      'GET /api/v1/me/digest': { ...digest, enabled: true },
      'POST /api/v1/me/digest/test': { delivered: ['webhook'] },
    });
    renderAccount();

    fireEvent.click(await screen.findByRole('button', { name: 'Send a test now' }));

    const status = await screen.findByTestId('digest-test-status');
    expect(status).toHaveTextContent('webhook');
    expect(
      fetchMock.mock.calls.some(
        ([input, init]) => String(input).endsWith('/api/v1/me/digest/test') && init?.method === 'POST',
      ),
    ).toBe(true);
  });

  it('renders the test errors field verbatim', async () => {
    mockFetch({
      'GET /api/v1/me': me,
      'GET /api/v1/me/digest': { ...digest, enabled: true },
      'POST /api/v1/me/digest/test': {
        delivered: [],
        errors: ['webhook: delivery failed (503)', 'email: not configured'],
      },
    });
    renderAccount();

    fireEvent.click(await screen.findByRole('button', { name: 'Send a test now' }));

    const status = await screen.findByTestId('digest-test-status');
    expect(status).toHaveTextContent('webhook: delivery failed (503) email: not configured');
  });

  it('shows the server hint verbatim when the test request fails', async () => {
    const hint = 'digest test failed: no channel configured';
    mockFetch({
      'GET /api/v1/me': me,
      'GET /api/v1/me/digest': { ...digest, enabled: true },
      'POST /api/v1/me/digest/test': () => jsonResponse({ error: 'digest_test_failed', hint }, 400),
    });
    renderAccount();

    fireEvent.click(await screen.findByRole('button', { name: 'Send a test now' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(hint);
  });
});
