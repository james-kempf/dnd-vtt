// Drawing colours: the curated palette offered by the drawing and grid colour pickers. Konva paints with literal hex,
// so the values live here; they mirror the `--color-draw-*` tokens in client/src/index.css (see DESIGN.md).
// Every value is #rrggbb: the canvas appends an alpha byte (`${color}22`) for template fills.

export interface DrawColor { value: string; name: string }

export const DRAW_COLORS: readonly DrawColor[] = [
  { value: '#e3b95f', name: 'Gold' },
  { value: '#f2e6c9', name: 'Parchment' },
  { value: '#e0643f', name: 'Ember' },
  { value: '#b3261e', name: 'Blood' },
  { value: '#e58bb0', name: 'Rose' },
  { value: '#8cc36a', name: 'Moss' },
  { value: '#9fd3c7', name: 'Verdigris' },
  { value: '#6f9ce0', name: 'Azure' },
  { value: '#b48ae0', name: 'Amethyst' },
  { value: '#2b1a10', name: 'Soot' },
];

/** First choice before the user picks one: the palette's nearest match to the pre-picker look. */
export const defaultDrawColor = (gm: boolean): string => (gm ? '#e3b95f' : '#9fd3c7');

/** The colour a new drawing gets when none was chosen (the pre-picker look: gold for the GM, verdigris for players). */
export const legacyDrawColor = (gm: boolean): string => (gm ? '#d1ad63' : '#9fd3c7');

/** A palette value or a strict #rrggbb (palette values are #rrggbb too); anything else is refused. */
export function isDrawColor(v: unknown): v is string {
  return typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v);
}
