import type { PrismaClient } from '@prisma/client';
import type { Actor, Credential } from '../plugins/auth.js';
import { prisma as defaultPrisma } from '../lib/prisma.js';

export interface SseEvent {
  id?: number;
  type: string;
  payload: unknown;
}

interface Subscriber {
  id: string;
  boardId: string;
  credential: Credential;
  send: (event: SseEvent) => void;
}

type Listener = { send: (event: SseEvent) => void };

const MAX_EVENTS = 1000;

type OutboundDispatcher = (boardId: string, event: SseEvent) => void;
let outboundDispatcher: OutboundDispatcher | null = null;

/** Wave 2: bootstrap registers the webhook dispatcher; publish never awaits it. */
export function setOutboundDispatcher(fn: OutboundDispatcher | null): void {
  outboundDispatcher = fn;
}

export class EventBus {
  private readonly subscribers = new Map<string, Set<Subscriber>>();
  private readonly listeners = new Map<string, Set<Listener>>();
  private client: PrismaClient;

  constructor(client: PrismaClient = defaultPrisma) {
    this.client = client;
  }

  /** Persist (unless ephemeral) and fan out one event to a board. */
  async publish(
    boardId: string,
    type: string,
    payload: unknown,
    persist = true,
    actor?: Actor,
  ): Promise<SseEvent> {
    let id: number | undefined;
    if (persist) {
      const row = await this.client.event.create({
        data: {
          board_id: boardId,
          type,
          payload: payload as object,
          actor_kind: actor?.kind ?? null,
          actor_label: actor?.label ?? null,
          actor_user_id: actor?.user_id ?? null,
        },
      });
      id = row.id;
      await this.prune(boardId);
    }
    const event: SseEvent = { id, type, payload };
    const targets = [...(this.subscribers.get(boardId) ?? []), ...(this.listeners.get(boardId) ?? [])];
    for (const target of targets) {
      try {
        target.send(event);
      } catch {
        // A dead stream must not take down the mutating request.
      }
    }
    if (outboundDispatcher) {
      try {
        outboundDispatcher(boardId, event);
      } catch {
        // Outbound delivery is best-effort; never block the mutating request.
      }
    }
    return event;
  }

  private async prune(boardId: string): Promise<void> {
    const cutoff = await this.client.event.findMany({
      where: { board_id: boardId },
      orderBy: { id: 'desc' },
      skip: MAX_EVENTS - 1,
      take: 1,
      select: { id: true },
    });
    if (cutoff[0]) {
      await this.client.event.deleteMany({ where: { board_id: boardId, id: { lt: cutoff[0].id } } });
    }
  }

  async replay(boardId: string, afterId: number): Promise<SseEvent[]> {
    const rows = await this.client.event.findMany({
      where: { board_id: boardId, id: { gt: afterId } },
      orderBy: { id: 'asc' },
    });
    return rows.map((row) => ({ id: row.id, type: row.type, payload: row.payload }));
  }

  /** Lowest retained event id (round-3) — lets /events detect a cursor older than retention. */
  async oldestEventId(boardId: string): Promise<number | null> {
    const row = await this.client.event.findFirst({
      where: { board_id: boardId },
      orderBy: { id: 'asc' },
      select: { id: true },
    });
    return row?.id ?? null;
  }

  /** Register an SSE stream (round-1: board events only, no presence). */
  subscribe(boardId: string, credential: Credential, send: (event: SseEvent) => void): string {
    const id = `${boardId}:${Math.random().toString(36).slice(2)}`;
    const subscriber: Subscriber = { id, boardId, credential, send };
    if (!this.subscribers.has(boardId)) this.subscribers.set(boardId, new Set());
    this.subscribers.get(boardId)!.add(subscriber);
    return id;
  }

  /** Remove an SSE stream (round-1: no presence announcement). */
  unsubscribe(boardId: string, subscriberId: string): void {
    const set = this.subscribers.get(boardId);
    if (!set) return;
    for (const subscriber of set) {
      if (subscriber.id === subscriberId) set.delete(subscriber);
    }
    if (set.size === 0) this.subscribers.delete(boardId);
  }

  /** Extra in-process listener (tests/tools), not a presence viewer. */
  listen(boardId: string, send: (event: SseEvent) => void): () => void {
    if (!this.listeners.has(boardId)) this.listeners.set(boardId, new Set());
    const listener: Listener = { send };
    this.listeners.get(boardId)!.add(listener);
    return () => {
      this.listeners.get(boardId)?.delete(listener);
    };
  }
}

export const bus = new EventBus();
