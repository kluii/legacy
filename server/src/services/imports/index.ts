/**
 * Board imports (round-5): versioned Klui round-trip restore + bounded Trello
 * JSON import. Both paths share one persistence helper (imports/shared.ts), so
 * caps and ownership rules stay identical. Uploaded content is only data: no
 * URL is fetched.
 */
export { importKluiBoard } from './klui.js';
export { importTrelloBoard, previewTrelloBoard, type TrelloReport } from './trello.js';
export type { ImportLoss, ImportCounts, ImportResult, KluiExport } from './shared.js';
