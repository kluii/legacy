/**
 * Trello JSON import (round-5): bounded two-step preview→confirm. Uploaded
 * content is only data: no URL is fetched. The parser is pure (no DB, no
 * network); confirm goes through the shared persistence helper.
 */
import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { httpError } from '../../lib/errors.js';
import { boardDetailView } from '../../lib/serialize.js';
import { CAPS } from '../boards.js';
import { defaultTagColor } from '../tags.js';
import {
  asArray,
  asNumber,
  asRecord,
  asString,
  dueMidnight,
  LossLog,
  persistPreparedBoard,
  shortName,
  utcDate,
  type ImportCounts,
  type ImportLoss,
  type PreparedCard,
  type PreparedColumn,
  type PreparedComment,
  type PreparedMember,
} from './shared.js';

const TRELLO_COLORS: Record<string, string> = {
  green: '#27ae60',
  yellow: '#f2c94c',
  orange: '#f2994a',
  red: '#eb5757',
  purple: '#9b51e0',
  blue: '#2f80ed',
  sky: '#56ccf2',
  lime: '#6fcf97',
  pink: '#f78fb3',
  black: '#333333',
};

const TRELLO_ACTION_NOTE =
  'Trello board JSON contains only the last 1,000 actions; older comments may be missing — that is a Trello export limit';
const TRELLO_MALFORMED_HINT =
  'file looks like neither a Trello board export nor a Klui export — export the board from Trello (Menu → Share → Print,Export JSON)';

export interface TrelloReport {
  source: 'trello';
  board_name: string;
  columns: number;
  cards: number;
  labels: number;
  members: number;
  comments: number;
  counts: ImportCounts;
  note: string;
  notes: string[];
  losses: ImportLoss[];
  truncated_actions: boolean;
}

interface TrelloDraft {
  prepared: import('./shared.js').PreparedBoard;
  report: TrelloReport;
}

