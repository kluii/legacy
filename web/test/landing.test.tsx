import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useParams } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Landing } from '../src/pages/Landing';
import { mockFetch } from './helpers';

afterEach(() => vi.unstubAllGlobals());

function BoardProbe() {
  const { token } = useParams();
  return <div data-testid="board-route">{token}</div>;
}

describe('Landing instance name', () => {
  it('renders the name returned by GET /api/v1/instance', async () => {
    mockFetch({ 'GET /api/v1/instance': { name: 'Acme Klui' } });
    render(
      <MemoryRouter>
        <Landing />
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { name: 'Acme Klui' })).toBeInTheDocument();
  });

  it('falls back to Klui when the instance call fails', async () => {
    mockFetch({});
    render(
      <MemoryRouter>
        <Landing />
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { name: 'Klui' })).toBeInTheDocument();
  });

  it('opens the board from a pasted share link', async () => {
    mockFetch({ 'GET /api/v1/instance': { name: 'Acme Klui' } });
    render(
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/b/:token" element={<BoardProbe />} />
        </Routes>
      </MemoryRouter>,
    );

    const input = await screen.findByLabelText('Have a board link?');
    fireEvent.change(input, { target: { value: 'https://klui.example/b/sl_9f4c2a71' } });
    fireEvent.submit(input.closest('form')!);

    expect(await screen.findByTestId('board-route')).toHaveTextContent('sl_9f4c2a71');
  });

  it('sends the wordmark to the hero anchor', async () => {
    mockFetch({ 'GET /api/v1/instance': { name: 'Acme Klui' } });
    const { container } = render(
      <MemoryRouter>
        <Landing />
      </MemoryRouter>,
    );

    const wordmark = await screen.findByRole('link', { name: 'Acme Klui' });
    expect(wordmark).toHaveAttribute('href', '#hero');
    expect(container.querySelector('#hero')).not.toBeNull();
  });

  it('renders the Dovetail self-host compose command', async () => {
    mockFetch({ 'GET /api/v1/instance': { name: 'Acme Klui' } });
    render(
      <MemoryRouter>
        <Landing />
      </MemoryRouter>,
    );

    expect(await screen.findByText(/git clone .* && docker compose up -d --build/)).toBeInTheDocument();
  });

  it('renders the real product limits and de-emphasised lifecycle copy', async () => {
    mockFetch({ 'GET /api/v1/instance': { name: 'Acme Klui' } });
    render(
      <MemoryRouter>
        <Landing />
      </MemoryRouter>,
    );

    expect(await screen.findByText('MCP tools')).toBeInTheDocument();
    expect(screen.getByText('read-only grace')).toBeInTheDocument();
    expect(screen.getByText('accounts to contribute')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Disposable when the work is done.' })).toBeInTheDocument();
  });

  it('leads with the real board capture and real product screenshots', async () => {
    mockFetch({ 'GET /api/v1/instance': { name: 'Acme Klui' } });
    render(
      <MemoryRouter>
        <Landing />
      </MemoryRouter>,
    );

    expect(await screen.findByAltText(/The Klui board with four columns/)).toHaveAttribute(
      'src',
      '/screenshots/board.png',
    );
    expect(screen.getByAltText(/The Klui boards list/)).toHaveAttribute('src', '/screenshots/boards.png');
    expect(screen.getByAltText(/The Klui account panel/)).toHaveAttribute('src', '/screenshots/account.png');
    expect(screen.getByText('One link for people and agents.')).toBeInTheDocument();
  });
});
