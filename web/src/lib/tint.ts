// The tint of Stripbay: the color of its sidebar, in oklch, where a lightness means the same for every hue. The dark
// theme takes its darkest shades.
export interface Tint {
  hue: number; // 0 to 360
  lightness: number; // 0 to 1
  chroma: number; // 0 to MAX_CHROMA
}

export interface TintPreset {
  key: string;
  name: string;
  tint: Tint;
}

export const MIN_LIGHTNESS = 0.14;
export const MAX_LIGHTNESS = 0.985;
export const MAX_CHROMA = 0.2;

// The color of Stripbay, until another one is picked.
export const DEFAULT_PRESET: TintPreset = {
  key: 'petrol',
  name: 'Petrol',
  tint: { hue: 219, lightness: 0.3, chroma: 0.055 },
};

export const TINT_PRESETS: TintPreset[] = [
  DEFAULT_PRESET,
  { key: 'butter', name: 'Butter', tint: { hue: 96, lightness: 0.955, chroma: 0.065 } },
  { key: 'forest', name: 'Forest', tint: { hue: 160, lightness: 0.3, chroma: 0.06 } },
  { key: 'sage', name: 'Sage', tint: { hue: 150, lightness: 0.93, chroma: 0.04 } },
  { key: 'lavender', name: 'Lavender', tint: { hue: 295, lightness: 0.93, chroma: 0.037 } },
  { key: 'sky', name: 'Sky', tint: { hue: 240, lightness: 0.93, chroma: 0.037 } },
  { key: 'peach', name: 'Peach', tint: { hue: 55, lightness: 0.93, chroma: 0.041 } },
  { key: 'sunflower', name: 'Sunflower', tint: { hue: 96, lightness: 0.9, chroma: 0.15 } },
];

// The tint a screen can show: its chroma lowered until it fits sRGB, its hue and its lightness kept.
export function fitTint(tint: Tint): Tint {
  if (inGamut(linearRgb(tint))) return tint;
  let low = 0;
  let high = tint.chroma;
  for (let step = 0; step < 18; step++) {
    const middle = (low + high) / 2;
    if (inGamut(linearRgb({ ...tint, chroma: middle }))) low = middle;
    else high = middle;
  }
  return { ...tint, chroma: low };
}

export function tintHex(tint: Tint): string {
  const channels = linearRgb(fitTint(tint)).map((value) => {
    const clamped = Math.min(1, Math.max(0, value));
    const encoded = clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * clamped ** (1 / 2.4) - 0.055;
    return Math.round(encoded * 255)
      .toString(16)
      .padStart(2, '0');
  });
  return `#${channels.join('')}`;
}

// Whether the light ink reads better than the dark one on the tint: what it holds takes the dark theme then.
export function tintIsDark(tint: Tint): boolean {
  const ground = luminance(linearRgb(fitTint(tint)));
  return contrast(LIGHT_INK, ground) > contrast(DARK_INK, ground);
}

type Rgb = [red: number, green: number, blue: number];

// The relative luminance of the inks of the two themes, #eceeee and #141718.
const LIGHT_INK = 0.8515;
const DARK_INK = 0.0083;

function contrast(first: number, second: number): number {
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

function luminance([red, green, blue]: Rgb): number {
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function inGamut(rgb: Rgb): boolean {
  return rgb.every((value) => value >= -0.0005 && value <= 1.0005);
}

// oklch to linear sRGB, by Björn Ottosson's matrices.
function linearRgb({ hue, lightness, chroma }: Tint): Rgb {
  const angle = (hue * Math.PI) / 180;
  const a = chroma * Math.cos(angle);
  const b = chroma * Math.sin(angle);
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}
