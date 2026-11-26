import { describe, expect, it } from 'vitest';
import en from '../src/lib/i18n/en.json';
import fr from '../src/lib/i18n/fr.json';
import { t } from '../src/lib/i18n/index';

/** fr.json mirrors en.json key-for-key (Global Constraints; T11 enforces + scans harder). */
describe('i18n', () => {
  it('fr.json mirrors the en key set exactly', () => {
    const enKeys = Object.keys(en).sort();
    const frKeys = Object.keys(fr).sort();
    expect(frKeys).toEqual(enKeys);
  });

  it('t() returns EN strings and falls back to the key for unknown keys', () => {
    expect(t('footer.made_with')).toBe('Made with <3 by Wyliam');
    expect(t('no.such.key')).toBe('no.such.key');
  });

  it('interpolates {var} placeholders', () => {
    expect(t('board.cards_added', { count: 4 })).toBe('4 cards added.');
  });

  it('values are never empty strings', () => {
    for (const dict of [en, fr]) {
      for (const [key, value] of Object.entries(dict)) {
        expect(value.trim().length, `key ${key} is empty`).toBeGreaterThan(0);
      }
    }
  });
});
