import { closestCorners, pointerWithin, type CollisionDetection } from '@dnd-kit/core';

/**
 * Board collision detection (round-3, final engine).
 *
 * Two approaches were tried before this one, and both failed for the same
 * reason: they asked a thin element to win a hit test.
 *
 *  1. `closestCorners` compared the corners of the DRAGGED CARD (a few hundred
 *     pixels tall) against every droppable. The 8px insertion gaps never won, so
 *     every drop resolved to the column and the card landed at the END.
 *  2. Separate 8px droppable gaps fixed the corner problem but made the drop
 *     depend on hitting a band the height of a hair: measured with real pointer
 *     events, a drop aimed at "between #2 and #3" landed one slot early whenever
 *     the pointer finished a few pixels off the band.
 *
 * So: the CARDS are the targets, and the pointer's position inside the card
 * decides the insertion point. Every card is a generous target (its full body),
 * the mapping is total (upper half = above this card, lower half = below it), and
 * the only other case is the column itself, which means "at the end".
 *
 * The resolver reduces everything to one normalised id the drop plan already
 * understands. Slots name their NEIGHBOURS, never an index (indexes counted
 * the filtered list and pointed wrong under an active filter):
 *   slot:<columnId>:gap:<beforeId|_>:<afterId|_>  — a real insertion gap
 *   slot:<columnId>:above:<cardId>                 — upper half of a card
 *   slot:<columnId>:below:<cardId>                 — lower half of a card
 */
export const boardCollisionDetection: CollisionDetection = (args) => {
  const activeType = args.active.data.current?.type;

  // Rearranging columns is about which column wins, not which card is under the
  // pointer, so it keeps the plain geometric resolver.
  if (activeType === 'column') {
    return closestCorners({
      ...args,
      droppableContainers: args.droppableContainers.filter(
        (container) => container.data.current?.type === 'column',
      ),
    });
  }

  // The card being dragged is itself a droppable and it travels WITH the
  // pointer, so it is always the first hit. Left in, it mapped to its own gap
  // and every drop was a no-op.
  const hits = pointerWithin(args).filter(
    (hit) => String(hit.id) !== String(args.active.id) && String(hit.id) !== `card:${args.active.id}`,
  );

  const containerFor = (id: string) =>
    args.droppableContainers.find((candidate) => String(candidate.id) === id);

  if (hits.length > 0) {
    // A card under the pointer: its half decides above/below. The slot id names
    // the hovered card; the drop plan resolves the missing neighbour against
    // the stored column, so a filter in between cannot shift the answer.
    const cardHit = hits.find((hit) => containerFor(String(hit.id))?.data.current?.type === 'card');
    if (cardHit) {
      const data = containerFor(String(cardHit.id))?.data.current as { columnId?: string } | undefined;
      const rect = args.droppableRects.get(String(cardHit.id));
      const pointerY = args.pointerCoordinates?.y;
      const hitCardId = String(cardHit.id).replace(/^card:/, '');
      if (data?.columnId && rect && typeof pointerY === 'number') {
        const half = pointerY > rect.top + rect.height / 2 ? 'below' : 'above';
        const container = containerFor(String(cardHit.id));
        return [
          {
            id: `slot:${data.columnId}:${half}:${hitCardId}`,
            data: { droppableContainer: container, value: 0 },
          } as unknown as ReturnType<CollisionDetection>[number],
        ];
      }
    }

    // An insertion gap hit dead-on (the gaps are 8px and overlap their
    // neighbours by 4px). Cards are checked first, so this only fires when the
    // pointer is unambiguously inside the band, and it is then exact.
    const slotHit = hits.find((hit) => String(hit.id).startsWith('slot:'));
    if (slotHit) return [slotHit];

    // Empty space under the last card, or an empty column: append.
    const columnHit = hits.find((hit) => containerFor(String(hit.id))?.data.current?.type === 'column');
    if (columnHit) return [columnHit];
  }

  // Keyboard drags carry no pointer coordinates; the gap ids they target are not
  // droppables any more, so fall back to the column and let the plan append.
  return closestCorners(args);
};
