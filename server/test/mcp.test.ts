import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createBoard, makeApp, signup } from './helpers.js';
import { issueAccountKey } from '../src/services/keys.js';

let app: FastifyInstance;
let base: string;
const clients: Client[] = [];

beforeAll(async () => {
  app = await makeApp();
  await app.listen({ port: 0, host: '127.0.0.1' });
  const address = app.server.address();
  if (!address || typeof address === 'string') throw new Error('no listen address');
  base = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  for (const client of clients) await client.close().catch(() => undefined);
  await app.close();
});

async function mcpClient(key: string): Promise<Client> {
  const client = new Client({ name: 'klui-test', version: '1.0.0' });
  const transport = new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
    requestInit: { headers: { authorization: `Bearer ${key}` } },
  });
  await client.connect(transport);
  clients.push(client);
  return client;
}

type ToolResult = { content: { type: string; text?: string }[]; isError?: boolean };

function payload(result: unknown): unknown {
  const text = (result as ToolResult).content.find((c) => c.type === 'text')?.text;
  return text ? JSON.parse(text) : null;
}

describe('MCP server', () => {
  it('initializes and exposes the 18 documented tools (delete_board deliberately absent — round-3 safety boundary)', async () => {
    const account = await signup(app);
    const { plaintext } = await issueAccountKey(app.prisma, account.id);
    const client = await mcpClient(plaintext);
    const tools = await client.listTools();
    expect(tools.tools.map((t) => t.name).sort()).toEqual(
      [
        'add_column',
        'add_comment',
        'archive_board',
        'bulk_create_cards',
        'create_board',
        'create_card',
        'delete_card',
        'delete_column',
        'get_board',
        'list_boards',
        'list_cards',
        'list_comments',
        'list_members',
        'move_card',
        'rename_column',
        'restore_board',
        'set_share_mode',
        'update_card',
      ].sort(),
    );
  });

  it('lists only reachable boards (owned + connected)', async () => {
    const owner = await signup(app);
    const member = await signup(app);
    const connected = await createBoard(app, owner, { name: 'Connected' });
    const foreign = await createBoard(app, owner, { name: 'Foreign' });
    await app.prisma.connection.create({ data: { user_id: member.id, board_id: connected.id, level: 'rw' } });
    const { plaintext } = await issueAccountKey(app.prisma, member.id);
    const client = await mcpClient(plaintext);

    const result = (await client.callTool({ name: 'list_boards', arguments: {} })) as ToolResult;
    const boards = payload(result) as { id: string; name: string }[];
    expect(boards.map((b) => b.id)).toContain(connected.id);
    expect(boards.map((b) => b.id)).not.toContain(foreign.id);
  });

  it('creates a card through a tool and persists it', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    const { plaintext } = await issueAccountKey(app.prisma, account.id);
    const client = await mcpClient(plaintext);

    const result = (await client.callTool({
      name: 'create_card',
      arguments: {
        board: board.id,
        title: 'From MCP',
        column: 'To Do',
        assignee: 'alice',
        tags: ['agent'],
        due_at: '2026-11-02',
      },
    })) as ToolResult;
    expect(result.isError).toBeFalsy();
    const card = payload(result) as { id: string; title: string };
    expect(card.title).toBe('From MCP');
    const stored = await app.prisma.card.findUnique({ where: { id: card.id } });
    expect(stored?.title).toBe('From MCP');
    expect(stored?.tags).toEqual(['agent']);
    expect(stored?.due_at?.toISOString()).toBe('2026-11-02T00:00:00.000Z');
  });

  it('adds and lists comments through the SDK client (agent authorship)', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    const { plaintext } = await issueAccountKey(app.prisma, account.id);
    const client = await mcpClient(plaintext);

    const createdCard = (await client.callTool({
      name: 'create_card',
      arguments: { board: board.id, title: 'Comment target', column: 'To Do' },
    })) as ToolResult;
    const cardId = (payload(createdCard) as { id: string }).id;

    const added = (await client.callTool({
      name: 'add_comment',
      arguments: { board: board.id, card_id: cardId, body: 'from the agent' },
    })) as ToolResult;
    expect(added.isError).toBeFalsy();
    expect(payload(added)).toMatchObject({
      body: 'from the agent',
      author_type: 'agent',
      author_label: account.username,
    });

    await client.callTool({
      name: 'add_comment',
      arguments: { board: board.id, card_id: cardId, body: 'labelled', author_label: 'reviewer' },
    });
    const list = (await client.callTool({
      name: 'list_comments',
      arguments: { board: board.id, card_id: cardId },
    })) as ToolResult;
    expect(list.isError).toBeFalsy();
    const comments = payload(list) as { body: string; author_label: string }[];
    expect(comments.map((comment) => comment.body)).toEqual(['from the agent', 'labelled']);
    expect(comments[1].author_label).toBe('reviewer');
  });

  it('Review Focus #5: a foreign board is not_found with a list_boards hint', async () => {
    const owner = await signup(app);
    const member = await signup(app);
    const foreign = await createBoard(app, owner, { name: 'Not mine' });
    const { plaintext } = await issueAccountKey(app.prisma, member.id);
    const client = await mcpClient(plaintext);

    const result = (await client.callTool({
      name: 'get_board',
      arguments: { board: foreign.id },
    })) as ToolResult;
    expect(result.isError).toBe(true);
    const error = payload(result) as { error: string; hint: string };
    expect(error.error).toBe('not_found');
    expect(error.hint).toContain('list_boards');
  });

  it('owner-gated tools return forbidden for a connected non-owner', async () => {
    const owner = await signup(app);
    const member = await signup(app);
    const board = await createBoard(app, owner);
    await app.prisma.connection.create({ data: { user_id: member.id, board_id: board.id, level: 'rw' } });
    const { plaintext } = await issueAccountKey(app.prisma, member.id);
    const client = await mcpClient(plaintext);

    const result = (await client.callTool({
      name: 'archive_board',
      arguments: { board: board.id },
    })) as ToolResult;
    expect(result.isError).toBe(true);
    const error = payload(result) as { error: string; hint: string };
    expect(error.error).toBe('forbidden');
    expect(error.hint.toLowerCase()).toContain('creator');
  });

  it('exposes the boards resource and both prompts', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    const { plaintext } = await issueAccountKey(app.prisma, account.id);
    const client = await mcpClient(plaintext);

    const resources = await client.listResources();
    expect(resources.resources.some((r) => r.uri === 'klui://boards')).toBe(true);
    const read = await client.readResource({ uri: 'klui://boards' });
    expect(read.contents[0].mimeType).toBe('application/json');

    const prompts = await client.listPrompts();
    expect(prompts.prompts.map((p) => p.name).sort()).toEqual(['seed_from_plan', 'summarize_board']);
    const prompt = await client.getPrompt({ name: 'seed_from_plan', arguments: { board: board.id } });
    expect(prompt.messages[0].content.type).toBe('text');
  });
});