/** Parse + bound Trello board JSON. Pure: never touches the database or the network. */
export function parseTrelloBoard(data: unknown, boardName?: string): TrelloDraft {
  const board = asRecord(data);
  if (!board || !Array.isArray(board.lists)) {
    throw httpError(400, 'bad_request', TRELLO_MALFORMED_HINT);
  }

  const losses = new LossLog();
  const labels = asArray(board.labels);
  const rawCards = asArray(board.cards);
  const rawLists = asArray(board.lists);
  const rawMembers = asArray(board.members);
  const actions = asArray(board.actions);

  // Labels: FIRST 8 per card become tags; the palette is board-wide.
  const labelsById = new Map<string, string>();
  const tagColors: Record<string, string> = {};
  for (const raw of labels) {
    const label = asRecord(raw);
    if (!label) continue;
    const id = asString(label.id);
    const rawName = (asString(label.name) ?? '').trim();
    const color = (asString(label.color) ?? '').trim().toLowerCase();
    let name = rawName || color || 'label';
    const shortened = shortName(name, 32);
    name = shortened.value;
    if (shortened.truncated) {
      losses.add(`label "${rawName || color}"`, 'tag names are capped at 32 characters — name truncated');
    }
    tagColors[name] = TRELLO_COLORS[color] ?? defaultTagColor(name);
    if (id) labelsById.set(id, name);
  }

  // Members: cap 200; only imported names resolve card assignees.
  const members: PreparedMember[] = [];
  const memberNameById = new Map<string, string>();
  const seenMemberNames = new Set<string>();
  for (const raw of rawMembers) {
    const member = asRecord(raw);
    if (!member) continue;
    const id = asString(member.id);
    const baseName =
      ((asString(member.fullName) ?? '') || (asString(member.username) ?? '') || 'anonymous').trim() ||
      'anonymous';
    const name = shortName(baseName, 64);
    if (name.truncated) {
      losses.add(`member "${baseName}"`, 'member names are capped at 64 characters — name truncated');
    }
    if (members.length >= CAPS.members) {
      losses.add(
        `member "${name.value}"`,
        `a board can hold at most ${CAPS.members} member names — member not imported`,
      );
      continue;
    }
    if (!seenMemberNames.has(name.value)) {
      seenMemberNames.add(name.value);
      members.push({ name: name.value, position: members.length });
    }
    if (id) memberNameById.set(id, name.value);
  }

  // Open lists become columns, in export order, capped at 30.
  const openLists: { id: string; name: string }[] = [];
  const importedListIds = new Set<string>();
  for (let index = 0; index < rawLists.length; index += 1) {
    const list = asRecord(rawLists[index]);
    if (!list) continue;
    const id = asString(list.id) ?? `list-${index}`;
    const rawName = (asString(list.name) ?? '').trim() || 'Untitled list';
    const name = shortName(rawName, 64);
    if (name.truncated) {
      losses.add(`list "${rawName}"`, 'column names are capped at 64 characters — name truncated');
    }
    const listCardCount = rawCards.filter((card) => asString(asRecord(card)?.idList) === id).length;
    if (list.closed === true) {
      losses.add(
        `closed list "${name.value}" (${listCardCount} cards)`,
        'archived lists are not imported — re-open the list in Trello first',
      );
      continue;
    }
    if (openLists.length >= CAPS.columns) {
      losses.add(
        `list "${name.value}" (${listCardCount} cards)`,
        `a board can hold at most ${CAPS.columns} columns — list not imported`,
      );
      continue;
    }
    openLists.push({ id, name: name.value });
    importedListIds.add(id);
  }

  const columns: PreparedColumn[] = [];
  const usedColumnNames = new Set<string>();
  for (let index = 0; index < openLists.length; index += 1) {
    const list = openLists[index]!;
    let name = list.name;
    if (usedColumnNames.has(name)) {
      let suffix = 2;
      let candidate = `${name} (${suffix})`;
      while (usedColumnNames.has(candidate)) {
        suffix += 1;
        candidate = `${shortName(name, 64 - ` (${suffix})`.length).value} (${suffix})`;
      }
      name = candidate;
    }
    usedColumnNames.add(name);
    columns.push({ sourceId: randomUUID(), name, position: (index + 1) * 1024 });
  }
  const columnByListId = new Map<string, PreparedColumn>();
  openLists.forEach((list, index) => columnByListId.set(list.id, columns[index]!));

  // Cards, grouped per column, relative Trello pos preserved via idx*1024.
  interface DraftCard extends PreparedCard {
    trelloPosition: number;
    order: number;
  }
  const drafts = new Map<string, DraftCard[]>();
  const listIds = new Set(rawLists.map((raw, index) => asString(asRecord(raw)?.id) ?? `list-${index}`));
  let extraLabelCards = 0;
  let unknownLabelCards = 0;
  let unresolvedAssigneeCards = 0;
  let multiAssigneeCards = 0;
  let longDescriptionCards = 0;
  let invalidDueCards = 0;
  let droppedCards = 0;

  for (let order = 0; order < rawCards.length; order += 1) {
    const card = asRecord(rawCards[order]);
    if (!card) continue;
    const title = (asString(card.name) ?? '').trim();
    const listId = asString(card.idList) ?? '';
    if (!listId) {
      losses.add(
        `card "${title || '(untitled)'}"`,
        'its list id is missing from the export — card not imported',
      );
      continue;
    }
    if (!listIds.has(listId)) {
      losses.add(
        `card "${title || '(untitled)'}"`,
        'its list id is not present in the export — card not imported',
      );
      continue;
    }
    if (!importedListIds.has(listId)) continue; // closed or over-cap list loss already covers it
    const column = columnByListId.get(listId);
    if (!column) continue;

    if (card.closed === true) {
      losses.add(
        `closed card "${title || '(untitled)'}"`,
        'archived cards are not imported — re-open the card in Trello first',
      );
      continue;
    }
    if (title.length === 0) {
      losses.add('card without a title', 'Klui cards need a title — card not imported');
      continue;
    }
    if (title.length > 200) {
      losses.add(
        `card "${shortName(title, 60).value}"`,
        'card titles are capped at 200 characters — card not imported',
      );
      continue;
    }

    const rawTagIds = asArray(card.idLabels).filter((value): value is string => typeof value === 'string');
    const cardTags: string[] = [];
    let cardLabelOverflow = false;
    let unknownLabel = false;
    for (const labelId of rawTagIds) {
      const labelName = labelsById.get(labelId);
      if (!labelName) {
        unknownLabel = true;
        continue;
      }
      if (cardTags.includes(labelName)) continue;
      if (cardTags.length >= 8) {
        cardLabelOverflow = true;
        continue;
      }
      cardTags.push(labelName);
    }
    if (cardLabelOverflow) extraLabelCards += 1;
    if (unknownLabel) unknownLabelCards += 1;

    const rawMemberIds = asArray(card.idMembers).filter(
      (value): value is string => typeof value === 'string',
    );
    let assignee: string | null = null;
    let unresolved = false;
    for (const memberId of rawMemberIds) {
      const name = memberNameById.get(memberId);
      if (!name) {
        unresolved = true;
        continue;
      }
      if (assignee === null) assignee = name;
      else multiAssigneeCards += 1;
    }
    if (unresolved) unresolvedAssigneeCards += 1;

    let description = asString(card.desc) ?? null;
    if (description === '') description = null;
    if (description && description.length > 5000) {
      description = description.slice(0, 5000);
      longDescriptionCards += 1;
    }

    const due = dueMidnight(card.due);
    if (card.due && !due) invalidDueCards += 1;

    const sourceId = asString(card.id) ?? randomUUID();
    const draft: DraftCard = {
      sourceId,
      columnSourceId: column.sourceId,
      title,
      description,
      assignee,
      tags: cardTags,
      due_at: due,
      // Trello closures are a different concept from Klui's done flag: a closed
      // Trello card is archived out of its list, so importing it as "done" would
      // invent a state the source never showed on the board.
      done: false,
      position: 0,
      trelloPosition: asNumber(card.pos) ?? order,
      order,
    };
    const bucket = drafts.get(listId) ?? [];
    bucket.push(draft);
    drafts.set(listId, bucket);

    if (card.idChecklists && asArray(card.idChecklists).length > 0) {
      for (const checklistId of asArray(card.idChecklists)) {
        losses.addUnsupported(
          'checklist',
          `checklist ${String(checklistId)} on card "${title}"`,
          'checklists are not supported by Klui v1',
        );
      }
    }
    for (const rawChecklist of asArray(card.checklists)) {
      const checklist = asRecord(rawChecklist);
      const name = (asString(checklist?.name) ?? 'checklist').trim();
      losses.addUnsupported(
        'checklist',
        `checklist "${name}" on card "${title}"`,
        'checklists are not supported by Klui v1',
      );
    }
    for (const rawAttachment of asArray(card.attachments)) {
      const attachment = asRecord(rawAttachment);
      const name = (asString(attachment?.name) ?? 'attachment').trim();
      losses.addUnsupported(
        'attachment',
        `attachment "${name}" on card "${title}"`,
        'attachments are not supported by Klui v1',
      );
    }
    for (let index = 0; index < asArray(card.customFieldItems).length; index += 1) {
      losses.addUnsupported(
        'customField',
        `custom field #${index + 1} on card "${title}"`,
        'custom fields are not supported by Klui v1',
      );
    }
    for (const memberId of asArray(card.idMembersVoted)) {
      losses.addUnsupported(
        'vote',
        `vote by ${String(memberId)} on card "${title}"`,
        'votes are not supported by Klui v1',
      );
    }
    if (card.subscribed === true) {
      losses.addUnsupported(
        'subscribed',
        `subscription on card "${title}"`,
        'subscriptions are not supported by Klui v1',
      );
    }
  }

  if (extraLabelCards > 0) {
    losses.add(
      `${extraLabelCards} cards with more than 8 labels`,
      'a card holds at most 8 tags — extra labels were dropped',
    );
  }
  if (unknownLabelCards > 0) {
    losses.add(
      `${unknownLabelCards} cards referenced a missing label`,
      'the label id was not in the export — those tags were dropped',
    );
  }
  if (unresolvedAssigneeCards > 0) {
    losses.add(
      `${unresolvedAssigneeCards} cards had assignees not on the board`,
      'the Trello member id did not resolve to an imported member name — those assignments were dropped',
    );
  }
  if (multiAssigneeCards > 0) {
    losses.add(
      `${multiAssigneeCards} cards had more than one assignee`,
      'Klui cards hold one assignee — only the first was kept',
    );
  }
  if (longDescriptionCards > 0) {
    losses.add(
      `${longDescriptionCards} card descriptions`,
      'descriptions are capped at 5,000 characters — extra text was truncated',
    );
  }
  if (invalidDueCards > 0) {
    losses.add(
      `${invalidDueCards} cards had an invalid due date`,
      'the due date could not be parsed — it was dropped',
    );
  }

  const cards: PreparedCard[] = [];
  for (const list of openLists) {
    const bucket = (drafts.get(list.id) ?? []).sort(
      (a, b) => a.trelloPosition - b.trelloPosition || a.order - b.order,
    );
    bucket.forEach((draft, index) => {
      cards.push({
        sourceId: draft.sourceId,
        columnSourceId: draft.columnSourceId,
        title: draft.title,
        description: draft.description,
        assignee: draft.assignee,
        tags: draft.tags,
        due_at: draft.due_at,
        done: false,
        position: (index + 1) * 1024,
      });
    });
  }
  if (cards.length > CAPS.cards) {
    droppedCards = cards.length - CAPS.cards;
    cards.length = CAPS.cards;
    losses.add(
      `${droppedCards} cards`,
      `a board can hold at most ${CAPS.cards} cards — extra cards not imported`,
    );
  }
  const importedCards = new Map(cards.map((card) => [card.sourceId, card]));

  // Board-level unsupported data: itemized, capped per kind.
  for (const rawChecklist of asArray(board.checklists)) {
    const checklist = asRecord(rawChecklist);
    const name = (asString(checklist?.name) ?? 'checklist').trim();
    losses.addUnsupported('checklist', `checklist "${name}"`, 'checklists are not supported by Klui v1');
  }
  for (const rawAttachment of asArray(board.attachments)) {
    const attachment = asRecord(rawAttachment);
    const name = (asString(attachment?.name) ?? 'attachment').trim();
    losses.addUnsupported('attachment', `attachment "${name}"`, 'attachments are not supported by Klui v1');
  }
  for (let index = 0; index < asArray(board.customFields).length; index += 1) {
    const field = asRecord(asArray(board.customFields)[index]);
    const name = (asString(field?.name) ?? `custom field #${index + 1}`).trim();
    losses.addUnsupported(
      'customField',
      `custom field "${name}"`,
      'custom fields are not supported by Klui v1',
    );
  }
  for (const rawPlugin of asArray(board.plugins)) {
    const plugin = asRecord(rawPlugin);
    const name = (asString(plugin?.name) ?? asString(plugin?.id) ?? 'plugin').trim();
    losses.addUnsupported('plugin', `plugin "${name}"`, 'plugins are not supported by Klui v1');
  }
  if (board.pluginData !== undefined) {
    losses.addUnsupported('plugin', 'board plugin data', 'plugins are not supported by Klui v1');
  }
  if (board.subscribed === true) {
    losses.addUnsupported('subscribed', 'board subscription', 'subscriptions are not supported by Klui v1');
  }
  const boardDescription = (asString(board.desc) ?? '').trim();
  if (boardDescription.length > 0) {
    losses.add('board description', 'board descriptions are not supported by Klui v1');
  }

  // commentCard actions → comments; max 100 per card.
  const comments: PreparedComment[] = [];
  const commentCounts = new Map<string, number>();
  let droppedComments = 0;
  let commentsOnMissingCards = 0;
  let longComments = 0;
  for (const rawAction of actions) {
    const action = asRecord(rawAction);
    if (!action || action.type !== 'commentCard') continue;
    const actionData = asRecord(action.data);
    const cardId = asString(asRecord(actionData?.card)?.id);
    if (!cardId || !importedCards.has(cardId)) {
      commentsOnMissingCards += 1;
      continue;
    }
    const text = asString(actionData?.text) ?? '';
    if (text.length === 0) {
      losses.add(
        `comment on card "${importedCards.get(cardId)!.title}"`,
        'the comment body is empty — comment not imported',
      );
      continue;
    }
    const count = commentCounts.get(cardId) ?? 0;
    if (count >= 100) {
      droppedComments += 1;
      continue;
    }
    const createdAt = utcDate(action.date);
    if (!createdAt) {
      losses.add(
        `comment on card "${importedCards.get(cardId)!.title}"`,
        'the comment date could not be parsed — comment not imported',
      );
      continue;
    }
    if (text.length > 2000) longComments += 1;
    const creator = asRecord(action.memberCreator);
    const rawAuthor =
      ((asString(creator?.fullName) ?? '') || (asString(creator?.username) ?? '') || 'anonymous').trim() ||
      'anonymous';
    const author = shortName(rawAuthor, 64).value;
    commentCounts.set(cardId, count + 1);
    comments.push({
      cardSourceId: cardId,
      body: text.slice(0, 2000),
      author_type: 'human',
      author_label: author,
      created_at: createdAt,
    });
  }
  if (droppedComments > 0) {
    losses.add(
      `${droppedComments} comments`,
      'a card holds at most 100 comments — extra comments not imported',
    );
  }
  if (commentsOnMissingCards > 0) {
    losses.add(
      `${commentsOnMissingCards} comments on cards that were not imported`,
      'their card was closed, missing, or beyond a board cap — comments not imported',
    );
  }
  if (longComments > 0) {
    losses.add(
      `${longComments} comments`,
      'comments are capped at 2,000 characters — extra text was truncated',
    );
  }

  const counts: ImportCounts = {
    columns: columns.length,
    cards: cards.length,
    members: members.length,
    comments: comments.length,
  };
  const truncatedActions = actions.length === 1000;
  const notes = [
    TRELLO_ACTION_NOTE,
    'Trello card shortLinks and URLs are not carried over.',
    ...(truncatedActions
      ? [
          'The export contains exactly 1,000 actions — Trello truncates board JSON at 1,000, so older actions may be missing.',
        ]
      : []),
  ];

  const boardNameValue = boardName ?? ((asString(board.name) ?? '').trim() || 'Trello board');
  return {
    prepared: {
      name: boardNameValue,
      columns,
      members,
      cards,
      comments,
      tagColors,
    },
    report: {
      source: 'trello',
      board_name: boardNameValue,
      columns: counts.columns,
      cards: counts.cards,
      labels: Object.keys(tagColors).length,
      members: counts.members,
      comments: counts.comments,
      counts,
      note: TRELLO_ACTION_NOTE,
      notes,
      losses: losses.finish(),
      truncated_actions: truncatedActions,
    },
  };
}

export function previewTrelloBoard(data: unknown, boardName?: string): TrelloDraft['report'] {
  return parseTrelloBoard(data, boardName).report;
}

/** Confirm: parse once, then create; archive is always Never (Trello has no preset). */
export async function importTrelloBoard(
  prisma: PrismaClient,
  ownerId: string,
  data: unknown,
  boardName: string | undefined,
  base: string,
): Promise<{
  board: ReturnType<typeof boardDetailView>;
  imported: ImportCounts;
  losses: ImportLoss[];
  report: TrelloDraft['report'];
}> {
  const draft = parseTrelloBoard(data, boardName);
  const result = await persistPreparedBoard(prisma, ownerId, draft.prepared, null, base);
  return { ...result, losses: draft.report.losses, report: draft.report };
}
