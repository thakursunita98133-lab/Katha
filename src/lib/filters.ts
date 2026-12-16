import { AIFilterPreset, FilterAdjustments } from '../types/studio';

export const DEFAULT_FILTER_ADJUSTMENTS: FilterAdjustments = {
  exposure: 0,
  contrast: 0,
  saturation: 0,
  warmth: 0,
  grain: 0,
  halation: 0,
  vignette: 20,
  celOutline: 0,
};

export const AI_FILTER_PRESETS: AIFilterPreset[] = [
  {
    id: 'original',
    name: 'Natural Master',
    category: 'cinema',
    description: 'Clean neutral studio grade with subtle edge vignette.',
    adjustments: { ...DEFAULT_FILTER_ADJUSTMENTS, vignette: 12 },
  },
  {
    id: 'ghibli-watercolor',
    name: 'Ghibli Gouache',
    category: 'anime',
    description: 'Warm sunlit highlights, painterly pastel saturation, and soft cel contours.',
    adjustments: {
      exposure: 8,
      contrast: -6,
      saturation: 22,
      warmth: 24,
      grain: 14,
      halation: 45,
      vignette: 18,
      celOutline: 42,
    },
  },
  {
    id: 'kodak-portra',
    name: 'Kodak Portra 400',
    category: 'cinema',
    description: 'Rich skin tones, gentle film grain, and warm organic halation.',
    adjustments: {
      exposure: 4,
      contrast: 10,
      saturation: -8,
      warmth: 18,
      grain: 34,
      halation: 28,
      vignette: 30,
      celOutline: 0,
    },
  },
  {
    id: 'anamorphic-teal',
    name: 'Anamorphic Teal & Gold',
    category: 'cinema',
    description: 'Blockbuster shadow cool-shift paired with amber highlights.',
    adjustments: {
      exposure: -4,
      contrast: 22,
      saturation: 12,
      warmth: -14,
      grain: 20,
      halation: 36,
      vignette: 42,
      celOutline: 0,
    },
  },
  {
    id: 'cel-twilight',
    name: 'Twilight Anime Cel',
    category: 'anime',
    description: 'Deep indigo dusk contrast with vibrant lantern glow and crisp ink lines.',
    adjustments: {
      exposure: -6,
      contrast: 18,
      saturation: 28,
      warmth: -8,
      grain: 8,
      halation: 55,
      vignette: 32,
      celOutline: 64,
    },
  },
  {
    id: 'noir-silver',
    name: '35mm Silver Noir',
    category: 'mood',
    description: 'High-contrast monochrome silver halide look with pronounced film texture.',
    adjustments: {
      exposure: 0,
      contrast: 36,
      saturation: -100,
      warmth: -4,
      grain: 46,
      halation: 18,
      vignette: 54,
      celOutline: 0,
    },
  },
];

export function clampAdjustment(
  key: keyof FilterAdjustments,
  value: number
): number {
  const num = Number.isFinite(value) ? value : 0;
  switch (key) {
    case 'exposure':
    case 'contrast':
    case 'warmth':
      return Math.max(-50, Math.min(50, Math.round(num)));
    case 'saturation':
      return Math.max(-100, Math.min(100, Math.round(num)));
    case 'grain':
    case 'halation':
    case 'vignette':
    case 'celOutline':
      return Math.max(0, Math.min(100, Math.round(num)));
  }
}

export function sanitizeFilterAdjustments(
  partial: Partial<FilterAdjustments>
): FilterAdjustments {
  return {
    exposure: clampAdjustment('exposure', partial.exposure ?? 0),
    contrast: clampAdjustment('contrast', partial.contrast ?? 0),
    saturation: clampAdjustment('saturation', partial.saturation ?? 0),
    warmth: clampAdjustment('warmth', partial.warmth ?? 0),
    grain: clampAdjustment('grain', partial.grain ?? 0),
    halation: clampAdjustment('halation', partial.halation ?? 0),
    vignette: clampAdjustment('vignette', partial.vignette ?? 0),
    celOutline: clampAdjustment('celOutline', partial.celOutline ?? 0),
  };
}

export function buildCanvasFilterString(adj: FilterAdjustments): string {
  const brightness = 1 + adj.exposure / 100;
  const contrast = 1 + adj.contrast / 100 + (adj.celOutline > 0 ? adj.celOutline / 400 : 0);
  const saturate = Math.max(0, 1 + adj.saturation / 100);
  const sepia = adj.warmth > 0 ? (adj.warmth / 100) * 0.45 : 0;
  const hueRotate = adj.warmth < 0 ? adj.warmth * 0.45 : 0;

  return `brightness(${brightness.toFixed(3)}) contrast(${contrast.toFixed(3)}) saturate(${saturate.toFixed(3)}) sepia(${sepia.toFixed(3)}) hue-rotate(${hueRotate.toFixed(1)}deg)`;
}
