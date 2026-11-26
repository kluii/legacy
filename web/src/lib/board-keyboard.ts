import { defaultKeyboardCoordinateGetter, KeyboardCode } from '@dnd-kit/core';
import type { KeyboardCoordinateGetter, SensorContext, UniqueIdentifier } from '@dnd-kit/core';

interface XY {
  x: number;
  y: number;
}

/**
 * Keyboard DnD for the Klui board (round-4 fix).
 *
 * Cards are plain `useDraggable` items (append-only semantics — NOT sortables),
 * so dnd-kit's `sortableKeyboardCoordinates` never finds a next target and the
 * keyboard cannot move a card across columns. This getter moves a dragged CARD
 * horizontally to the CENTER of the previous/next COLUMN droppable; the drop
 * then flows through the existing append-only `planCardMove` logic. Everything
 * else (column reordering, non-arrow keys) falls back to the dnd-kit defaults.
 *
 * `event` is consumed by the default getter for non-card drags; here it only
 * identifies the key that was pressed.
 */
export const boardKeyboardCoordinates: KeyboardCoordinateGetter = (
  event,
  { active, context, currentCoordinates },
): XY | void => {
  const code = event.code;
  const cardDrag = draggedKind(context, active) === 'card';

  if (code !== KeyboardCode.Right && code !== KeyboardCode.Left) {
    // Up/Down have no meaning for cards (columns sit horizontally): keep the
    // card in place rather than drifting it inside its own column.
    return cardDrag
      ? currentCoordinates
      : defaultKeyboardCoordinateGetter(event, { active, currentCoordinates, context });
  }
  if (!cardDrag) return undefined;

  const collision = context.collisionRect;
  const originX = collision ? collision.left + collision.width / 2 : currentCoordinates.x;

  const columns: Array<{ id: UniqueIdentifier; centerX: number }> = [];
  for (const [id, rect] of context.droppableRects) {
    if (droppedKind(context, id) !== 'column') continue;
    columns.push({ id, centerX: rect.left + rect.width / 2 });
  }
  if (columns.length === 0) return undefined;

  const candidates = columns
    .filter((column) =>
      code === KeyboardCode.Right ? column.centerX > originX + 8 : column.centerX < originX - 8,
    )
    .sort((a, b) => (code === KeyboardCode.Right ? a.centerX - b.centerX : b.centerX - a.centerX));

  const target = candidates[0];
  if (!target) return undefined; // edge column: no change (ArrowUp/Down are no-ops for cards)
  return { x: target.centerX, y: currentCoordinates.y };
};

function draggedKind(context: SensorContext, activeId: UniqueIdentifier): string | undefined {
  if (context.active?.data?.current?.type) return context.active.data.current.type;
  const node = context.draggableNodes.get(activeId);
  return node?.data?.current?.type;
}

function droppedKind(context: SensorContext, id: UniqueIdentifier): string | undefined {
  return context.droppableContainers.get(id)?.data?.current?.type;
}
