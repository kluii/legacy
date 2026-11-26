/** Digest data model: raw rows in, one deterministic Digest out (no LLM). */

export type DigestActorKind = 'human' | 'agent';

export interface DigestEventRow {
  id: number;
  board_id: string;
  type: string;
  payload: unknown;
  created_at: Date;
  actor_kind: string | null;
  actor_label: string | null;
  actor_user_id: string | null;
}

export interface DigestBoard {
  id: string;
  name: string;
  columns: { id: string; name: string }[];
}

export interface DigestCard {
  id: string;
  board_id: string;
  title: string;
  assignee: string | null;
  due_at: Date | null;
  column_id: string;
  updated_at: Date;
}

export interface DigestActivityGroup {
  actor: string;
  kind: DigestActorKind;
  user_id: string | null;
  count: number;
  lines: string[];
}

export type PriorityReason = 'overdue' | 'due_today' | 'tomorrow' | 'recent';

export interface DigestPriorityItem {
  card_id: string;
  board_id: string;
  board_name: string;
  title: string;
  column: string | null;
  assignee: string;
  due_at: string | null;
  reason: PriorityReason;
  days_late?: number;
}

export interface Digest {
  date: string;
  generated_at: string;
  window: { from: string; to: string };
  boards: { id: string; name: string }[];
  agents_did: DigestActivityGroup[];
  humans_did: DigestActivityGroup[];
  your_priority: DigestPriorityItem[];
}

export interface DigestInput {
  user: { id: string; username: string };
  boards: DigestBoard[];
  events: DigestEventRow[];
  cards: DigestCard[];
  window_start: Date;
  now: Date;
}
