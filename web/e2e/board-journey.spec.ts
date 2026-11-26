import { expect, test } from '@playwright/test';
import { BASE_URL, apiUrl, createAccount, uniqueName } from './helpers';

test('owner shares a link, a participant edits a card, then the account key reaches the board', async ({
  browser,
}) => {
  const boardName = uniqueName('journey');

  const ownerContext = await browser.newContext({ baseURL: BASE_URL });
  const owner = await ownerContext.newPage();
  await createAccount(ownerContext.request, 'owner');
  await owner.goto('/boards');
  await owner.getByRole('button', { name: 'New board' }).click();
  await owner.getByLabel('Project name').fill(boardName);
  await owner.getByLabel('Group members').fill('alice, bob');
  await owner.getByRole('button', { name: 'Create board' }).click();

  const boardRow = owner.getByRole('listitem').filter({ hasText: boardName });
  await expect(boardRow).toBeVisible();
  await boardRow.getByRole('link', { name: 'Open board' }).click();
  await expect(owner.getByRole('heading', { name: boardName })).toBeVisible();
  const path = new URL(owner.url()).pathname;
  const ownerBoardsResponse = await ownerContext.request.get(apiUrl('/api/v1/boards'));
  const ownerBoards = (await ownerBoardsResponse.json()) as Array<{ id: string; name: string }>;
  const boardId = ownerBoards.find((board) => board.name === boardName)?.id;
  expect(boardId, 'owner board id').toBeTruthy();

  const participantContext = await browser.newContext({ baseURL: BASE_URL });
  const participant = await participantContext.newPage();
  await createAccount(participantContext.request, 'participant');
  await participant.goto(path);
  await expect(participant.getByRole('heading', { name: boardName })).toBeVisible();

  const todo = participant.locator('section[aria-label="To Do"]');
  // Cards are composed in a modal since round-3: open the column's composer,
  // type the title, submit. The column is preselected by the composer origin.
  await todo.getByRole('button', { name: '+ Add card' }).click();
  const composer = participant.getByRole('dialog');
  await composer.getByLabel('Title').fill('Participant card');
  await composer.getByRole('button', { name: 'Add card', exact: true }).click();
  await expect(todo.getByText('Participant card')).toBeVisible();

  // Click opens the READ view first; editing is one step further in.
  await todo.getByText('Participant card').click();
  const display = participant.getByRole('dialog');
  await display.getByRole('button', { name: 'Edit card' }).click();
  const editor = participant.getByRole('dialog');
  await editor.getByLabel('Title').fill('Participant edited');
  await editor.getByRole('button', { name: 'Save' }).click();
  await expect(todo.getByText('Participant edited')).toBeVisible();

  const keyResponse = await participantContext.request.post(apiUrl('/api/v1/me/key/regenerate'));
  expect(keyResponse.ok()).toBeTruthy();
  const { key } = (await keyResponse.json()) as { key: string };
  const auth = { Authorization: `Bearer ${key}` };
  await expect
    .poll(async () => {
      const response = await participantContext.request.get(apiUrl('/api/v1/boards'), {
        headers: auth,
      });
      if (!response.ok()) return [];
      const list = (await response.json()) as Array<{ id: string }>;
      return list.map((board) => board.id);
    })
    .toContain(boardId);

  const stateResponse = await ownerContext.request.get(apiUrl(`/api/v1/boards/${boardId}/state`));
  expect(stateResponse.ok()).toBeTruthy();
  const state = (await stateResponse.json()) as { columns: Array<{ id: string }> };
  const cardResponse = await participantContext.request.post(apiUrl(`/api/v1/boards/${boardId}/cards`), {
    headers: auth,
    data: { title: 'Agent card', column: state.columns[0]!.id },
  });
  expect(cardResponse.status()).toBe(201);

  await participant.reload();
  await expect(participant.getByText('Agent card')).toBeVisible();
});
