// Scene creation shared by the Table's scene settings and the All scenes page: create over the socket (GM only), then open
// the new scene on the GM's screen (not shown to players). The list updates through the server's
// scene:list broadcast, so nothing is patched into the store here. Errors propagate to the caller.
import { useState } from 'react';
import { useStore } from '../lib/store';
import { live } from '../lib/socket';
import type { Scene } from '../../../shared/types';

export function useCreateScene() {
  const campaignId = useStore(s => s.campaign?.id) ?? null;
  const [busy, setBusy] = useState(false);

  const create = async (name: string): Promise<Scene | null> => {
    if (!campaignId || !name.trim()) return null;
    setBusy(true);
    try {
      const s = await live.createScene(name.trim());
      live.viewScene(s.id);
      return s;
    } finally {
      setBusy(false);
    }
  };

  return { create, busy };
}
