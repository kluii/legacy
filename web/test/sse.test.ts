import { afterEach, describe, expect, it, vi } from 'vitest';
import { API_BASE, openBoardStream, reconnectDelay, SSE_MAX_DELAY_MS } from '../src/api/client';

function streamOf(body: string): Response {
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode(body));
        controller.close();
      },
    }),
    { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
  );
}

function endlessStream(): Response {
  return new Response(new ReadableStream({ start: () => undefined }), {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

afterEach(() => vi.unstubAllGlobals());

describe('reconnect backoff', () => {
  it('grows exponentially, stays jittered and never exceeds the cap', () => {
    expect(reconnectDelay(0, () => 0.5)).toBe(1_000);
    expect(reconnectDelay(1, () => 0.5)).toBe(2_000);
    expect(reconnectDelay(2, () => 0.5)).toBe(4_000);
    expect(reconnectDelay(10, () => 0.5)).toBe(SSE_MAX_DELAY_MS);
    expect(reconnectDelay(10, () => 0)).toBe(24_000);
    expect(reconnectDelay(99, () => 1)).toBe(SSE_MAX_DELAY_MS);
    expect(reconnectDelay(0, () => 0)).toBe(800);
  });
});

describe('openBoardStream resume', () => {
  it('reconnects with Last-Event-ID and the share bearer', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), init });
      return calls.length === 1
        ? streamOf('event: card.deleted\nid: 42\ndata: {"id":"card1"}\n\n')
        : endlessStream();
    });
    vi.stubGlobal('fetch', fetchMock);

    const events: string[] = [];
    const statuses: string[] = [];
    const close = openBoardStream(
      'b1',
      'token-one',
      (event) => events.push(`${event.type}:${event.id ?? ''}`),
      () => undefined,
      { reconnect: () => 0, onStatus: (status) => statuses.push(status) },
    );

    await vi.waitFor(() => expect(calls.length).toBeGreaterThanOrEqual(2));
    expect(events).toEqual(['card.deleted:42']);
    expect(statuses).toContain('open');
    expect(statuses).toContain('reconnecting');
    expect(calls[0].url).toBe(`${API_BASE}/boards/b1/events`);

    const resumed = calls[1].init?.headers as Record<string, string>;
    expect(resumed['Last-Event-ID']).toBe('42');
    expect(resumed.Authorization).toBe('Bearer sl_token-one');
    close();
  });
});
