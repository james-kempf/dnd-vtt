import { createElement, type ComponentType, type SVGProps } from 'react';
import * as L from 'lucide-react';
import type { IconComponent } from '../icons';

// The one icon pixel scale. Pack-specific numbers stay here; call sites pass Size keys.
const ICON_PX = { sm: 14, md: 16, lg: 28 } as const;

type PackIcon = ComponentType<Omit<SVGProps<SVGSVGElement>, 'strokeWidth'> & { size?: number; strokeWidth?: number }>;

// Wraps a lucide glyph in the application icon interface: `size` takes a Size key.
function adapt(Glyph: PackIcon, name: string): IconComponent {
  const Adapted: IconComponent = ({ size, ...rest }) => createElement(Glyph, { ...rest, size: size && ICON_PX[size] });
  Adapted.displayName = name;
  return Adapted;
}

// The icon set. Each name is listed once; member access on the namespace keeps the bundle tree-shaken.
export const AlertTriangle = adapt(L.AlertTriangle, 'AlertTriangle');
export const Anvil = adapt(L.Anvil, 'Anvil');
export const AppWindow = adapt(L.SquareArrowUpRightEnter, 'SquareArrowUpRightEnter');
export const ArrowDown = adapt(L.ArrowDown, 'ArrowDown');
export const ArrowLeft = adapt(L.ArrowLeft, 'ArrowLeft');
export const ArrowRight = adapt(L.ArrowRight, 'ArrowRight');
export const ArrowUp = adapt(L.ArrowUp, 'ArrowUp');
export const ArrowUpCircle = adapt(L.ArrowUpCircle, 'ArrowUpCircle');
export const Award = adapt(L.Award, 'Award');
export const Badge = adapt(L.Badge, 'Badge');
export const BedDouble = adapt(L.BedDouble, 'BedDouble');
export const BookOpen = adapt(L.BookOpen, 'BookOpen');
export const BoxSelect = adapt(L.BoxSelect, 'BoxSelect');
export const BrickWall = adapt(L.BrickWall, 'BrickWall');
export const Check = adapt(L.Check, 'Check');
export const ChevronDown = adapt(L.ChevronDown, 'ChevronDown');
export const ChevronLeft = adapt(L.ChevronLeft, 'ChevronLeft');
export const ChevronRight = adapt(L.ChevronRight, 'ChevronRight');
export const ChevronUp = adapt(L.ChevronUp, 'ChevronUp');
export const Circle = adapt(L.Circle, 'Circle');
export const CircleDashed = adapt(L.CircleDashed, 'CircleDashed');
export const Coffee = adapt(L.Coffee, 'Coffee');
export const Copy = adapt(L.Copy, 'Copy');
export const Crosshair = adapt(L.Crosshair, 'Crosshair');
export const Crown = adapt(L.Crown, 'Crown');
export const Dices = adapt(L.Dices, 'Dices');
export const DoorOpen = adapt(L.DoorOpen, 'DoorOpen');
export const EllipsisVertical = adapt(L.EllipsisVertical, 'EllipsisVertical');
export const Eraser = adapt(L.Eraser, 'Eraser');
export const Eye = adapt(L.Eye, 'Eye');
export const EyeOff = adapt(L.EyeOff, 'EyeOff');
export const Flag = adapt(L.Flag, 'Flag');
export const GripVertical = adapt(L.GripVertical, 'GripVertical');
export const Heart = adapt(L.Heart, 'Heart');
export const Info = adapt(L.Info, 'Info');
export const House = adapt(L.House, 'House');
export const ImageOff = adapt(L.ImageOff, 'ImageOff');
export const ImagePlus = adapt(L.ImagePlus, 'ImagePlus');
export const Layers = adapt(L.Layers, 'Layers');
export const ListOrdered = adapt(L.ListOrdered, 'ListOrdered');
export const Map = adapt(L.Map, 'Map');
export const MapPin = adapt(L.MapPin, 'MapPin');
export const MessageSquare = adapt(L.MessageSquare, 'MessageSquare');
export const Minus = adapt(L.Minus, 'Minus');
export const Moon = adapt(L.Moon, 'Moon');
export const MousePointer2 = adapt(L.MousePointer2, 'MousePointer2');
export const Music = adapt(L.Music, 'Music');
export const Paintbrush = adapt(L.Paintbrush, 'Paintbrush');
export const Pen = adapt(L.Pen, 'Pen');
export const Pentagon = adapt(L.Pentagon, 'Pentagon');
export const Play = adapt(L.Play, 'Play');
export const Plus = adapt(L.Plus, 'Plus');
export const Rabbit = adapt(L.Rabbit, 'Rabbit');
export const Ruler = adapt(L.Ruler, 'Ruler');
export const Scan = adapt(L.Scan, 'Scan');
export const ScrollText = adapt(L.ScrollText, 'ScrollText');
export const Search = adapt(L.Search, 'Search');
export const SearchX = adapt(L.SearchX, 'SearchX');
export const Send = adapt(L.Send, 'Send');
export const Settings = adapt(L.Settings, 'Settings');
export const Settings2 = adapt(L.Settings2, 'Settings2');
export const Shield = adapt(L.Shield, 'Shield');
export const Skull = adapt(L.Skull, 'Skull');
export const Split = adapt(L.Split, 'Split');
export const Square = adapt(L.Square, 'Square');
export const Sun = adapt(L.Sun, 'Sun');
export const Sword = adapt(L.Sword, 'Sword');
export const Swords = adapt(L.Swords, 'Swords');
export const Trash2 = adapt(L.Trash2, 'Trash2');
export const Triangle = adapt(L.Triangle, 'Triangle');
export const Undo2 = adapt(L.Undo2, 'Undo2');
export const Upload = adapt(L.Upload, 'Upload');
export const UserRound = adapt(L.UserRound, 'UserRound');
export const Users = adapt(L.Users, 'Users');
export const Volume2 = adapt(L.Volume2, 'Volume2');
export const Wifi = adapt(L.Wifi, 'Wifi');
export const WifiOff = adapt(L.WifiOff, 'WifiOff');
export const X = adapt(L.X, 'X');
export const Zap = adapt(L.Zap, 'Zap');
