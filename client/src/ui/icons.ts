import type { ComponentType, SVGProps } from 'react';

// Application icon boundary. Swap the pack here and adapt its exports to this interface.
export type IconComponent = ComponentType<Omit<SVGProps<SVGSVGElement>, 'strokeWidth'> & {
  size?: number | string;
  strokeWidth?: number;
}>;

export * as lucideIcons from './icon-packs/lucide';
export * from './icon-packs/lucide';
