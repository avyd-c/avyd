/**
 * WCAG 2.x contrast maths, kept pure so a palette decision is tested instead
 * of eyeballed. The hex values themselves live in `src/index.css` (`@theme`)
 * and are locked by `ds.spec.ts`; callers pass them in.
 */

/** sRGB channel (0-255) to linear light. */
function linearChannel(value: number): number {
  const channel = value / 255;
  return channel <= 0.03928
    ? channel / 12.92
    : ((channel + 0.055) / 1.055) ** 2.4;
}

/** Relative luminance of a `#rrggbb` colour (WCAG 2.x). */
export function relativeLuminance(hex: string): number {
  const value = hex.replace("#", "");
  if (!/^[0-9a-fA-F]{6}$/.test(value)) {
    throw new Error(`Expected a #rrggbb colour, got "${hex}"`);
  }
  const red = parseInt(value.slice(0, 2), 16);
  const green = parseInt(value.slice(2, 4), 16);
  const blue = parseInt(value.slice(4, 6), 16);
  return (
    0.2126 * linearChannel(red) +
    0.7152 * linearChannel(green) +
    0.0722 * linearChannel(blue)
  );
}

/** Contrast ratio between two `#rrggbb` colours, 1 (same) to 21 (black/white). */
export function contrastRatio(foreground: string, background: string): number {
  const a = relativeLuminance(foreground);
  const b = relativeLuminance(background);
  const lighter = Math.max(a, b);
  const darker = Math.min(a, b);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * WCAG AA: 4.5:1 for normal text, 3:1 for large text (>=24px, or >=18.66px
 * bold). Non-text UI graphics share the 3:1 floor.
 */
export function meetsWcagAA(
  foreground: string,
  background: string,
  largeText = false
): boolean {
  return contrastRatio(foreground, background) >= (largeText ? 3 : 4.5);
}
