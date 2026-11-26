/**
 * UX rework verification walkthrough (Phase 3): the brief's journey —
 * sign-in → boards → create board → add card → drag across columns → open
 * card read view → edit → filter → settings → sign out — plus geometry,
 * 390px and keyboard assertions. Runs against the same stack as the other
 * e2e specs (KLUI_E2E_BASE_URL, default the built server on :8080).
 */
import { expect, test } from '@playwright/test';
import { createAccount, uniqueName } from './helpers';

test('owner journey: sign-in → boards → create → card → drag → read → edit → filter → settings → out', async ({
  browser,
}) => {
  // Signup via API in a throwaway context; the page's own context stays
  // cookie-less so the form login is exercised for real.
  const seed = await browser.newContext();
  const creds = await createAccount(seed.request, 'walker');
  await seed.close();
  const page = await (await browser.newContext()).newPage();

  // ---- sign in through the form (the account exists: login tab) ----
  await page.goto('/auth?mode=login', { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Username').fill(creds.username);
  await page.getByLabel('Password').fill(creds.password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForURL('**/boards');

  // ---- boards → create board ----
  const boardName = uniqueName('walk-board');
  await page.getByRole('button', { name: 'New board' }).click();
  await page.getByLabel('Project name').fill(boardName);
  await page.getByLabel('Group members').fill('alice walker, bob walker');
  await page.getByRole('button', { name: 'Create board', exact: true }).click();
  const row = page.getByRole('listitem').filter({ hasText: boardName });
  await expect(row).toBeVisible();
  await row.getByRole('link', { name: 'Open board' }).click();
  await expect(page.getByRole('heading', { name: boardName })).toBeVisible();

  // ---- add card via the modal composer ----
  await page
    .getByRole('button', { name: /add card/i })
    .first()
    .click();
  const composer = page.getByRole('dialog');
  await composer.getByLabel('Title').fill('Walkthrough card');
  await composer.getByRole('button', { name: 'Add card', exact: true }).click();
  // Cards render as buttons (whole-card drag handle), not bare listitems.
  const todoCol = page.locator('[data-testid^="column-"]').filter({ hasText: 'To Do' }).first();
  const card = todoCol.getByRole('button', { name: /^Drag card: Walkthrough card/ });
  await expect(card).toBeVisible();

  // ---- drag across columns (pointer path; geometry asserted after) ----
  const from = await card.boundingBox();
  const toCol = page.locator('[data-testid^="column-"]').filter({ hasText: 'In Progress' }).first();
  const to = await toCol.boundingBox();
  expect(from && to).toBeTruthy();
  if (from && to) {
    await page.mouse.move(from.x + from.width / 2, from.y + 16);
    await page.mouse.down();
    await page.mouse.move(from.x + 24, from.y + 16, { steps: 4 });
    await page.mouse.move(to.x + to.width / 2, to.y + 80, { steps: 10 });
    await page.waitForTimeout(250);
    await page.mouse.up();
  }
  await expect(toCol.getByText('Walkthrough card')).toBeVisible();

  // No dialog may linger after the drop (dnd-kit can end a drag with a click
  // on whatever sits under the pointer).
  await closeDialogs();

  // ---- read view → Escape → edit → save lands back on read view ----
  // closeDialogs is declared below (hoisted function).
  await toCol.getByText('Walkthrough card').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  await toCol.getByText('Walkthrough card').click();
  await dialog.getByRole('button', { name: 'Edit card' }).click();
  await page.getByLabel('Description').fill('Edited during the walkthrough.');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Edited during the walkthrough.')).toBeVisible();
  await closeDialogs();

  // The display modal REMOUNTS with fresh card data after save — Escape must
  // land on the remounted instance, not the one that is closing.
  async function closeDialogs() {
    while (
      await page
        .getByRole('dialog')
        .isVisible()
        .catch(() => false)
    ) {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(200);
    }
  }

  // ---- filter narrows, clear restores ----
  await page.getByTestId('board-filter-trigger').click();
  await page.getByLabel('Text').fill('no-such-card');
  await expect(page.getByTestId('filter-count')).toHaveText(/0 of \d+ cards/);
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByText('Walkthrough card')).toBeVisible();

  // ---- settings round trip via the back link ----
  await page.getByRole('button', { name: 'Board settings' }).click();
  await expect(page.getByRole('heading', { name: 'Board settings' })).toBeVisible();
  await expect(page.locator('#settings-group-access')).toBeVisible();
  await expect(page.locator('#settings-group-lifecycle')).toBeVisible();
  await page.getByRole('link', { name: boardName }).click();
  await expect(page.getByRole('heading', { name: boardName })).toBeVisible();

  // ---- geometry: wrapped column names never clip; no page-level horizontal scroll ----
  for (const heading of await page.locator('[data-testid^="column-"] h2').all()) {
    const box = await heading.evaluate((el) => ({
      sw: el.scrollWidth,
      cw: (el as HTMLElement).clientWidth,
    }));
    expect(box.sw, 'column name must wrap, never clip').toBeLessThanOrEqual(box.cw + 1);
  }
  const scroll = await page.evaluate(() => ({
    document: document.documentElement.scrollWidth,
    viewport: window.innerWidth,
  }));
  expect(scroll.document).toBeLessThanOrEqual(scroll.viewport);

  // ---- keyboard: Tab reaches visible controls with a non-zero focus ring ----
  await page.keyboard.press('Tab');
  const focus = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el) return { ok: false };
    const style = getComputedStyle(el);
    return {
      ok:
        el.offsetWidth > 0 &&
        el.offsetHeight > 0 &&
        style.outlineStyle !== 'none' &&
        parseFloat(style.outlineWidth) > 0,
    };
  });
  expect(focus.ok, 'Tab must land on a visible control with a visible focus ring').toBe(true);

  // ---- sign out ----
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/$/);
});

