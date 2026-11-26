/**
 * Type-only mirror of the frozen `server/src/contracts/**` zod schemas.
 * The scaffold was supposed to ship a generated copy at this path but did not;
 * deviation recorded in /root/klui-workers/w2-deviations.md. Do not invent
 * fields: optional extras below exist only where docs/01 screens need data the
 * frozen contract does not list (same deviation entry) and are tolerated at
 * runtime when absent.
 */

export type Level = 'ro' | 'rw' | 'creator';
export type ShareMode = 'ro' | 'rw';

export type ErrorShape = {
  error: string;
  hint: string;
};

export type User = {
  id: string;
  username: string;
  email: string | null;
  is_instance_admin: boolean;
  created_at: string;
};

export type Me = {
  username: string;
  email: string | null;
  is_instance_admin: boolean;
  key: { last4: string; created_at: string } | null;
};

export type RegeneratedKey = { key: string };

export type UpdateMeInput = { email: string };

export type DigestChannel = 'webhook' | 'email';

export type DigestPref = {
  enabled: boolean;
  hour: number;
  webhook_url: string | null;
  email_ready: boolean;
  last_digest_at: string | null;
};

export type DigestPatch = {
  enabled?: boolean;
  hour?: number;
  webhook_url?: string | null;
};

export type DigestTestResult = {
  delivered: DigestChannel[];
  errors?: string | string[];
};

export type InstanceInfo = { name: string };

export type Column = {
  id: string;
  name: string;
  position: number;
};

export type MemberName = {
  name: string;
  position: number;
};

export type Card = {
  id: string;
  column_id: string;
  title: string;
  description: string | null;
  assignee: string | null;
  tags: string[];
  /** ISO instant at UTC midnight, or null when the card has no deadline. */
  due_at: string | null;
  /** Checked off in place — the card keeps its column. */
  done: boolean;
  position: number;
  created_at: string;
  updated_at: string;
};

export type BoardSummary = {
  id: string;
  name: string;
  role: Level;
  archived?: boolean;
  /** Frozen contract since round-3: absolute UTC auto-archive instant, null = Never. */
  member_count?: number;
  /** Frozen contract since round-3. */
  archive_at?: string | null;
  /** Frozen contract since round-3 — OWNED boards only. */
  share_url?: string;
  /** Frozen contract since round-3 — creator-only on board state. */
  share_mode?: ShareMode;
};

export type BoardWithArchive = {
  id: string;
  name: string;
  archive_after_days: number | null;
  archive_at: string | null;
  archived_at: string | null;
  created_at: string;
};

export type BoardDetail = BoardWithArchive & {
  role: 'creator';
  share_url: string;
  archived: boolean;
  columns: Column[];
  member_names: MemberName[];
};

export type BoardState = {
  id: string;
  name: string;
  level: Level;
  archived: boolean;
  archive_after_days: number | null;
  archive_at: string | null;
  archived_at: string | null;
  columns: Column[];
  cards: Card[];
  member_names: MemberName[];
  /** Board tag palette: every tag used or pre-created, with its #rrggbb chip color. */
  tag_colors: TagColor[];
  /** Client-side cache fed by GET /cards/:id/comments and comment SSE events. */
  comments?: Record<string, Comment[]>;
  /** Frozen contract since round-3: creator-only share fields. */
  share_url?: string;
  /** Frozen contract since round-3: creator-only share fields. */
  share_mode?: ShareMode;
};

export type Comment = {
  id: string;
  body: string;
  author_type: 'human' | 'agent';
  author_label: string;
  created_at: string;
};

export type AddCommentInput = {
  body: string;
  author_label?: string;
};

export type ShareResponse = {
  share_url: string;
  mode: ShareMode;
  share_version: number;
};

export type MembersResponse = {
  member_names: MemberName[];
};

export type BoardKey = {
  id: string;
  level: ShareMode;
  label: string | null;
  last4: string;
  created_at: string;
  last_used_at: string | null;
  expires_at: string | null;
  revoked_at: string | null;
};

export type CreateBoardKeyInput = {
  level: ShareMode;
  label?: string;
  expires_in_days?: number;
};

export type IssuedBoardKey = BoardKey & { key: string };

export type ImportLoss = {
  item: string;
  reason: string;
};

export type TrelloImportReport = {
  board_name: string;
  columns: number;
  cards: number;
  labels: number;
  members: number;
  comments: number;
  losses: ImportLoss[];
  notes: string[];
};

export type BoardImportResult = {
  board: { id: string; name: string; share_url?: string };
  imported: { columns: number; cards: number; members: number; comments: number };
  losses: ImportLoss[];
  report?: TrelloImportReport;
};

export type BoardKeyRevocation = { revoked: true; id: string };

export type Connection = {
  user_id: string;
  username: string;
  level: ShareMode;
  created_at: string;
};

export type DeletionConfirmation = {
  deleted: true;
  id: string;
};

export type BoardTemplate = 'blank' | 'classic' | 'review';

export type CreateBoardInput = {
  name: string;
  members: string[];
  archive_after_days?: number | null;
  archive_on?: string | null;
  template?: BoardTemplate;
};

export type BoardWebhook = {
  url: string;
  created_at: string;
  last_delivery_at: string | null;
  last_status: number | null;
};

export type BoardWebhookView = { webhook: BoardWebhook | null } | BoardWebhook;

export type TagColor = {
  name: string;
  color: string;
};

export type CreateCardInput = {
  title: string;
  description?: string | null;
  assignee?: string | null;
  tags?: string[];
  due_at?: string | null;
  done?: boolean;
  column: string;
  client_ref?: string;
};

export type PatchCardInput = {
  title?: string;
  description?: string | null;
  assignee?: string | null;
  tags?: string[];
  due_at?: string | null;
  done?: boolean;
};

export type MoveCardInput = {
  column: string;
  /** Card ids the moved card will sit between; omit both to append to the end. */
  before?: string | null;
  after?: string | null;
};

export type AdminUser = {
  id: string;
  username: string;
  email: string | null;
  is_instance_admin: boolean;
  created_at: string;
};
