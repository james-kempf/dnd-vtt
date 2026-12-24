// The one spacing scale for every gap, padding and stack prop in the library (4px grid).
// none 0 | xs 4px | sm 8px | md 12px (DESIGN.md gap token) | lg 16px | xl 24px | 2xl 32px.
// Every class is a literal so Tailwind scans it; components only look entries up.
export type Space = 'none' | 'xs' | 'sm' | 'md' | 'lg' | 'xl' | '2xl';

type SpaceTable = Record<Space, string>;

export const SPACE: {
  gap: SpaceTable;
  gapX: SpaceTable;
  gapY: SpaceTable;
  stack: SpaceTable;
  pad: SpaceTable;
} = {
  gap: { none: 'gap-0', xs: 'gap-1', sm: 'gap-2', md: 'gap-3', lg: 'gap-4', xl: 'gap-6', '2xl': 'gap-8' },
  gapX: { none: 'gap-x-0', xs: 'gap-x-1', sm: 'gap-x-2', md: 'gap-x-3', lg: 'gap-x-4', xl: 'gap-x-6', '2xl': 'gap-x-8' },
  gapY: { none: 'gap-y-0', xs: 'gap-y-1', sm: 'gap-y-2', md: 'gap-y-3', lg: 'gap-y-4', xl: 'gap-y-6', '2xl': 'gap-y-8' },
  // Vertical rhythm between block children (lists). `none` adds no class.
  stack: { none: '', xs: 'space-y-1', sm: 'space-y-2', md: 'space-y-3', lg: 'space-y-4', xl: 'space-y-6', '2xl': 'space-y-8' },
  pad: { none: 'p-0', xs: 'p-1', sm: 'p-2', md: 'p-3', lg: 'p-4', xl: 'p-6', '2xl': 'p-8' },
};
