// Accent colors offered for apps, in hue order. Each pair is at least 0.12 apart in OKLab, and their lightness
// stays mid-range so a small dot reads on the light and the dark theme alike.
export const APP_COLORS = [
  '#b91c1c',
  '#f97316',
  '#a16207',
  '#22c55e',
  '#047857',
  '#06b6d4',
  '#3b82f6',
  '#4f46e5',
  '#a855f7',
  '#a21caf',
  '#ec4899',
  '#64748b',
] as const;

// The color of the palette the used ones hold least, the first of the palette on a tie: siblings differ while
// there are colors.
export function leastUsedColor(palette: readonly [string, ...string[]], used: string[]): string {
  const uses = (color: string) => used.filter((other) => other === color).length;
  return palette.reduce((best, color) => (uses(color) < uses(best) ? color : best), palette[0]);
}
