// Scene creation shared by the Table's scene bar and the All scenes page: create over REST, then open
// the new scene on the GM's screen (not shown to players). The list updates through the server's
// scene:list broadcast, so nothing is patched into the store here. Errors propagate to the caller.
import { useState } from 'react';
import { useStore } from '../lib/store';
import { live } from '../lib/socket';
import { api } from '../lib/api';
import type { Scene } from '../../../shared/types';

export function useCreateScene() {
  const campaignId = useStore(s => s.campaign?.id) ?? null;
  const [busy, setBusy] = useState(false);

  const create = async (name: string): Promise<Scene | null> => {
    if (!campaignId || !name.trim()) return null;
    setBusy(true);
    try {
      const s = await api.createScene(campaignId, { name: name.trim() });
      live.viewScene(s.id);
      return s;
    } finally {
      setBusy(false);
    }
  };

  return { create, busy };
}
