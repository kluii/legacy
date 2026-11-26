/**
 * Klui API client: one `api` object, every endpoint. Transport lives in
 * http.ts, the board SSE stream in sse.ts — both are re-exported here so
 * existing imports of 'api/client' keep working.
 */
import type {
  AdminUser,
  BoardDetail,
  BoardImportResult,
  BoardKey,
  BoardKeyRevocation,
  BoardState,
  BoardSummary,
  BoardWebhook,
  BoardWebhookView,
  BoardWithArchive,
  Card,
  Column,
  Comment,
  Connection,
  CreateBoardInput,
  CreateBoardKeyInput,
  CreateCardInput,
  DeletionConfirmation,
  DigestPatch,
  DigestPref,
  DigestTestResult,
  InstanceInfo,
  IssuedBoardKey,
  Me,
  MembersResponse,
  MoveCardInput,
  PatchCardInput,
  RegeneratedKey,
  ShareMode,
  ShareResponse,
  TagColor,
  TrelloImportReport,
  UpdateMeInput,
  User,
} from './types';
import { API_BASE, request, requestBlob } from './http';

export { API_BASE, ApiError, bearerToken } from './http';
export type { RequestOptions } from './http';
export { openBoardStream, parseSseFrames, reconnectDelay, SSE_MAX_DELAY_MS } from './sse';
export type { BoardEvent, SseFrame, StreamOptions, StreamStatus } from './sse';

