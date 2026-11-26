import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { tagColor, tagHue } from '../src/lib/theme';

describe('tagHue — hue = hash of tag string mod 360 (docs/01 §7)', () => {
  it('returns an integer hue in [0, 360)', () => {
    for (const tag of ['bug', 'urgent', 'ops', 'design', 'x', '', 'café', '🚀']) {
      const hue = tagHue(tag);
      expect(Number.isInteger(hue)).toBe(true);
      expect(hue).toBeGreaterThanOrEqual(0);
      expect(hue).toBeLessThan(360);
    }
  });

  it('is deterministic — same tag, same hue (board-wide color consistency)', () => {
    expect(tagHue('bug')).toBe(tagHue('bug'));
    expect(tagHue('bug')).not.toBe(tagHue('urgent'));
  });

  it('handles non-ASCII (é, emoji) without NaN', () => {
    expect(tagHue('café')).not.toBeNaN();
    expect(tagHue('🚀-deploy')).not.toBeNaN();
  });
});

describe('tagColor', () => {
  it('builds an hsl() string from the hashed hue', () => {
    expect(tagColor('bug')).toBe(`hsl(${tagHue('bug')} 75% 55%)`);
    expect(tagColor('bug')).toMatch(/^hsl\(\d+ 75% 55%\)$/);
  });
});
const SRC = resolve(import.meta.dirname, '../src');
const HEX = /#[0-9a-fA-F]{3,8}\b/g;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.(tsx?|css)$/.test(entry.name) ? [full] : [];
  });
}

function isAllowed(rel: string, line: string, literal: string): boolean {
  if (rel === 'index.css') return true;
  if (rel.startsWith('pages/landing/')) return true;
  // Tag chip/picker fallback color is data, not theme styling.
  if (rel === 'components/board/CardEditorModal.tsx' && literal === '#7c7c7c' && line.includes('colorFor'))
    return true;
  return false;
}

const CSS = readFileSync(join(SRC, 'index.css'), 'utf8');
const HTML = readFileSync(join(SRC, '..', 'index.html'), 'utf8');

function block(selector: string): string {
  const start = CSS.indexOf(selector);
  expect(start, `missing ${selector}`).toBeGreaterThanOrEqual(0);
  const open = CSS.indexOf('{', start);
  const close = CSS.indexOf('}', open);
  return CSS.slice(open + 1, close);
}

function vars(selector: string): Record<string, string> {
  const raw = Object.fromEntries(
    Array.from(block(selector).matchAll(/--([\w-]+):\s*([^;]+);/g), (match) => [
      match[1],
      match[2].replace(/\/\*.*?\*\//g, '').trim(),
    ]),
  );
  // Expose both spellings: `--surface-2` as written in CSS, and `surface2` for
  // readable assertions.
  const out: Record<string, string> = { ...raw };
  for (const [key, value] of Object.entries(raw)) {
    out[key.replace(/-([a-z0-9])/g, (_, char: string) => char.toUpperCase())] = value;
  }
  return out;
}

function rgb(hex: string): [number, number, number] {
  const value = hex.trim().replace(/^#/, '');
  const full = value.length === 3 ? value.replace(/./g, (char) => char + char) : value;
  return [0, 2, 4].map((offset) => parseInt(full.slice(offset, offset + 2), 16)) as [number, number, number];
}

function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((channel) => {
    const c = channel / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [lighter, darker] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (lighter + 0.05) / (darker + 0.05);
}

describe('theme token blocks — light mirrors dark, contrast stays AA', () => {
  const themes = { dark: ':root {', light: '[data-theme="light"] {' };

  it('defines the same token names in both themes', () => {
    const dark = Object.keys(vars(themes.dark)).sort();
    const light = Object.keys(vars(themes.light)).sort();
    expect(light).toEqual(dark);
  });

  it('keeps every text token at 4.5:1 on every surface it is rendered on', () => {
    // Round-2 pilot feedback: "more contrast in dark theme". Text does not only
    // sit on the canvas — chips, column headers, counts and hints sit on
    // --surface and --surface-2, and that is exactly where --mist used to fail
    // (3.99:1). Checking the canvas alone let the slip through, so every
    // text/surface pair is measured here, for BOTH themes.
    for (const [name, selector] of Object.entries(themes)) {
      const tokens = vars(selector);
      const surfaces = [
        tokens.background,
        tokens.canvas,
        tokens.surface,
        tokens.surface2,
        tokens.surfaceMuted,
      ].filter(Boolean);
      for (const key of ['foreground', 'ash', 'mist', 'fgMuted']) {
        for (const surface of surfaces) {
          expect(contrast(tokens[key], surface), `${name} --${key} on ${surface}`).toBeGreaterThanOrEqual(
            4.5,
          );
        }
      }
      // Indigo carries links and focus rings, never body copy: AA large is the bar.
      for (const surface of surfaces) {
        expect(contrast(tokens.indigo, surface), `${name} --indigo on ${surface}`).toBeGreaterThanOrEqual(3);
      }
      // Quiet-danger text (the `.danger-ink` utility): fg-muted in the dark
      // theme by design, the real --destructive red in light — measured here
      // against every surface a delete button sits on, so a restyle cannot
      // regress it silently.
      const danger = name === 'light' ? tokens.destructive : tokens.fgMuted;
      for (const surface of surfaces) {
        expect(contrast(danger, surface), `${name} danger-ink on ${surface}`).toBeGreaterThanOrEqual(4.5);
      }
      // Dark --destructive stays a BACKGROUND tone: its own label must clear AA.
      expect(
        contrast(tokens.destructiveForeground, tokens.destructive),
        `${name} on destructive bg`,
      ).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('keeps borders visible against the surfaces they separate, in BOTH themes', () => {
    // A 1.1:1 border is not a border: the card edge and the input outline have
    // to be findable without a shadow. The light theme failed this in a live
    // review (a white card on a #f3f2f1 column read as a washed-out block), so
    // the pairs are measured per theme instead of only on the dark palette.
    for (const [name, selector] of Object.entries(themes)) {
      const tokens = vars(selector);
      // A card border is measured against the COLUMN it sits in
      // (--surface-muted), not against its own fill: it is the seam between
      // the two that the eye has to find.
      for (const [border, surface, min] of [
        ['borderSoft', 'surfaceMuted', 1.25],
        ['border', 'surface', 1.4],
        ['input', 'canvas', 2],
        ['borderMuted', 'canvas', 2],
      ] as const) {
        expect(
          contrast(tokens[border], tokens[surface]),
          `${name} --${border} on --${surface}`,
        ).toBeGreaterThanOrEqual(min);
      }
    }
  });
});

describe('anti-FOUC boot script', () => {
  it('reads the shared klui-theme key before the bundle', () => {
    expect(HTML).toContain('klui-theme');
    expect(HTML.indexOf('klui-theme')).toBeLessThan(HTML.indexOf('/src/main.tsx'));
  });
});

describe('theme tokens — no raw hex outside index.css and landing', () => {
  it('uses semantic tokens for all className/style colors in src', () => {
    const offenders: string[] = [];
    for (const file of sourceFiles(SRC)) {
      const rel = relative(SRC, file).replaceAll('\\', '/');
      const lines = readFileSync(file, 'utf8').split('\n');
      lines.forEach((line, index) => {
        for (const literal of line.match(HEX) ?? []) {
          if (!isAllowed(rel, line, literal)) offenders.push(`${rel}:${index + 1} ${literal}`);
        }
      });
    }
    expect(offenders).toEqual([]);
  });
});
