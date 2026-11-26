/**
 * Board SSE stream over fetch (EventSource cannot send the Bearer share token —
 * docs/02 §4): frame parsing, Last-Event-ID resume, and jittered exponential
 * backoff with status callbacks.
 */
import { API_BASE, ApiError, bearerToken } from './http';

export type SseFrame = { event: string; data: string; id?: string };

export function parseSseFrames(buffer: string): { frames: SseFrame[]; rest: string } {
  const frames: SseFrame[] = [];
  let rest = buffer;
  let boundary = rest.indexOf('\n\n');
  while (boundary !== -1) {
    const raw = rest.slice(0, boundary);
    rest = rest.slice(boundary + 2);
    let event = 'message';
    let data = '';
    let id: string | undefined;
    for (const line of raw.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) data += `${line.slice(5).trim()}\n`;
      else if (line.startsWith('id:')) id = line.slice(3).trim();
    }
    if (data.endsWith('\n')) data = data.slice(0, -1);
    if (data || event !== 'message') frames.push({ event, data, id });
    boundary = rest.indexOf('\n\n');
  }
  return { frames, rest };
}

export type BoardEvent = { type: string; payload: unknown; id?: string };
export type StreamStatus = 'connecting' | 'open' | 'reconnecting';

export const SSE_MAX_DELAY_MS = 30_000;

/** Exponential backoff with ±20% jitter, capped so a flapping stream stays cheap. */
export function reconnectDelay(attempt: number, random: () => number = Math.random): number {
  const ceiling = Math.min(SSE_MAX_DELAY_MS, 1_000 * 2 ** Math.min(attempt, 5));
  const jitter = ceiling * 0.2 * (random() * 2 - 1);
  return Math.min(SSE_MAX_DELAY_MS, Math.max(250, Math.round(ceiling + jitter)));
}

export type StreamOptions = {
  initialLastEventId?: string | null;
  onStatus?: (status: StreamStatus) => void;
  /** Test seam; production callers keep the jittered exponential default. */
  reconnect?: (attempt: number) => number;
};

/** SSE over fetch: EventSource cannot send the Bearer share token (docs/02 §4). */
export function openBoardStream(
  boardId: string,
  token: string | null,
  onEvent: (event: BoardEvent) => void,
  onError?: (error: unknown) => void,
  options: StreamOptions = {},
): () => void {
  let cancelled = false;
  let lastEventId = options.initialLastEventId ?? null;
  let attempt = 0;
  let active: AbortController | null = null;

  const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

  void (async () => {
    while (!cancelled) {
      active = new AbortController();
      const headers: Record<string, string> = { Accept: 'text/event-stream' };
      if (token) headers.Authorization = `Bearer ${bearerToken(token)}`;
      if (lastEventId) headers['Last-Event-ID'] = lastEventId;
      options.onStatus?.(attempt === 0 ? 'connecting' : 'reconnecting');

      try {
        const response = await fetch(`${API_BASE}/boards/${boardId}/events`, {
          headers,
          credentials: 'include',
          signal: active.signal,
        });
        if (!response.ok || !response.body) {
          throw new ApiError(response.status, 'stream_failed', 'could not open the live board stream');
        }
        options.onStatus?.('open');

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const parsed = parseSseFrames(buffer);
          buffer = parsed.rest;
          for (const frame of parsed.frames) {
            attempt = 0;
            if (frame.id) lastEventId = frame.id;
            if (frame.event === 'ping' || frame.data === '') continue;
            let payload: unknown = frame.data;
            try {
              payload = JSON.parse(frame.data);
            } catch {
              // keep the raw text payload
            }
            onEvent({ type: frame.event, payload, id: frame.id });
          }
        }
        if (cancelled) return;
        onError?.(new Error('live stream ended'));
      } catch (error) {
        if (cancelled || active.signal.aborted) return;
        onError?.(error);
      }

      if (cancelled) return;
      options.onStatus?.('reconnecting');
      const delay = options.reconnect ? options.reconnect(attempt) : reconnectDelay(attempt);
      attempt = Math.min(attempt + 1, 10);
      await wait(delay);
    }
  })();

  return () => {
    cancelled = true;
    active?.abort();
  };
}
