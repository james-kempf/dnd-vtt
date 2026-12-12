// Joins class names, skipping falsy entries. Config objects hold literal class strings; this only joins them.
export type ClassValue = string | false | null | undefined;

export function cx(...parts: ClassValue[]): string {
  return parts.filter(Boolean).join(' ');
}
