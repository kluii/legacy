import type { FastifyInstance } from 'fastify';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { buildMcpServer } from '../mcp/index.js';
import { credentialActor } from '../plugins/auth.js';

const KEY_HINT =
  "the MCP endpoint accepts account keys only: send 'Authorization: Bearer klui_<account key>' (share links and browser sessions are not agents)";

export function registerMcpRoutes(app: FastifyInstance): void {
  app.post('/mcp', { schema: { hide: true } }, async (req, reply) => {
    const credential = req.credential;
    if (credential && credential.kind === 'boardKey') {
      // Round-4: board keys are REST-scoped by design — never an MCP identity.
      return reply.code(403).send({
        error: 'forbidden',
        hint: 'board keys are REST-scoped: drive the REST API with this key, or use the account key for MCP',
      });
    }
    if (!credential || credential.kind !== 'key' || !credential.user?.id) {
      return reply.code(401).send({ error: 'invalid_credential', hint: KEY_HINT });
    }

    const server = buildMcpServer({
      prisma: app.prisma,
      userId: credential.user.id,
      actor: credentialActor(req),
    });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    reply.hijack();
    try {
      await server.connect(transport);
      await transport.handleRequest(req.raw, reply.raw, req.body);
    } catch (err) {
      req.log.error({ err }, 'mcp request failed');
      if (!reply.raw.headersSent) {
        reply.raw.writeHead(500, { 'content-type': 'application/json' });
        reply.raw.end(JSON.stringify({ error: 'internal_error', hint: 'MCP request failed; retry' }));
      } else {
        reply.raw.end();
      }
    } finally {
      await server.close().catch(() => undefined);
    }
  });

  app.get('/mcp', { schema: { hide: true } }, async (_req, reply) =>
    reply
      .code(405)
      .send({ error: 'bad_request', hint: 'Klui MCP is stateless streamable HTTP: POST JSON-RPC to /mcp' }),
  );

  app.delete('/mcp', { schema: { hide: true } }, async (_req, reply) => reply.code(200).send({}));
}
