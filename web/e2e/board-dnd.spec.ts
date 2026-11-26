import { expect, test } from '@playwright/test';
import { BASE_URL, createAccount, createBoard, createCard, sharePath } from './helpers';

test('dragging a card to another column persists after reload', async ({ browser }) => {
  const context = await browser.newContext({ baseURL: BASE_URL });
  const page = await context.newPage();
  await createAccount(context.request, 'dnd');
  const board = await createBoard(context.request);
  const boardPath = sharePath(board.share_url);
  const card = await createCard(context.request, board.id, board.columns[0].id, 'Move me');

  await page.goto(boardPath);
  await expect(page.getByRole('heading', { name: board.name })).toBeVisible();

  const target = page.getByTestId(`column-${board.columns[1].id}`);
  await expect(page.getByTestId(`card-${card.id}`)).toBeVisible();

  // The whole card is the keyboard drag handle (round-3): li with role=button,
  // name "Drag card: <title>".
  const handle = page.getByRole('button', { name: /^Drag card/ });
  await handle.focus();
  // dnd-kit attaches its keyboard listeners inside a setTimeout — rapid-fire
  // presses land before that; real keyboard use has natural delays (round-4).
  await page.keyboard.press('Space');
  await page.waitForTimeout(350);
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(350);
  await page.keyboard.press('Space');

  await expect(target.getByTestId(`card-${card.id}`)).toBeVisible();

  await page.reload();
  await expect(
    page.getByTestId(`column-${board.columns[1].id}`).getByTestId(`card-${card.id}`),
  ).toBeVisible();
});
