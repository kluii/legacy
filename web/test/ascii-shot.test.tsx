import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { AsciiShot, IMAGE_SCAN } from '../src/pages/landing/AsciiShot';

describe('AsciiShot', () => {
  it('renders the img plus an animated ascii placeholder (never a blank card)', () => {
    render(
      <AsciiShot
        src="/screenshots/board.png"
        alt="The Klui board"
        width={1400}
        height={828}
        caption="A real board"
      />,
    );
    const img = screen.getByAltText('The Klui board') as HTMLImageElement;
    expect(img).toHaveAttribute('src', '/screenshots/board.png');
    expect(img.className).toContain('kl-shot--loading');
    const box = screen.getByTestId('shot-box');
    expect(box.style.aspectRatio).toContain('1400');
    const loader = screen.getByTestId('shot-loader');
    expect(loader.getAttribute('aria-hidden')).toBe('true');
    // the scan frame is real ascii art, not empty
    const pre = loader.querySelector('pre');
    expect((pre?.textContent ?? '').length).toBeGreaterThan(10);
    expect((pre?.textContent ?? '').match(/[█░▒]/g)?.length).toBeGreaterThan(10);
    expect(screen.getByText('A real board')).toBeTruthy();
  });

  it('swaps the loader for the image once it loads', () => {
    render(<AsciiShot src="/screenshots/boards.png" alt="The boards list" width={1248} height={560} />);
    const img = screen.getByAltText('The boards list');
    fireEvent.load(img);
    expect(screen.getByAltText('The boards list').className).toContain('kl-shot--loaded');
    expect(screen.queryByTestId('shot-loader')).toBeNull();
  });

  it('declares enough frames to read as a fill animation', () => {
    expect(IMAGE_SCAN.length).toBeGreaterThan(12);
    const seen = new Set<string>(IMAGE_SCAN as unknown as string[]);
    expect(seen.size).toBe(IMAGE_SCAN.length);
    // first frame is all background, last frame is fully filled
    expect(IMAGE_SCAN[0].includes('█')).toBe(false);
    expect(IMAGE_SCAN[IMAGE_SCAN.length - 1].includes('░')).toBe(false);
  });
});
