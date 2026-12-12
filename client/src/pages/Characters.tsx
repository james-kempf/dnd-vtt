// Roster: every character in the campaign. Cards drag onto the map (GM) and open the sheet.
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AppWindow, Heart, Plus, PanelRight, ScrollText, Shield, Trash2, GripVertical, Map as MapIcon } from 'lucide-react';
import { popOutSheet } from '../lib/windows';
import { useStore } from '../lib/store';
import { api } from '../lib/api';
import { live } from '../lib/socket';
import { PageHeader, Empty, Chip } from '../components/ui';
import { deriveCharacter } from '../../../shared/character';
import { characterDrop, DRAG_TYPE } from '../lib/rules-ui';
import type { CharacterRecord } from '../../../shared/types';

export default function Characters() {
  const { campaignId } = useParams();
  const cid = Number(campaignId);
  const identity = useStore(s => s.identity)!;
  const characters = useStore(s => s.characters);
  const refs = useStore(s => s.refs);
  const scene = useStore(s => s.scene);
  const gm = identity.role === 'gm';
  const navigate = useNavigate();
  const showToast = useStore(s => s.showToast);
  const setCharacters = useStore(s => s.setCharacters);
  const openSheetInDock = useStore(s => s.openSheetInDock);

  const placeOnMap = (rec: CharacterRecord) => {
    if (!scene) return showToast('Open a scene on the Table first.', 'error');
    const d = characterDrop(rec, refs);
    live.upsertToken(scene.id, {
      id: '', kind: 'pc', name: d.name, x: scene.mapWidth / 2 - 35, y: scene.mapHeight / 2 - 35, size: 1,
      faction: 'ally', hp: d.hp, maxHp: d.maxHp, conditions: [], portrait: d.portrait, refId: d.refId, hidden: false, layer: 'token',
    });
    showToast(`${d.name} placed on the map.`);
  };

  return (
    <div className="p-5 md:p-8 max-w-6xl mx-auto">
      <PageHeader kicker="Roster" title="Characters" actions={
        <button className="btn btn-gold" onClick={() => navigate(`/c/${cid}/characters/new`)}><Plus size={15} /> New character</button>
      } />
      {characters.length === 0 && (
        <Empty icon={<ScrollText size={28} />} title="No characters yet">Build the first one with the step-by-step creator.</Empty>
      )}
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {characters.map(rec => {
          const d = refs ? deriveCharacter(rec.data, refs) : null;
          const mine = identity.characterId === rec.id || rec.owner === identity.name;
          const drop = characterDrop(rec, refs);
          return (
            <li key={rec.id}>
              <article className="panel card-lift p-4 h-full flex flex-col gap-3 enter"
                draggable={gm}
                onDragStart={(e) => { e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(drop)); e.dataTransfer.effectAllowed = 'copy'; }}>
                <div className="flex items-start gap-3">
                  <div className="h-14 w-14 rounded-full overflow-hidden border border-gold-deep bg-panel-3 grid place-items-center shrink-0">
                    {rec.data.portrait ? <img src={rec.data.portrait} alt="" className="h-full w-full object-cover" /> : <span className="font-display text-xl text-gold">{(rec.data.name || '?')[0]}</span>}
                  </div>
                  <div className="min-w-0 flex-1">
                    <h2 className="font-display text-lg text-parch truncate">{rec.data.name || 'Unnamed'}</h2>
                    <p className="text-xs text-muted truncate capitalize">{rec.data.race} {rec.data.className} · level {rec.data.level}</p>
                    <p className="text-xs text-muted mt-0.5">Played by {rec.owner}</p>
                  </div>
                  {gm && <GripVertical size={16} className="text-muted shrink-0" aria-label="Drag onto the map" />}
                </div>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <Stat label="HP" value={`${rec.data.hpCurrent}${d ? ` / ${d.maxHp}` : ''}`} icon={<Heart size={12} />} />
                  <Stat label="AC" value={d ? `${d.ac}` : '–'} icon={<Shield size={12} />} />
                  <Stat label="Init" value={d ? (d.initiative >= 0 ? `+${d.initiative}` : `${d.initiative}`) : '–'} />
                </div>
                <div className="mt-auto flex flex-wrap gap-2">
                  <Link className="btn btn-sm flex-1" to={`/c/${cid}/characters/${rec.id}`}><ScrollText size={14} /> {mine ? 'Open sheet' : 'View sheet'}</Link>
                  <button className="btn btn-sm" aria-label={`Open ${rec.data.name || 'character'} to the side`} title="Open to the side" onClick={() => openSheetInDock(rec.id)}><PanelRight size={14} /></button>
                  <button className="btn btn-sm" aria-label={`Pop out ${rec.data.name || 'character'}'s sheet`} title="Pop out" onClick={() => popOutSheet(cid, rec.id)}><AppWindow size={14} /></button>
                  {gm && <button className="btn btn-sm" onClick={() => placeOnMap(rec)}><MapIcon size={14} /> Place</button>}
                  {(gm || mine) && (
                    <button className="btn btn-ghost btn-sm" aria-label={`Delete ${rec.data.name}`} onClick={async () => {
                      if (!confirm(`Delete ${rec.data.name || 'this character'}? Their tokens stay on the map.`)) return;
                      await api.deleteCharacter(cid, rec.id);
                      setCharacters(characters.filter(c => c.id !== rec.id));
                    }}><Trash2 size={14} /></button>
                  )}
                </div>
                {gm && <Chip tone="muted">drag to the map</Chip>}
              </article>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Stat({ label, value, icon }: { label: string; value: string; icon?: React.ReactNode }) {
  return (
    <div className="panel-2 py-2">
      <p className="label flex items-center justify-center gap-1">{icon}{label}</p>
      <p className="font-display text-lg text-parch stat-num">{value}</p>
    </div>
  );
}
