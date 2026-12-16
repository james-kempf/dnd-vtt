// Dice looks: per-viewer display preference. Each theme overrides the material properties of the basic set
// (client/public/dice/basic/default.json, same field names); models, the grayscale number masks, the scratched
// normal map and the dissolve noise always come from that set and are recoloured, not duplicated.
// No three.js here: the Dock imports this for the picker without pulling in the 3D chunk.

export interface DiceTheme {
  label: string;
  albedoColor: string;
  numberColor: string;
  numberHighlightColor: string;
  metallic: number;
  roughness: number;
  /** Strength of the scratched normal map (the basic set uses 1). */
  normalScale: number;
}

export const DICE_THEMES = {
  bronze: {
    label: 'Bronze and gold',
    albedoColor: '#5a3819',
    numberColor: '#d4a03e',
    numberHighlightColor: '#ffc94a',
    metallic: 0.55,
    roughness: 0.38,
    normalScale: 0.6,
  },
  basic: {
    label: 'Obsidian and ember',
    albedoColor: '#020202',
    numberColor: '#980000',
    numberHighlightColor: '#ff5d3a',
    metallic: 0.75,
    roughness: 0.25,
    normalScale: 1,
  },
  ivory: {
    label: 'Bone and ink',
    albedoColor: '#d6c39b',
    numberColor: '#2e160e',
    numberHighlightColor: '#ff4a1c',
    metallic: 0.05,
    roughness: 0.55,
    normalScale: 0.4,
  },
  dragon: {
    label: "Dragon's blood",
    albedoColor: '#5e0d10',
    numberColor: '#e3b95f',
    numberHighlightColor: '#ffe08a',
    metallic: 0.35,
    roughness: 0.3,
    normalScale: 0.7,
  },
  verdigris: {
    label: 'Verdigris',
    albedoColor: '#1d4a3c',
    numberColor: '#b38b4a',
    numberHighlightColor: '#8fffd0',
    metallic: 0.45,
    roughness: 0.42,
    normalScale: 0.9,
  },
  arcane: {
    label: 'Arcane sapphire',
    albedoColor: '#14224f',
    numberColor: '#a3afcf',
    numberHighlightColor: '#7fd0ff',
    metallic: 0.5,
    roughness: 0.22,
    normalScale: 0.6,
  },
} satisfies Record<string, DiceTheme>;

export type DiceThemeId = keyof typeof DICE_THEMES;

export const DEFAULT_DICE_THEME: DiceThemeId = 'bronze';

export const isDiceTheme = (v: unknown): v is DiceThemeId => typeof v === 'string' && Object.hasOwn(DICE_THEMES, v);
