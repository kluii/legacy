import { expect, test } from '@playwright/test';
import { BASE_URL, createAccount, createBoard, sharePath } from './helpers';

test('mobile board renders without horizontal page overflow', async ({ browser }) => {
  const context = await browser.newContext({ baseURL: BASE_URL });
  const page = await context.newPage();
  await page.setViewportSize({ width: 390, height: 844 });
  await createAccount(context.request, 'mobile');
  const board = await createBoard(context.request);

  await page.goto(sharePath(board.share_url));
  await expect(page.getByRole('heading', { name: board.name })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'To Do' })).toBeInViewport();

  const overflow = await page.evaluate(() => {
    const root = document.documentElement;
    return root.scrollWidth - root.clientWidth;
  });
  expect(overflow).toBeLessThanOrEqual(1);

  const columns = page.getByTestId('board-columns');
  expect(await columns.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
});
