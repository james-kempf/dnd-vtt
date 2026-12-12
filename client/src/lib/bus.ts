// Tiny typed event bus for transient UI moments (pings) that don't belong in the store.
type Handler = (payload: any) => void;
const handlers = new Map<string, Set<Handler>>();
export const bus = {
  on(name: string, fn: Handler) {
    if (!handlers.has(name)) handlers.set(name, new Set());
    handlers.get(name)!.add(fn);
    return () => { handlers.get(name)?.delete(fn); };
  },
  emit(name: string, payload?: unknown) {
    handlers.get(name)?.forEach(fn => fn(payload));
  },
};
