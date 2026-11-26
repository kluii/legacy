import { expect, test } from '@playwright/test';
import { E2E_PASSWORD, ensureAdminAccount, uniqueName } from './helpers';

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ request }) => {
  await ensureAdminAccount(request);
});

test('signup, logout and login through the real pages', async ({ page }) => {
  const username = uniqueName('auth');

  await page.goto('/auth');
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Email').fill(`${username}@example.test`);
  await page.getByLabel('Password').fill(E2E_PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();

  // round-4 fix: exact heading — 'Boards' also matches the two section h2s.
  await expect(page).toHaveURL(/\/boards$/);
  await expect(page.getByRole('heading', { name: 'Boards', exact: true })).toBeVisible();

  const logout = await page.request.post('/api/v1/auth/logout');
  expect(logout.ok()).toBeTruthy();

  await page.goto('/boards');
  await expect(page).toHaveURL(/\/auth/);

  await page.getByRole('tab', { name: 'Sign in' }).click();
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password').fill(E2E_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();

  await expect(page).toHaveURL(/\/boards$/);
  await expect(page.getByRole('heading', { name: 'Boards', exact: true })).toBeVisible();
});