export const api = {
  signup(input: { username: string; email: string; password: string }) {
    return request<User>('/auth/signup', { method: 'POST', body: input });
  },
  login(input: { username: string; password: string }) {
    return request<User>('/auth/login', { method: 'POST', body: input });
  },
  logout() {
    return request<{ ok: true }>('/auth/logout', { method: 'POST' });
  },
  requestPasswordReset(email: string) {
    return request<{ ok: true }>('/auth/password-reset/request', { method: 'POST', body: { email } });
  },
  confirmPasswordReset(token: string, password: string) {
    return request<{ ok: true }>('/auth/password-reset/confirm', {
      method: 'POST',
      body: { token, password },
    });
  },
  async githubEnabled(): Promise<boolean> {
    const response = await fetch(`${API_BASE}/auth/github`, {
      credentials: 'include',
      redirect: 'manual',
    });
    return response.status !== 404;
  },
  githubUrl(): string {
    return `${API_BASE}/auth/github`;
  },
  me() {
    return request<Me>('/me');
  },
  updateMe(input: UpdateMeInput) {
    return request<Me>('/me', { method: 'PATCH', body: input });
  },
  regenerateKey() {
    return request<RegeneratedKey>('/me/key/regenerate', { method: 'POST' });
  },
  revokeKey() {
    return request<{ revoked: true }>('/me/key', { method: 'DELETE' });
  },
  getDigest() {
    return request<DigestPref>('/me/digest');
  },
  patchDigest(input: DigestPatch) {
    return request<DigestPref>('/me/digest', { method: 'PATCH', body: input });
  },
  testDigest() {
    return request<DigestTestResult>('/me/digest/test', { method: 'POST' });
  },
  adminUsers() {
    return request<AdminUser[]>('/admin/users');
  },
  adminResetPassword(userId: string, password: string) {
    return request<{ ok: true }>(`/admin/users/${userId}/password-reset`, {
      method: 'POST',
      body: { password },
    });
  },
  instanceName() {
    return request<InstanceInfo>('/instance');
  },
  listBoards(token?: string | null) {
    return request<BoardSummary[]>('/boards', { token });
  },
  createBoard(input: CreateBoardInput) {
    return request<BoardDetail>('/boards', { method: 'POST', body: input });
  },
  boardState(boardId: string, token?: string | null) {
    return request<BoardState>(`/boards/${boardId}/state`, { token });
  },
  updateBoardMeta(
    boardId: string,
    body: { name?: string; archive_after_days?: number | null; archive_on?: string | null },
  ) {
    return request<BoardWithArchive>(`/boards/${boardId}/meta`, { method: 'PUT', body });
  },
  archiveBoard(boardId: string) {
    return request<BoardWithArchive>(`/boards/${boardId}/archive`, { method: 'POST' });
  },
  restoreBoard(
    boardId: string,
    body: { archive_after_days?: number | null; archive_on?: string | null } = {},
  ) {
    return request<BoardWithArchive>(`/boards/${boardId}/restore`, { method: 'POST', body });
  },
  deleteBoard(boardId: string) {
    return request<DeletionConfirmation>(`/boards/${boardId}`, { method: 'DELETE' });
  },
  setShare(boardId: string, body: { mode?: ShareMode; regenerate?: boolean }) {
    return request<ShareResponse>(`/boards/${boardId}/share`, { method: 'PUT', body });
  },
  setMembers(boardId: string, names: string[]) {
    return request<MembersResponse>(`/boards/${boardId}/members`, { method: 'PUT', body: { names } });
  },
  boardTags(boardId: string, token?: string | null) {
    return request<TagColor[]>(`/boards/${boardId}/tags`, { token });
  },
  setTagColors(boardId: string, input: Record<string, string>) {
    return request<TagColor[]>(`/boards/${boardId}/tags`, { method: 'PUT', body: input });
  },
  getBoardWebhook(boardId: string) {
    return request<BoardWebhookView>(`/boards/${boardId}/webhook`);
  },
  setBoardWebhook(boardId: string, url: string) {
    return request<BoardWebhook>(`/boards/${boardId}/webhook`, { method: 'PUT', body: { url } });
  },
  deleteBoardWebhook(boardId: string) {
    return request<{ revoked: true }>(`/boards/${boardId}/webhook`, { method: 'DELETE' });
  },
  listBoardKeys(boardId: string) {
    return request<BoardKey[]>(`/boards/${boardId}/keys`);
  },
  createBoardKey(boardId: string, input: CreateBoardKeyInput) {
    return request<IssuedBoardKey>(`/boards/${boardId}/keys`, { method: 'POST', body: input });
  },
  revokeBoardKey(boardId: string, keyId: string) {
    return request<BoardKeyRevocation>(`/boards/${boardId}/keys/${keyId}`, { method: 'DELETE' });
  },
  importKluiBoard(input: { data: unknown; board_name?: string; archive_after_days?: number | null }) {
    return request<BoardImportResult>('/boards/import/klui', { method: 'POST', body: input });
  },
  previewTrelloImport(data: unknown) {
    return request<TrelloImportReport>('/boards/import/trello/preview', { method: 'POST', body: { data } });
  },
  importTrelloBoard(input: { data: unknown; board_name?: string }) {
    return request<BoardImportResult>('/boards/import/trello', { method: 'POST', body: input });
  },
  listConnections(boardId: string) {
    return request<Connection[]>(`/boards/${boardId}/connections`);
  },
  setConnectionLevel(boardId: string, userId: string, level: ShareMode) {
    return request<Connection>(`/boards/${boardId}/connections/${userId}`, {
      method: 'PUT',
      body: { level },
    });
  },
  revokeConnection(boardId: string, userId: string) {
    return request<{ revoked: true; user_id: string }>(`/boards/${boardId}/connections/${userId}`, {
      method: 'DELETE',
    });
  },
  createCard(boardId: string, input: CreateCardInput, token?: string | null) {
    return request<Card>(`/boards/${boardId}/cards`, { method: 'POST', body: input, token });
  },
  patchCard(cardId: string, input: PatchCardInput, token?: string | null) {
    return request<Card>(`/cards/${cardId}`, { method: 'PATCH', body: input, token });
  },
  moveCard(cardId: string, input: MoveCardInput, token?: string | null) {
    return request<Card>(`/cards/${cardId}/move`, { method: 'POST', body: input, token });
  },
  deleteCard(cardId: string, token?: string | null) {
    return request<DeletionConfirmation>(`/cards/${cardId}`, { method: 'DELETE', token });
  },
  listComments(cardId: string, token?: string | null) {
    return request<Comment[]>(`/cards/${cardId}/comments`, { token });
  },
  addComment(cardId: string, body: string, authorLabel?: string, token?: string | null) {
    return request<Comment>(`/cards/${cardId}/comments`, {
      method: 'POST',
      body: { body, ...(authorLabel ? { author_label: authorLabel } : {}) },
      token,
    });
  },
  deleteComment(commentId: string, token?: string | null) {
    return request<DeletionConfirmation>(`/comments/${commentId}`, { method: 'DELETE', token });
  },
  bulkCards(boardId: string, column: string, lines: string[], token?: string | null) {
    return request<{ cards: Card[] }>(`/boards/${boardId}/cards/bulk`, {
      method: 'POST',
      body: { column, lines },
      token,
    });
  },
  createColumn(boardId: string, name: string, token?: string | null) {
    return request<Column>(`/boards/${boardId}/columns`, { method: 'POST', body: { name }, token });
  },
  patchColumn(columnId: string, body: { name?: string; position?: number }, token?: string | null) {
    return request<Column>(`/columns/${columnId}`, { method: 'PATCH', body, token });
  },
  deleteColumn(columnId: string, token?: string | null) {
    return request<DeletionConfirmation>(`/columns/${columnId}`, { method: 'DELETE', token });
  },
  async exportBoard(boardId: string, format: 'md' | 'json', token?: string | null): Promise<Blob> {
    return requestBlob(`/boards/${boardId}/export.${format}`, token);
  },
  /**
   * Auto-connect a signed-in visitor. The server requires BOTH the session
   * cookie and the current share bearer, so pass the board's share token.
   */
  openLink(boardId: string, token?: string | null) {
    return request<{ connected: boolean; board_id: string; level: string }>(`/boards/${boardId}/links/open`, {
      method: 'POST',
      token,
    });
  },
};
