// Campaign chrome: a slim icon rail for the workspaces, and one docked right panel. The panel
// header holds the campaign name, live status, players and collapse; below it are the log, dice
// and sound tabs, plus a character sheet when one is opened to the side.
import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { Anvil, ChevronLeft, ChevronRight, House, Layers, Map as MapIcon, Rabbit, ScrollText, Users, Wifi, WifiOff } from '../ui/icons';
import { useStore } from '../lib/store';
import Dock from './Dock';
import { Button, Toast } from '../ui';
import DiceOverlay from './DiceOverlay';
import RulesetControl from './RulesetControl';
export default function Shell() {
  const campaign = useStore(s => s.campaign);
  const identity = useStore(s => s.identity);
  const connected = useStore(s => s.connected);
  const joined = useStore(s => s.joined);
  const presence = useStore(s => s.presence);
  const toast = useStore(s => s.toast);
  const dockTab = useStore(s => s.dockTab);
  const navigate = useNavigate();
  const [dockOpen, setDockOpen] = useState(true);

  const rail = [
    { to: 'table', label: 'Table', icon: MapIcon },
    { to: 'characters', label: 'Characters', icon: Users },
    { to: 'bestiary', label: 'Bestiary', icon: Rabbit },
    { to: 'spells', label: 'Spells', icon: ScrollText },
    { to: 'homebrew', label: 'Homebrew', icon: Anvil },
    ...(identity?.role === 'gm' ? [{ to: 'scenes', label: 'All scenes', icon: Layers }] : []),
    ...(identity?.characterId ? [{ to: `characters/${identity.characterId}`, label: 'My sheet', icon: ScrollText }] : []),
  ];
  const width = !dockOpen ? 'w-12' : dockTab === 'sheet' ? 'w-[500px] max-w-[45vw]' : 'w-[340px]';

  return (
    <div className="h-full flex overflow-hidden">
      <nav className="w-14 shrink-0 border-r border-line-soft bg-ink flex flex-col items-center gap-1 py-2" aria-label="Workspaces">
        <Button variant="ghost" onClick={() => navigate('/')} title="Back to lobby" aria-label="Back to lobby" className="mb-1 h-10 w-10 p-0">
          <House size={18} />
        </Button>
        {rail.map(({ to, label, icon: Icon }) => (
          <NavLink key={to} to={to} title={label} aria-label={label}
            className={({ isActive }) => `grid place-items-center h-10 w-10 rounded-md border transition-colors ${isActive ? 'bg-panel-3 text-gold border-gold-deep' : 'border-transparent text-muted hover:text-gold hover:bg-panel-2'}`}>
            <Icon size={18} />
          </NavLink>
        ))}
      </nav>

      <main className="flex-1 min-w-0 min-h-0 overflow-auto">
        <Outlet />
      </main>

      <aside className={`${width} shrink-0 border-l border-line-soft bg-ink flex flex-col min-h-0 transition-[width] duration-200`} aria-label="Log, dice, sound and sheet">
        <div className="flex items-center gap-2 px-2 py-2 border-b border-line-soft min-w-0">
          {dockOpen && (
            <>
              <span className="font-display text-sm text-parch truncate min-w-0 flex-1" title={identity?.role === 'gm' ? 'Game Master' : identity?.name}>
                {campaign?.name ?? '…'}
              </span>
              <RulesetControl />
              {/* Live only once the server has this tab back in the campaign, not merely when the socket is up. */}
              <span role="status" title={connected && joined ? 'Live' : connected ? 'Connected, rejoining the table…' : 'Reconnecting…'}
                className={`shrink-0 inline-flex items-center text-xs ${connected && joined ? 'text-ally' : 'text-enemy'}`}>
                {connected && joined ? <Wifi size={14} /> : <WifiOff size={14} />}
                <span className="sr-only">{connected && joined ? 'Live' : connected ? 'Rejoining the table' : 'Reconnecting'}</span>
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
          <Button variant="ghost" size="sm" className={dockOpen ? 'shrink-0' : 'shrink-0 mx-auto'} onClick={() => setDockOpen(o => !o)} aria-expanded={dockOpen}
            aria-label={dockOpen ? 'Collapse panel' : 'Expand panel'}>
            {dockOpen ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
          </Button>
        </div>
        {dockOpen && <Dock />}
      </aside>

      <DiceOverlay />
      {toast && <Toast tone={toast.tone}>{toast.text}</Toast>}
    </div>
  );
}
