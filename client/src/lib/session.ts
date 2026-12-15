// Joins the live session for a campaign with the stored identity. Used by the workspace and by pop-out windows.
import { useEffect, useState } from 'react';
import { useStore } from './store';
import { bindSocket, joinCampaign, socket } from './socket';
import { api } from './api';
import { bus } from './bus';

export function useSession(cid: number) {
  const identity = useStore(s => s.identity);
  const refs = useStore(s => s.refs);
  const setRefs = useStore(s => s.setRefs);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  // Joined by a later retry (the server was down when the page loaded and the socket rejoined on reconnect).
  const joinedHere = useStore(s => s.joined && s.joinedCampaignId === cid);

  useEffect(() => {
    if (!refs) api.refs().then(setRefs).catch(() => undefined);
  }, [refs, setRefs]);

  useEffect(() => {
    if (!identity) return;
    bindSocket();
    if (!socket.connected) socket.connect();
    let alive = true;
    setState('loading');
    joinCampaign(cid).then(r => {
      if (!alive) return;
      if (r.ok) setState('ready');
      else { setError(r.error ?? 'Could not join.'); setState('error'); }
    });
    return () => { alive = false; };
  }, [cid, identity?.name, identity?.role, identity?.characterId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (joinedHere) setState('ready'); }, [joinedHere]);

  useEffect(() => bus.on('campaign:deleted', () => {
    setError('This campaign was deleted.');
    setState('error');
  }), []);

  return { identity, state, error };
}
