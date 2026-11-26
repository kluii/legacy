import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import en from '../src/lib/i18n/en.json';
import fr from '../src/lib/i18n/fr.json';

const SRC = join(process.cwd(), 'src');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(entry.name) ? [path] : [];
  });
}

function matches(source: string, pattern: RegExp): string[] {
  return Array.from(source.matchAll(pattern), (match) => match[0]);
}

describe('i18n completeness (T11)', () => {
  it('has no hardcoded JSX text in components/pages', () => {
    const offenders: string[] = [];
    for (const file of sourceFiles(SRC)) {
      if (!file.endsWith('.tsx')) continue;
      const source = readFileSync(file, 'utf8');
      for (const match of matches(
        source,
        /<([a-zA-Z][\w.-]*)(?:\s[^>\n]*)?>([^<>{} \n]*[A-Za-z][^<>{} \n]*)<\/\1>/g,
      )) {
        if (!match.includes('t(')) offenders.push(`${file}: ${match}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('has no hardcoded user-facing attribute strings', () => {
    const offenders: string[] = [];
    for (const file of sourceFiles(SRC)) {
      if (!file.endsWith('.tsx')) continue;
      const source = readFileSync(file, 'utf8');
      for (const match of matches(source, /(aria-label|placeholder|title|alt)="([^"]*[A-Za-z][^"]*)"/g)) {
        offenders.push(`${file}: ${match}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('every t() key used in source exists in en.json and fr.json', () => {
    const keys = new Set(Object.keys(en));
    const frKeys = new Set(Object.keys(fr));
    expect([...frKeys].sort()).toEqual([...keys].sort());
    const missing: string[] = [];
    for (const file of sourceFiles(SRC)) {
      const source = readFileSync(file, 'utf8');
      for (const match of source.matchAll(/\bt\("([^"]+)"\)/g)) {
        const key = match[1];
        if (!keys.has(key)) missing.push(`${file}: ${key}`);
      }
    }
    expect(missing).toEqual([]);
  });
});
