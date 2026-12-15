// Thin fetch helpers for the REST half of the server (reference data, campaigns, uploads). Changes that need
// the caller's role (scenes, deleting characters, sounds) go through the socket instead: see live in socket.ts.
import type { CampaignSummary, CharacterRecord, MonsterDef, RefData, SceneSummary, SoundAsset } from '../../../shared/types';

async function req<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `Request failed (${res.status})`);
  return data as T;
}

export const api = {
  refs: () => req<RefData>('GET', '/api/ref'),
  campaigns: () => req<CampaignSummary[]>('GET', '/api/campaigns'),
  createCampaign: (name: string) => req<CampaignSummary>('POST', '/api/campaigns', { name }),
  deleteCampaign: (id: number) => req<{ ok: boolean }>('DELETE', `/api/campaigns/${id}`),
  campaign: (id: number) => req<{ campaign: CampaignSummary; scenes: SceneSummary[]; characters: CharacterRecord[]; sounds: SoundAsset[] }>('GET', `/api/campaigns/${id}`),
  createCharacter: (campaignId: number, data: unknown, owner: string) => req<CharacterRecord>('POST', `/api/campaigns/${campaignId}/characters`, { data, owner }),
  monsters: (campaignId: number | null, q = '', cr = '', type = '') => {
    const p = new URLSearchParams();
    if (campaignId) p.set('campaignId', String(campaignId));
    if (q) p.set('q', q);
    if (cr) p.set('cr', cr);
    if (type) p.set('type', type);
    return req<(MonsterDef & { id: string; campaignId: number | null })[]>('GET', `/api/monsters?${p}`);
  },
  createMonster: (campaignId: number, m: unknown) => req<MonsterDef>('POST', `/api/campaigns/${campaignId}/monsters`, m),
  deleteMonster: (campaignId: number, mid: string) => req<{ ok: boolean }>('DELETE', `/api/campaigns/${campaignId}/monsters/${mid}`),
  derive: (cid: number) => req<import('../../../shared/types').Derived>('GET', `/api/derive/${cid}`),
  upload: async (file: File): Promise<{ url: string; kind: string }> => {
    const fd = new FormData();
    fd.append('file', file);
    const res = await fetch('/api/upload', { method: 'POST', body: fd });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error ?? 'Upload failed');
    return data;
  },
};

/** Reads an image file's natural size (used to calibrate battlemap dimensions). */
export function imageSize(url: string): Promise<{ w: number; h: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
    img.onerror = reject;
    img.src = url;
  });
}
