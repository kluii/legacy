import { baseUrl } from './base-url.js';
import { deriveShareToken } from '../services/secrets.js';

/**
 * Absolute share URL /b/<derived token> for a board's current share version.
 * Lives in lib so services (boards list, state) and routes (share, boards)
 * share ONE definition.
 */
export function shareUrl(boardId: string, version: number, base = baseUrl()): string {
  return `${base}/b/${deriveShareToken(boardId, version)}`;
}
