// Entry screen: who you are, which campaign, and whether you sit as GM or a player.
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Crown, Plus, Swords, Trash2, UserRound } from 'lucide-react';
import { api } from '../lib/api';
import { useStore } from '../lib/store';
import { bindSocket, socket } from '../lib/socket';
import type { CampaignSummary, CharacterRecord } from '../../../shared/types';
import { Empty, Field, Modal, Panel } from '../components/ui';

export default function Lobby() {
  const navigate = useNavigate();
  const identity = useStore(s => s.identity);
  const setIdentity = useStore(s => s.setIdentity);
  const showToast = useStore(s => s.showToast);
  const [name, setName] = useState(identity?.name ?? '');
  const [campaigns, setCampaigns] = useState<CampaignSummary[]>([]);
  const [newName, setNewName] = useState('');
  const [loading, setLoading] = useState(true);
  const [pick, setPick] = useState<{ campaign: CampaignSummary; characters: CharacterRecord[] } | null>(null);

  const load = () => api.campaigns().then(setCampaigns).catch(() => showToast('Could not reach the server.', 'error')).finally(() => setLoading(false));
  useEffect(() => { bindSocket(); if (!socket.connected) socket.connect(); void load(); }, []);

  const ensureName = () => {
    const n = name.trim();
    if (!n) { showToast('Enter a display name first.', 'error'); return null; }
    return n;
  };

  const joinAsGm = (c: CampaignSummary) => {
    const n = ensureName(); if (!n) return;
    setIdentity({ name: n, role: 'gm', characterId: null });
    navigate(`/c/${c.id}/table`);
  };

  const joinAsPlayer = async (c: CampaignSummary) => {
    if (!ensureName()) return;
    const data = await api.campaign(c.id);
    setPick({ campaign: c, characters: data.characters });
  };

  const choose = (c: CampaignSummary, characterId: number | null) => {
    const n = ensureName(); if (!n) return;
    setIdentity({ name: n, role: 'player', characterId });
    navigate(characterId ? `/c/${c.id}/characters/${characterId}` : `/c/${c.id}/table`);
  };

  const create = async () => {
    const t = newName.trim();
    if (!t) return;
    const c = await api.createCampaign(t);
    setNewName('');
    setCampaigns(cs => [c, ...cs]);
  };

  return (
    <div className="min-h-full px-5 py-10 md:py-16">
      <div className="max-w-5xl mx-auto grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
        <section className="enter">
          <p className="label mb-3">Local tabletop · D&amp;D 5e SRD</p>
          <h1 className="font-display text-5xl md:text-6xl text-parch leading-[1.02]">Grimoire</h1>
          <p className="mt-5 text-muted leading-relaxed max-w-md">
            A virtual tabletop that lives on your machine. Build characters, run the map, roll in the open or in secret.
            Everything persists in a single local file, and anyone on your network can join from a browser.
          </p>
          <div className="mt-8 panel p-5 space-y-4">
            <Field label="Your name" hint="Shown to the table. Saved on this device.">
              <input className="input text-base" value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Mara" maxLength={40} aria-label="Your name" />
            </Field>
          </div>
        </section>

        <section className="space-y-6 enter" style={{ animationDelay: '80ms' }}>
          <div className="flex items-center justify-between">
            <h2 className="text-xl text-parch">Campaigns</h2>
            <span className="text-xs text-muted">{campaigns.length} saved</span>
          </div>
          {loading && <p className="text-muted text-sm">Loading…</p>}
          {!loading && campaigns.length === 0 && (
            <Empty icon={<Swords size={28} />} title="No campaigns yet">Create one below, then sit down at the table.</Empty>
          )}
          <ul className="space-y-3">
            {campaigns.map(c => (
              <li key={c.id}>
                <Panel className="card-lift p-4 flex flex-wrap items-center gap-3">
                  <div className="flex-1 min-w-[10rem]">
                    <p className="font-display text-lg text-parch">{c.name}</p>
                    <p className="text-xs text-muted">Started {new Date(c.createdAt).toLocaleDateString()}</p>
                  </div>
                  <button className="btn btn-gold btn-sm" onClick={() => joinAsGm(c)}><Crown size={14} /> Run as GM</button>
                  <button className="btn btn-sm" onClick={() => joinAsPlayer(c)}><UserRound size={14} /> Play</button>
                  <button className="btn btn-ghost btn-sm" aria-label={`Delete ${c.name}`} onClick={async () => {
                    if (!confirm(`Delete "${c.name}" and everything in it? This cannot be undone.`)) return;
                    await api.deleteCampaign(c.id); setCampaigns(cs => cs.filter(x => x.id !== c.id));
                  }}><Trash2 size={14} /></button>
                </Panel>
              </li>
            ))}
          </ul>
          <form className="panel p-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); void create(); }}>
            <input className="input flex-1" value={newName} onChange={e => setNewName(e.target.value)} placeholder="New campaign name" aria-label="New campaign name" maxLength={80} />
            <button className="btn btn-gold" type="submit" disabled={!newName.trim()}><Plus size={15} /> Create</button>
          </form>
        </section>
      </div>

      {pick && (
        <Modal title={`Sit down at ${pick.campaign.name}`} onClose={() => setPick(null)}>
          <p className="text-sm text-muted mb-4">Choose the character you play, or sit as an observer.</p>
          <ul className="space-y-2">
            {pick.characters.map(ch => (
              <li key={ch.id}>
                <button className="w-full panel-2 p-3 flex items-center gap-3 text-left card-lift" onClick={() => choose(pick.campaign, ch.id)}>
                  <span className="h-9 w-9 rounded-full bg-panel-3 grid place-items-center text-sm font-display text-gold">{(ch.data.name || '?').slice(0, 1)}</span>
                  <span className="flex-1">
                    <span className="block text-parch">{ch.data.name || 'Unnamed'}</span>
                    <span className="text-xs text-muted">Level {ch.data.level} · played by {ch.owner}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-4 flex flex-wrap gap-2">
            <button className="btn" onClick={() => choose(pick.campaign, null)}>Observe only</button>
            <button className="btn btn-gold" onClick={() => { setPick(null); const c = pick.campaign; setIdentity({ name: name.trim(), role: 'player', characterId: null }); navigate(`/c/${c.id}/characters/new`); }}>
              <Plus size={14} /> Create a character
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
