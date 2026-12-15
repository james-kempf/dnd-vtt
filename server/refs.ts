// In-memory copy of the reference tables, loaded once at startup.
import { db, json } from './db';
import type { RefData } from '../shared/types';

export function loadRefs(): RefData {
  const rows = db.prepare('SELECT kind, data FROM ref_items').all() as { kind: string; data: string }[];
  const by = (k: string) => rows.filter(r => r.kind === k).map(r => json<any>(r.data));
  return {
    classes: by('class'),
    races: by('race'),
    backgrounds: by('background'),
    conditions: by('condition'),
    spells: by('spell'),
    equipment: { weapons: by('weapon'), armor: by('armor'), gear: by('gear') },
    options: by('option'),
    feats: by('feat'),
  };
}
