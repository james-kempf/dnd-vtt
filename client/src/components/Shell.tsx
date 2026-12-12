// Campaign chrome: a slim icon rail for the workspaces, and one docked right panel. The panel
// header holds the campaign name, live status, players and collapse; below it are the log, dice
// and sound tabs, plus a character sheet when one is opened to the side.
import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { BookOpen, ChevronLeft, ChevronRight, House, Map as MapIcon, ScrollText, Users, Wifi, WifiOff } from 'lucide-react';
import { useStore } from '../lib/store';
import Dock from './Dock';
import DiceOverlay from './DiceOverlay';

export default function Shell() {
  const campaign = useStore(s => s.campaign);
  const identity = useStore(s => s.identity);
  const connected = useStore(s => s.connected);
  const presence = useStore(s => s.presence);
  const toast = useStore(s => s.toast);
  const dockTab = useStore(s => s.dockTab);
  const navigate = useNavigate();
  const [dockOpen, setDockOpen] = useState(true);

  const rail = [
    { to: 'table', label: 'Table', icon: MapIcon },
    { to: 'characters', label: 'Characters', icon: Users },
    { to: 'bestiary', label: 'Bestiary', icon: BookOpen },
    ...(identity?.characterId ? [{ to: `characters/${identity.characterId}`, label: 'My sheet', icon: ScrollText }] : []),
  ];
  const width = !dockOpen ? 'w-12' : dockTab === 'sheet' ? 'w-[500px] max-w-[45vw]' : 'w-[340px]';

  return (
    <div className="h-full flex overflow-hidden">
      <nav className="w-14 shrink-0 border-r border-line-soft bg-[#100e0c] flex flex-col items-center gap-1 py-2" aria-label="Workspaces">
        <button onClick={() => navigate('/')} title="Back to lobby" aria-label="Back to lobby"
          className="grid place-items-center h-10 w-10 rounded-lg text-muted hover:text-parch hover:bg-panel-2 mb-1">
          <House size={18} />
        </button>
        {rail.map(({ to, label, icon: Icon }) => (
          <NavLink key={to} to={to} title={label} aria-label={label}
            className={({ isActive }) => `grid place-items-center h-10 w-10 rounded-lg transition-colors ${isActive ? 'bg-panel-3 text-gold' : 'text-muted hover:text-parch hover:bg-panel-2'}`}>
            <Icon size={18} />
          </NavLink>
        ))}
      </nav>

      <main className="flex-1 min-w-0 min-h-0 overflow-auto">
        <Outlet />
      </main>

      <aside className={`${width} shrink-0 border-l border-line-soft bg-[#100e0c] flex flex-col min-h-0 transition-[width] duration-200`} aria-label="Log, dice, sound and sheet">
        <div className="flex items-center gap-2 px-2 py-2 border-b border-line-soft min-w-0">
          {dockOpen && (
            <>
              <span className="font-display text-sm text-parch truncate min-w-0 flex-1" title={identity?.role === 'gm' ? 'Game Master' : identity?.name}>
                {campaign?.name ?? '…'}
              </span>
              <span role="status" title={connected ? 'Live' : 'Reconnecting…'}
                className={`shrink-0 inline-flex items-center text-xs ${connected ? 'text-ally' : 'text-enemy'}`}>
                {connected ? <Wifi size={14} /> : <WifiOff size={14} />}
                <span className="sr-only">{connected ? 'Live' : 'Reconnecting'}</span>
              </span>
              <div className="flex -space-x-1.5 shrink-0" aria-label="Players connected">
                {presence.slice(0, 4).map((p, i) => (
                  <span key={i} title={`${p.name} (${p.role === 'gm' ? 'GM' : 'player'})`}
                    className={`h-6 w-6 rounded-full grid place-items-center text-[10px] font-semibold border ${p.role === 'gm' ? 'bg-gold-deep/40 border-gold text-gold' : 'bg-panel-3 border-line text-parch'}`}>
                    {p.name.slice(0, 2).toUpperCase()}
                  </span>
                ))}
                {presence.length > 4 && <span className="text-xs text-muted pl-2 self-center">+{presence.length - 4}</span>}
              </div>
            </>
          )}
          <button className={`btn btn-ghost btn-sm shrink-0 ${dockOpen ? '' : 'mx-auto'}`} onClick={() => setDockOpen(o => !o)} aria-expanded={dockOpen}
            aria-label={dockOpen ? 'Collapse panel' : 'Expand panel'}>
            {dockOpen ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
          </button>
        </div>
        {dockOpen && <Dock />}
      </aside>

      <DiceOverlay />
      {toast && (
        <div role="alert" className={`fixed bottom-4 left-1/2 -translate-x-1/2 z-[60] panel px-4 py-2.5 text-sm enter ${toast.tone === 'error' ? 'border-[#5a2c28] text-[#f0a197]' : 'text-parch'}`}>
          {toast.text}
        </div>
      )}
    </div>
  );
}
