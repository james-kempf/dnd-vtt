// App colour themes: a per-device display preference. Each non-default id has a :root[data-theme] block in
// index.css that overrides colour tokens only. index.html sets the attribute before first paint from the same
// persisted store entry, so keep the storage key and field name in step with it.

export const APP_THEMES = {
  candlelit: 'Candlelit',
  moonlit: 'Moonlit Archive',
  elderwood: 'Elderwood',
  arcane: 'Arcane Amethyst',
  ashen: 'Ashen Crypt',
} as const;

export type AppThemeId = keyof typeof APP_THEMES;
export const DEFAULT_APP_THEME: AppThemeId = 'candlelit';
export const isAppTheme = (v: unknown): v is AppThemeId => typeof v === 'string' && Object.hasOwn(APP_THEMES, v);

let applied: AppThemeId | null = null;

/** Puts the theme on <html> and matches the browser chrome colour to its ink. */
export function applyAppTheme(id: AppThemeId) {
  if (id === applied) return;
  applied = id;
  const root = document.documentElement;
  if (id === DEFAULT_APP_THEME) delete root.dataset.theme;
  else root.dataset.theme = id;
  const ink = getComputedStyle(root).getPropertyValue('--color-ink').trim();
  if (ink) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', ink);
}
