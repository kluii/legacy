/**
 * Daily digest (wave 3, opt-in): deterministic builder over persisted events
 * (build.ts — pure, no LLM), query layer (collect.ts), text/HTML rendering
 * (format.ts), webhook/SMTP delivery and the hourly pass (deliver.ts).
 */
export { buildDigest, digestIsEmpty } from './build.js';
export { collectDigest } from './collect.js';
export { digestHtml, digestText } from './format.js';
export {
  deliverDigest,
  runDigestPass,
  smtpConfigured,
  type DeliveryInput,
  type DeliveryResult,
  type DigestChannel,
  type DigestError,
  type DigestLogger,
  type DigestPassResult,
} from './deliver.js';
export type {
  Digest,
  DigestActivityGroup,
  DigestActorKind,
  DigestBoard,
  DigestCard,
  DigestEventRow,
  DigestInput,
  DigestPriorityItem,
  PriorityReason,
} from './types.js';
