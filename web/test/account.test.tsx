import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Account } from '../src/pages/Account';
import { mockFetch } from './helpers';

const me = {
  username: 'alice',
  email: 'alice@example.com',
  is_instance_admin: true,
  key: null,
};

afterEach(() => vi.unstubAllGlobals());

describe('Account panel (T8)', () => {
  it('renders the MCP config containing /mcp and the verbatim agent prompt', async () => {
    mockFetch({ 'GET /api/v1/me': me });
    render(
      <MemoryRouter>
        <Account />
      </MemoryRouter>,
    );

    const config = await screen.findByTestId('mcp-config');
    expect(config).toHaveTextContent('/mcp');
    expect(config).toHaveTextContent('mcpServers');
    expect(config).toHaveTextContent('Authorization');

    const prompt = screen.getByTestId('agent-prompt');
    expect(prompt.textContent).toContain('You are connected to my Klui instance at');
    expect(prompt.textContent).toContain(
      'Call list_boards first; every tool takes the target board as its first',
    );
    expect(prompt.textContent).toContain('Use the Klui MCP server (HTTP streamable, URL:');
  });

  it('regenerates the key once and reveals the plaintext with a warning', async () => {
    mockFetch({
      'GET /api/v1/me': me,
      'POST /api/v1/me/key/regenerate': { key: 'klui_abcdefghijklmnopqrstuvwxyz012345' },
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(
      <MemoryRouter>
        <Account />
      </MemoryRouter>,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Generate key' }));
    expect(await screen.findByTestId('revealed-key')).toHaveTextContent(
      'klui_abcdefghijklmnopqrstuvwxyz012345',
    );
    expect(screen.getByTestId('revealed-key')).toHaveTextContent('shown once');
  });

  it('shows existing key metadata and asks before regenerating', async () => {
    mockFetch({
      'GET /api/v1/me': {
        ...me,
        key: { last4: '2345', created_at: '2026-10-19T00:00:00.000Z' },
      },
    });
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(
      <MemoryRouter>
        <Account />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Active key ending 2345')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Regenerate key' }));
    expect(confirmSpy).toHaveBeenCalled();
  });
});
