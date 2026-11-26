import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Boards } from '../src/pages/Boards';
import { mockFetch } from './helpers';

const boards = [
  {
    id: 'b1',
    name: 'Launch checklist',
    role: 'creator',
    archived: false,
    member_count: 3,
    share_url: 'https://klui.test/b/token-one',
    archive_at: '2026-11-01T00:00:00.000Z',
  },
  { id: 'b2', name: 'Connected board', role: 'rw', archived: false, member_count: 5 },
];

afterEach(() => vi.unstubAllGlobals());

describe('Boards home (T8)', () => {
  it('renders My boards and Connected boards groups from GET /boards', async () => {
    mockFetch({ 'GET /api/v1/boards': boards });
    render(
      <MemoryRouter>
        <Boards />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Launch checklist')).toBeInTheDocument();
    expect(screen.getByText('Connected board')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'My boards' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Connected boards' })).toBeInTheDocument();
    expect(screen.getByText('3 members')).toBeInTheDocument();
    expect(screen.getByText('rw')).toBeInTheDocument();
  });

  it('copies the share link and confirms Delete now before deleting', async () => {
    const fetchMock = mockFetch({
      'GET /api/v1/boards': boards,
      'DELETE /api/v1/boards/b1': { deleted: true, id: 'b1' },
    });
    const writeText = vi.fn(async () => undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(
      <MemoryRouter>
        <Boards />
      </MemoryRouter>,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Copy link' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('https://klui.test/b/token-one'));

    fireEvent.click(screen.getByRole('button', { name: 'Delete now' }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/v1/boards/b1',
        expect.objectContaining({ method: 'DELETE' }),
      ),
    );
  });

  it('uses share_url returned by create for the copy-link affordance', async () => {
    mockFetch({
      'GET /api/v1/boards': [],
      'POST /api/v1/boards': {
        id: 'b9',
        name: 'Fresh board',
        role: 'creator',
        archived: false,
        archive_after_days: null,
        archive_at: null,
        created_at: '2026-10-19T00:00:00.000Z',
        share_url: 'https://klui.test/b/fresh-token',
        columns: [],
        member_names: [{ name: 'alice', position: 0 }],
      },
    });
    const writeText = vi.fn(async () => undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    render(
      <MemoryRouter>
        <Boards />
      </MemoryRouter>,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'New board' }));
    fireEvent.change(screen.getByLabelText('Project name'), { target: { value: 'Fresh board' } });
    fireEvent.change(screen.getByLabelText('Group members'), { target: { value: 'alice' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create board' }));

    expect(await screen.findByText('Fresh board')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Copy link' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('https://klui.test/b/fresh-token'));
  });

  it('renders the preset picker and sends template=review when Review is chosen', async () => {
    const fetchMock = mockFetch({
      'GET /api/v1/boards': [],
      'POST /api/v1/boards': {
        id: 'b10',
        name: 'Review board',
        role: 'creator',
        archived: false,
        archive_after_days: null,
        archive_at: null,
        created_at: '2026-10-20T00:00:00.000Z',
        share_url: 'https://klui.test/b/review-token',
        columns: [],
        member_names: [{ name: 'alice', position: 0 }],
      },
    });
    render(
      <MemoryRouter>
        <Boards />
      </MemoryRouter>,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'New board' }));
    expect(screen.getByLabelText('Preset')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Project name'), { target: { value: 'Review board' } });
    fireEvent.change(screen.getByLabelText('Group members'), { target: { value: 'alice' } });
    fireEvent.click(screen.getByLabelText('Preset'));
    fireEvent.click(await screen.findByRole('option', { name: /^Review/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Create board' }));

    await waitFor(() => {
      const call = fetchMock.mock.calls.find(
        ([url, init]) => String(url) === '/api/v1/boards' && init?.method === 'POST',
      );
      expect(call).toBeTruthy();
      expect(JSON.parse(String(call?.[1]?.body))).toMatchObject({ name: 'Review board', template: 'review' });
    });
  });

  it('sends template=blank when the Blank preset is chosen', async () => {
    const fetchMock = mockFetch({
      'GET /api/v1/boards': [],
      'POST /api/v1/boards': {
        id: 'b12',
        name: 'Empty board',
        role: 'creator',
        archived: false,
        archive_after_days: null,
        archive_at: null,
        created_at: '2026-10-21T00:00:00.000Z',
        share_url: 'https://klui.test/b/blank-token',
        columns: [],
        member_names: [{ name: 'alice', position: 0 }],
      },
    });
    render(
      <MemoryRouter>
        <Boards />
      </MemoryRouter>,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'New board' }));
    fireEvent.change(screen.getByLabelText('Project name'), { target: { value: 'Empty board' } });
    fireEvent.change(screen.getByLabelText('Group members'), { target: { value: 'alice' } });
    fireEvent.click(screen.getByLabelText('Preset'));
    fireEvent.click(await screen.findByRole('option', { name: /^Blank/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Create board' }));

    await waitFor(() => {
      const call = fetchMock.mock.calls.find(
        ([url, init]) => String(url) === '/api/v1/boards' && init?.method === 'POST',
      );
      expect(call).toBeTruthy();
      expect(JSON.parse(String(call?.[1]?.body))).toMatchObject({ name: 'Empty board', template: 'blank' });
    });
  });

  it('omits template when the Classic preset stays selected', async () => {
    const fetchMock = mockFetch({
      'GET /api/v1/boards': [],
      'POST /api/v1/boards': {
        id: 'b11',
        name: 'Classic board',
        role: 'creator',
        archived: false,
        archive_after_days: null,
        archive_at: null,
        created_at: '2026-10-20T00:00:00.000Z',
        share_url: 'https://klui.test/b/classic-token',
        columns: [],
        member_names: [{ name: 'alice', position: 0 }],
      },
    });
    render(
      <MemoryRouter>
        <Boards />
      </MemoryRouter>,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'New board' }));
    fireEvent.change(screen.getByLabelText('Project name'), { target: { value: 'Classic board' } });
    fireEvent.change(screen.getByLabelText('Group members'), { target: { value: 'alice' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create board' }));

    await waitFor(() => {
      const call = fetchMock.mock.calls.find(
        ([url, init]) => String(url) === '/api/v1/boards' && init?.method === 'POST',
      );
      expect(call).toBeTruthy();
      expect(JSON.parse(String(call?.[1]?.body))).not.toHaveProperty('template');
    });
  });

  it('shows the archived chip', async () => {
    mockFetch({
      'GET /api/v1/boards': [{ id: 'b3', name: 'Old board', role: 'creator', archived: true }],
    });
    render(
      <MemoryRouter>
        <Boards />
      </MemoryRouter>,
    );
    expect(await screen.findByText('Archived')).toBeInTheDocument();
  });
});
