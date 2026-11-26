import { tagHue } from '../lib/theme';

/**
 * Board tag chip. The color comes from the board palette (server-derived
 * hash color until the creator sets one); the hash is the same fallback rule.
 */
export function TagChip({ tag, color }: { tag: string; color?: string | null }) {
  const hue = tagHue(tag);
  const palette = color && /^#[0-9a-fA-F]{6}$/.test(color) ? color : null;

  return (
    <span
      data-testid="tag-chip"
      data-hue={hue}
      className="inline-flex max-w-full items-center truncate rounded border px-1.5 py-0.5 text-xs font-medium"
      style={
        palette
          ? {
              color: palette,
              borderColor: `${palette}80`,
              backgroundColor: `${palette}1f`,
            }
          : {
              color: `hsl(${hue} 75% 72%)`,
              borderColor: `hsl(${hue} 75% 55%)`,
              backgroundColor: `hsl(${hue} 75% 55% / 0.12)`,
            }
      }
    >
      {tag}
    </span>
  );
}