test('390px: no horizontal scroll on the entry screens; board chrome meets 40px touch targets', async ({
  browser,
}) => {
  const seed = await browser.newContext();
  const creds = await createAccount(seed.request, 'mob');
  await seed.close();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const noXScroll = async () => {
    const { docX, viewX } = await page.evaluate(() => ({
      docX: document.documentElement.scrollWidth,
      viewX: window.innerWidth,
    }));
    expect(docX, 'no page-level horizontal scroll at 390px').toBeLessThanOrEqual(viewX);
  };

  await page.goto('/auth?mode=login', { waitUntil: 'domcontentloaded' });
  await noXScroll();
  await page.getByLabel('Username').fill(creds.username);
  await page.getByLabel('Password').fill(creds.password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForURL('**/boards');
  await noXScroll();

  const boardName = uniqueName('mobile-board');
  await page.getByRole('button', { name: 'New board' }).click();
  await page.getByLabel('Project name').fill(boardName);
  await page.getByLabel('Group members').fill('a, b');
  await page.getByRole('button', { name: 'Create board', exact: true }).click();
  await page
    .getByRole('listitem')
    .filter({ hasText: boardName })
    .getByRole('link', { name: 'Open board' })
    .click();
  await expect(page.getByRole('heading', { name: boardName })).toBeVisible();
  await noXScroll();

  // 40px touch targets on the actionable board chrome (ux rework rule).
  await page
    .getByRole('button', { name: /add card/i })
    .first()
    .click();
  await page.getByRole('dialog').getByLabel('Title').fill('Mobile card');
  await page.getByRole('dialog').getByRole('button', { name: 'Add card', exact: true }).click();

  for (const probe of [
    page.getByTestId('board-filter-trigger'),
    page.getByRole('button', { name: 'Quick fill' }),
    page.getByRole('button', { name: 'More' }).first(),
    page.getByRole('button', { name: /add card/i }).first(),
    page.getByTestId('card-done-checkbox').first(),
  ]) {
    const box = await probe.boundingBox();
    expect(box, 'touch target exists').toBeTruthy();
    if (box) {
      expect(box.height, 'touch target height ≥ 40px').toBeGreaterThanOrEqual(40);
    }
  }
});
