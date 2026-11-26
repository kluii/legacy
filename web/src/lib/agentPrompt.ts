/** Verbatim copy-paste agent prompt — docs/01 §6 (do not reword). */
export function agentPrompt(baseUrl: string, key: string): string {
  return `You are connected to my Klui instance at ${baseUrl}.
Use the Klui MCP server (HTTP streamable, URL: ${baseUrl}/mcp, header
"Authorization: Bearer ${key}") for all board operations.

Call list_boards first; every tool takes the target board as its first
argument.

Rules:
- Read a board (get_board) before acting on it.
- Cards have: short self-explanatory title, optional description,
  optional assignee (strictly one of that board's member names),
  up to 8 board-scoped tags, optional due date (YYYY-MM-DD).
- Keep columns meaningful (To Do / In Progress / Done) unless told otherwise.
- Confirm every change with one short line.`;
}

/** MCP client config — docs/04 §2. */
export function mcpConfig(baseUrl: string, key: string): string {
  return JSON.stringify(
    {
      mcpServers: {
        klui: {
          url: `${baseUrl}/mcp`,
          headers: { Authorization: `Bearer ${key}` },
        },
      },
    },
    null,
    2,
  );
}

/** Three-line agent quickstart — docs/03. */
export function agentQuickstart(baseUrl: string, key: string): string {
  return `curl -s ${baseUrl}/api/v1/me -H "Authorization: Bearer ${key}"
curl -s ${baseUrl}/api/v1/boards -H "Authorization: Bearer ${key}"
curl -s -X POST ${baseUrl}/api/v1/boards/$ID/cards \\
  -H "Authorization: Bearer ${key}" -H "Content-Type: application/json" \\
  -d '{"title":"Set up repo","column":"To Do"}'`;
}
