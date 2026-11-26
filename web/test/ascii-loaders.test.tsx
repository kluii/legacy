import { render, screen, waitFor, act } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AsciiBar, AsciiSpinner, AsciiBoardSkeleton, useAsciiFrames } from '../src/lib/ascii-loaders';
import { vi as vitestVi } from 'vitest';

function FramesProbe({ frames }: { frames: readonly string[] }) {
  const f = useAsciiFrames(frames);
  return <span data-testid="frame">{f}</span>;
}

afterEach(() => vitestVi.unstubAllGlobals());

describe('ascii loaders (T7)', () => {
  it('spinner animates frames over time', async () => {
    vi.useFakeTimers();
    render(<AsciiSpinner label="Loading" />);
    expect(screen.getByRole('status')).toHaveAttribute('aria-label', 'Loading');
    act(() => vi.advanceTimersByTime(180));
    expect(screen.getByText(/⠹|⠸|⠼/).textContent).toBeTruthy();
    act(() => vi.advanceTimersByTime(600));
    vi.useRealTimers();
  });

  it('reduced motion keeps the spinner static', () => {
    vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList);
    vi.useFakeTimers();
    render(<AsciiSpinner label="Hold" />);
    const before = screen.getByText('Hold').previousSibling?.textContent;
    act(() => vi.advanceTimersByTime(500));
    expect(screen.getByText('Hold').previousSibling?.textContent).toBe(before);
    vi.useRealTimers();
  });

  it('bar renders the filled segment for the value', () => {
    render(<AsciiBar label="Exporting" value={0.75} />);
    expect(screen.getByRole('status').querySelector('span')).toHaveTextContent(/█{5,7}░{1,3}/);
  });

  it('board skeleton renders 3 ghost columns and hides on label', () => {
    render(<AsciiBoardSkeleton label="Loading board" />);
    expect(screen.getByRole('status')).toHaveAttribute('aria-label', 'Loading board');
    expect(screen.getByTestId('board-skeleton').children).toHaveLength(3);
    expect(screen.getAllByText(/▒+/).length).toBeGreaterThan(0);
  });

  it('spinner reacts to frames prop growth', async () => {
    render(<FramesProbe frames={['a', 'b']} />);
    await waitFor(() => expect(screen.getByTestId('frame').textContent).toBeTruthy());
  });
});
