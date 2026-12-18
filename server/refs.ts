// In-memory copy of the reference tables, loaded once at startup, plus each campaign's homebrew merged in.
import { db, json } from './db';
import { mergeHomebrew } from '../shared/content';
import type { ContentEntry, ContentType, MonsterDef, RefData } from '../shared/types';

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
    magicItems: by('magicItem'),
  };
}

type HomebrewRow = { id: string; campaign_id: number; type: ContentType; name: string; data: string; created_at: number; updated_at: number };
const toEntry = (r: HomebrewRow): ContentEntry => ({
  id: r.id, type: r.type, name: r.name, source: 'homebrew', data: json(r.data),
  campaignId: r.campaign_id, createdAt: r.created_at, updatedAt: r.updated_at,
});

/** A campaign's homebrew (not monsters), oldest first. */
export function listHomebrew(campaignId: number): ContentEntry[] {
  const rows = db.prepare('SELECT * FROM homebrew WHERE campaign_id = ? ORDER BY created_at, id').all(campaignId) as HomebrewRow[];
  return rows.map(toEntry);
}

export function getHomebrew(campaignId: number, id: string): ContentEntry | null {
  const r = db.prepare('SELECT * FROM homebrew WHERE id = ? AND campaign_id = ?').get(id, campaignId) as HomebrewRow | undefined;
  return r ? toEntry(r) : null;
}

/** A campaign's custom monsters as content entries. */
export function listCustomMonsters(campaignId: number): ContentEntry<'monster'>[] {
  const rows = db.prepare('SELECT id, campaign_id, data FROM monsters WHERE campaign_id = ? ORDER BY id').all(campaignId) as { id: string; campaign_id: number; data: string }[];
  return rows.map(r => {
    const data = { ...json<MonsterDef>(r.data), id: r.id, campaignId: r.campaign_id };
    return { id: r.id, type: 'monster', name: data.name, source: 'homebrew', data, campaignId: r.campaign_id, createdAt: null, updatedAt: null };
  });
}

// Merged reference data per campaign, rebuilt after that campaign's homebrew changes.
const merged = new Map<number, RefData>();

/** The SRD reference data with the campaign's homebrew merged in (the SRD data alone without a campaign). */
export function campaignRefs(base: RefData, campaignId: number | null): RefData {
  if (!campaignId) return base;
  let r = merged.get(campaignId);
  if (!r) {
    r = mergeHomebrew(base, listHomebrew(campaignId));
    merged.set(campaignId, r);
  }
  return r;
}

export function forgetCampaignRefs(campaignId: number): void {
  merged.delete(campaignId);
}
