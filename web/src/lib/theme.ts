/**
 * Tag-chip coloring — the ONLY color in Klui's UI (docs/01 §7):
 * "Color reserved exclusively for tag chips (hash-derived hue)" and
 * Global Constraints: "hue = hash of tag string mod 360".
 * Deterministic: same tag → same hue everywhere (board consistency).
 */
export function tagHue(tag: string): number {
  // FNV-1a 32-bit — short, stable, well-distributed across short strings.
  let hash = 2166136261;
  for (let i = 0; i < tag.length; i++) {
    hash ^= tag.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % 360;
}

/** CSS color for a hash-derived tag chip (fallback when the palette lacks the tag). */
export function tagColor(tag: string, saturation = '75%', lightness = '55%'): string {
  return `hsl(${tagHue(tag)} ${saturation} ${lightness})`;
}
