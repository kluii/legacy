import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const PUBLIC = join(process.cwd(), 'public');
const read = (name: string) => readFileSync(join(PUBLIC, name), 'utf8');

describe('crawl files (FR compliance layer)', () => {
  it('robots.txt allows the public pages and blocks API, boards, account and admin', () => {
    const robots = read('robots.txt');

    expect(robots).toContain('User-agent: *');
    expect(robots).toContain('Allow: /');
    expect(robots).toContain('Disallow: /api/');
    expect(robots).toContain('Disallow: /b/');
    expect(robots).toContain('Disallow: /account');
    expect(robots).toContain('Disallow: /admin');
  });

  it('sitemap.xml lists the landing and legal pages, never a board link', () => {
    const sitemap = read('sitemap.xml');
    const paths = ['/', '/legal', '/legal/mentions-legales', '/legal/confidentialite', '/legal/cgu'];

    for (const path of paths) {
      expect(sitemap).toContain(`<loc>https://klui.example.com${path}</loc>`);
    }
    expect(sitemap).not.toContain('/b/*');
    expect(sitemap).not.toMatch(/<loc>[^<]*\/b\//);
  });
});
