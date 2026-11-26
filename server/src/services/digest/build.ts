/**
 * Deterministic digest grouping and priority ordering. Pure: no IO, no clock,
 * no LLM — every string is derived from the event type + payload.
 */
import type {
  Digest,
  DigestActivityGroup,
  DigestActorKind,
  DigestInput,
  DigestPriorityItem,
  PriorityReason,
} from './types.js';

type Payload = Record<string, unknown>;

function asPayload(value: unknown): Payload {
  return value && typeof value === 'object' ? (value as Payload) : {};
}

function cardOf(payload: Payload): Payload {
  return asPayload(payload.card);
}

function cardTitle(payload: Payload): string | null {
  const title = cardOf(payload).title;
  return typeof title === 'string' ? title : null;
}

function cardColumnId(payload: Payload): string | null {
  const id = cardOf(payload).column_id;
  return typeof id === 'string' ? id : null;
}

function cardAssignee(payload: Payload): string | null {
  const assignee = cardOf(payload).assignee;
  return typeof assignee === 'string' ? assignee : null;
}

function localDateKey(value: Date): string {
  const y = value.getFullYear();
  const m = String(value.getMonth() + 1).padStart(2, '0');
  const d = String(value.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDays(key: string, days: number): string {
  const [y, m, d] = key.split('-').map((part) => Number.parseInt(part, 10));
  const next = new Date(Date.UTC(y, m - 1, d + days));
  return next.toISOString().slice(0, 10);
}

function utcDay(key: string): number {
  const [y, m, d] = key.split('-').map((part) => Number.parseInt(part, 10));
  return Date.UTC(y, m - 1, d);
}

function dueKey(value: Date | null): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}

function describeEvent(
  type: string,
  payload: Payload,
  columns: Map<string, string>,
  titles: Map<string, string>,
  lastColumn: Map<string, string>,
): string | null {
  const title = cardTitle(payload);
  const rawId = cardOf(payload).id ?? payload.card_id ?? (type === 'card.deleted' ? payload.id : undefined);
  const cardId = typeof rawId === 'string' ? rawId : null;
  const tracked = cardId ? (titles.get(cardId) ?? null) : null;
  const columnId = cardColumnId(payload);
  const column = columnId ? (columns.get(columnId) ?? null) : null;

  switch (type) {
    case 'card.created':
      return column
        ? `created card "${title ?? 'untitled'}" in ${column}`
        : `created card "${title ?? 'untitled'}"`;
    case 'card.updated':
      return `updated card "${title ?? tracked ?? 'untitled'}"`;
    case 'card.moved': {
      const from = cardId ? lastColumn.get(cardId) : undefined;
      if (from && column) return `moved "${title ?? tracked ?? 'untitled'}" ${from} → ${column}`;
      return column
        ? `moved "${title ?? tracked ?? 'untitled'}" to ${column}`
        : `moved "${title ?? tracked ?? 'untitled'}"`;
    }
    case 'card.deleted':
      return tracked ? `deleted card "${tracked}"` : 'deleted a card';
    case 'comment.created':
      return tracked ? `commented on "${tracked}"` : 'commented on a card';
    case 'comment.deleted':
      return 'deleted a comment';
    case 'column.created': {
      const name = asPayload(payload.column).name;
      return typeof name === 'string' ? `created column "${name}"` : 'created a column';
    }
    case 'column.updated': {
      const name = asPayload(payload.column).name;
      return typeof name === 'string' ? `updated column "${name}"` : 'updated a column';
    }
    case 'column.deleted':
      return 'deleted a column';
    case 'board.updated':
      return 'updated the board';
    case 'board.archived':
      return 'archived the board';
    case 'board.restored':
      return 'restored the board';
    case 'board.purged':
      return 'deleted the board';
    default:
      return null;
  }
}

function trackCard(
  payload: Payload,
  columns: Map<string, string>,
  titles: Map<string, string>,
  lastColumn: Map<string, string>,
): void {
  const card = cardOf(payload);
  const id = typeof card.id === 'string' ? card.id : null;
  if (!id) return;
  const title = typeof card.title === 'string' ? card.title : null;
  if (title) titles.set(id, title);
  const columnId = typeof card.column_id === 'string' ? card.column_id : null;
  if (columnId) {
    const name = columns.get(columnId);
    if (name) lastColumn.set(id, name);
  }
}

export function buildDigest(input: DigestInput): Digest {
  const columns = new Map<string, string>();
  const boardNames = new Map<string, string>();
  for (const board of input.boards) {
    boardNames.set(board.id, board.name);
    for (const column of board.columns) columns.set(column.id, column.name);
  }

  const titles = new Map<string, string>();
  const lastColumn = new Map<string, string>();
  const groups: Record<DigestActorKind, Map<string, DigestActivityGroup>> = {
    agent: new Map(),
    human: new Map(),
  };

  const events = [...input.events].sort((a, b) => (a.id ?? 0) - (b.id ?? 0));
  for (const event of events) {
    const kind: DigestActorKind | null =
      event.actor_kind === 'agent' || event.actor_kind === 'human' ? event.actor_kind : null;
    if (kind) {
      const label = event.actor_label?.trim() || (kind === 'agent' ? 'agent' : 'unknown');
      let group = groups[kind].get(label);
      if (!group) {
        group = { actor: label, kind, user_id: event.actor_user_id, count: 0, lines: [] };
        groups[kind].set(label, group);
      }
      group.count += 1;
      if (event.type !== 'snapshot.required') {
        const text = describeEvent(event.type, asPayload(event.payload), columns, titles, lastColumn);
        if (text && group.lines.length < 10) group.lines.push(text);
      }
    }
    trackCard(asPayload(event.payload), columns, titles, lastColumn);
  }

  const sortGroups = (map: Map<string, DigestActivityGroup>) =>
    [...map.values()].sort((a, b) => b.count - a.count || a.actor.localeCompare(b.actor));

  const today = localDateKey(input.now);
  const tomorrow = addDays(today, 1);
  const recent = new Set<string>();
  for (const event of events) {
    if (event.type !== 'card.created' && event.type !== 'card.updated') continue;
    const payload = asPayload(event.payload);
    if (cardAssignee(payload) !== input.user.username) continue;
    const id = cardOf(payload).id;
    if (typeof id === 'string') recent.add(id);
  }

  const priority: DigestPriorityItem[] = [];
  for (const card of input.cards) {
    if (card.assignee !== input.user.username) continue;
    const key = dueKey(card.due_at);
    let reason: PriorityReason | null = null;
    let daysLate: number | undefined;
    if (key && key <= tomorrow) {
      if (key < today) {
        reason = 'overdue';
        daysLate = Math.round((utcDay(today) - utcDay(key)) / 86400_000);
      } else if (key === today) {
        reason = 'due_today';
      } else {
        reason = 'tomorrow';
      }
    } else if (recent.has(card.id)) {
      reason = 'recent';
    }
    if (!reason) continue;
    const board = boardNames.get(card.board_id);
    priority.push({
      card_id: card.id,
      board_id: card.board_id,
      board_name: board ?? 'unknown board',
      title: card.title,
      column: columns.get(card.column_id) ?? null,
      assignee: card.assignee,
      due_at: key,
      reason,
      ...(daysLate !== undefined ? { days_late: daysLate } : {}),
    });
  }

  const rank: Record<PriorityReason, number> = { overdue: 0, due_today: 1, tomorrow: 2, recent: 3 };
  priority.sort((a, b) => {
    const byReason = rank[a.reason] - rank[b.reason];
    if (byReason !== 0) return byReason;
    if (a.reason === 'overdue' && b.reason === 'overdue') {
      return (b.days_late ?? 0) - (a.days_late ?? 0);
    }
    const byDue = (a.due_at ?? '9999-99-99').localeCompare(b.due_at ?? '9999-99-99');
    if (byDue !== 0) return byDue;
    return a.title.localeCompare(b.title);
  });

  return {
    date: today,
    generated_at: input.now.toISOString(),
    window: { from: input.window_start.toISOString(), to: input.now.toISOString() },
    boards: input.boards.map((board) => ({ id: board.id, name: board.name })),
    agents_did: sortGroups(groups.agent),
    humans_did: sortGroups(groups.human),
    your_priority: priority,
  };
}

export function digestIsEmpty(digest: Digest): boolean {
  return (
    digest.agents_did.length === 0 && digest.humans_did.length === 0 && digest.your_priority.length === 0
  );
}
