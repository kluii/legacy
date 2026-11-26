/** Digest rendering: plain-text and HTML bodies. Pure string functions over a Digest. */
import type { Digest } from './types.js';

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const PRIORITY_LABEL = {
  overdue: 'overdue',
  due_today: 'due today',
  tomorrow: 'due tomorrow',
  recent: 'recently assigned',
} as const;

function priorityLine(digest: Digest): string[] {
  return digest.your_priority.map((item) => {
    const due = item.due_at ? ` — due ${item.due_at}` : '';
    const late = item.reason === 'overdue' && item.days_late ? ` (${item.days_late}d late)` : '';
    const where = item.column ? ` · ${item.column}` : '';
    return `- ${item.title} — ${item.board_name}${where} · ${PRIORITY_LABEL[item.reason]}${late}${due}`;
  });
}

export function digestText(digest: Digest): string {
  const lines: string[] = [
    `Klui — daily digest (${digest.boards.length} board${digest.boards.length === 1 ? '' : 's'})`,
    '',
  ];
  for (const [title, groups] of [
    ['Agents did', digest.agents_did],
    ['Humans did', digest.humans_did],
  ] as const) {
    if (groups.length === 0) continue;
    lines.push(title);
    for (const group of groups) {
      lines.push(`${group.actor} (${group.count})`);
      for (const line of group.lines) lines.push(`  ${line}`);
    }
    lines.push('');
  }
  if (digest.your_priority.length > 0) {
    lines.push('Your priority');
    lines.push(...priorityLine(digest));
    lines.push('');
  }
  lines.push('Manage or turn off this digest in Klui settings (Account → Daily digest).');
  return lines.join('\n');
}

export function digestHtml(digest: Digest): string {
  const groups = (title: string, list: Digest['agents_did']) => {
    if (list.length === 0) return '';
    const rows = list
      .map(
        (group) =>
          `<h3 style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:14px;margin:16px 0 4px">${escapeHtml(
            group.actor,
          )} <span style="font-weight:400;color:#555">(${group.count})</span></h3><ul style="margin:0;padding-left:20px">${group.lines
            .map((line) => `<li style="margin:2px 0">${escapeHtml(line)}</li>`)
            .join('')}</ul>`,
      )
      .join('');
    return `<h2 style="font-size:15px;margin:22px 0 0">${title}</h2>${rows}`;
  };
  const priority =
    digest.your_priority.length > 0
      ? `<h2 style="font-size:15px;margin:22px 0 0">Your priority</h2><ul style="margin:6px 0 0;padding-left:20px">${digest.your_priority
          .map((item) => {
            const late = item.reason === 'overdue' && item.days_late ? ` (${item.days_late}d late)` : '';
            const where = item.column ? ` · ${item.column}` : '';
            return `<li style="margin:3px 0"><strong>${escapeHtml(item.title)}</strong> — ${escapeHtml(
              item.board_name,
            )}${escapeHtml(where)} · ${PRIORITY_LABEL[item.reason]}${late}${
              item.due_at ? ` — due ${escapeHtml(item.due_at)}` : ''
            }</li>`;
          })
          .join('')}</ul>`
      : '';

  return `<!doctype html><html><body style="margin:0;background:#f6f6f4;color:#111;font-family:system-ui,-apple-system,Segoe UI,sans-serif">
<div style="max-width:640px;margin:0 auto;padding:24px">
<h1 style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:18px;margin:0 0 4px">Klui — daily digest</h1>
<p style="margin:0;color:#555;font-size:13px">${digest.boards.length} board${digest.boards.length === 1 ? '' : 's'} · ${escapeHtml(
    digest.date,
  )}</p>
${groups('Agents did', digest.agents_did)}${groups('Humans did', digest.humans_did)}${priority}
<p style="margin:28px 0 0;font-size:12px;color:#666">Manage or turn off this digest in Klui settings (Account → Daily digest).</p>
</div></body></html>`;
}
