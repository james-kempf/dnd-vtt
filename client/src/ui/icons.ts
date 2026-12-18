import type { ComponentType, SVGProps } from 'react';
import type { Size } from './size';

export type IconSize = Size;

// Application icon boundary. Every icon takes a Size key, not pixels.
export type IconComponent = ComponentType<Omit<SVGProps<SVGSVGElement>, 'strokeWidth'> & {
  size?: IconSize;
  strokeWidth?: number;
}>;

// Swap the pack here. A pack exports each icon already adapted to IconComponent.
export * from './icon-packs/lucide';
