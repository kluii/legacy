import { useState } from 'react';
import { useAsciiFrames } from '../../lib/ascii-loaders';

/**
 * Screenshot slot with an ASCII placeholder (Will, 2026-10-27): while a capture
 * streams in, the figure shows an animated ascii scan instead of the blank
 * white card. The box keeps the real aspect ratio so nothing shifts when the
 * image lands, and the img fades over the loader.
 */
export function AsciiShot({
  src,
  alt,
  width,
  height,
  caption,
}: {
  src: string;
  alt: string;
  width: number;
  height: number;
  caption?: string;
}) {
  const [loaded, setLoaded] = useState(false);
  const frame = useAsciiFrames(IMAGE_SCAN, 110);
  return (
    <figure className="kl-shot-figure">
      <div className="kl-shot-box" style={{ aspectRatio: `${width} / ${height}` }} data-testid="shot-box">
        <img
          src={src}
          alt={alt}
          loading="lazy"
          className={`kl-shot ${loaded ? 'kl-shot--loaded' : 'kl-shot--loading'}`}
          width={width}
          height={height}
          onLoad={() => setLoaded(true)}
        />
        {!loaded && (
          <div className="kl-shot-loader" aria-hidden="true" data-testid="shot-loader">
            <pre className="kl-shot-scan">{frame}</pre>
          </div>
        )}
      </div>
      {caption && <figcaption className="kl-shot-caption">{caption}</figcaption>}
    </figure>
  );
}

/**
 * Frames for the image placeholder: an ascii viewport that fills in raster
 * order (top-left → bottom-right) while a row of blocks advances — read as
 * "image being received". Frame 0 is all background, the last one is full.
 */
export const IMAGE_SCAN: readonly string[] = (() => {
  const W = 32;
  const H = 7;
  const total = W * H;
  return Array.from({ length: 22 }, (_, i) => {
    const n = Math.round((i / 21) * total);
    const rows: string[] = [];
    for (let y = 0; y < H; y += 1) {
      let line = '';
      for (let x = 0; x < W; x += 1) {
        line += y * W + x < n ? '█' : '░';
      }
      rows.push(line);
    }
    return rows.join('\n');
  });
})();
