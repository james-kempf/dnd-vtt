// Campaign chrome: a slim icon rail for the workspaces (settings pinned at its foot), and one docked right panel. The panel
// header holds the campaign name, live status, players and collapse; below it are the log and the
// GM's tokens and sound tabs, plus the sheet of the character being played. The dice tray floats at the bottom left.
import { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Anvil, BookOpen, ChevronLeft, ChevronRight, House, Layers, Map as MapIcon, Rabbit, ScrollText, Settings, Sword, Users, Wifi, WifiOff } from '../ui/icons';
import { useStore } from '../lib/store';
import Dock from './Dock';
import { Box, Button, Column, Row, H4, Caption } from '../ui';
import DiceOverlay from './DiceOverlay';
import DiceMenu from './DiceMenu';
const railLink = ({ isActive }: { isActive: boolean }) =>
  `grid place-items-center h-10 w-10 rounded-md border transition-colors ${isActive ? 'bg-panel-3 text-gold border-gold-deep' : 'border-transparent text-muted hover:text-gold hover:bg-panel-2'}`;

export default function Shell() {
  const campaign = useStore(s => s.campaign);
  const identity = useStore(s => s.identity);
  const connected = useStore(s => s.connected);
  const joined = useStore(s => s.joined);
  const presence = useStore(s => s.presence);
  const dockTab = useStore(s => s.dockTab);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [dockOpen, setDockOpen] = useState(true);

  // My sheet sits directly under Characters. Its route is under characters/, so Characters stands down while my own
  // sheet is open; it stays lit for the roster, the builder and anyone else's sheet.
  const mySheet = identity?.characterId ? `characters/${identity.characterId}` : null;
  const onMySheet = !!mySheet && /\/characters\/(\d+)\/?$/.exec(pathname)?.[1] === String(identity!.characterId);
  const rail: { to: string; label: string; icon: typeof Users; active?: boolean }[] = [
    { to: 'table', label: 'Table', icon: MapIcon },
    { to: 'characters', label: 'Characters', icon: Users, active: onMySheet ? false : undefined },
    ...(mySheet ? [{ to: mySheet, label: 'My sheet', icon: ScrollText }] : []),
    { to: 'bestiary', label: 'Bestiary', icon: Rabbit },
    { to: 'spells', label: 'Spells', icon: BookOpen },
    { to: 'items', label: 'Items', icon: Sword },
    { to: 'homebrew', label: 'Homebrew', icon: Anvil },
    ...(identity?.role === 'gm' ? [{ to: 'scenes', label: 'All scenes', icon: Layers }] : []),
  ];
  const width = !dockOpen ? 'w-12' : dockTab === 'sheet' ? 'w-[500px] max-w-[45vw]' : 'w-[340px]';

  return (
    <Row gap="none" align="stretch" className="h-full overflow-hidden">
      <Column as="nav" align="center" gap="xs" className="w-14 shrink-0 border-r border-line-soft bg-ink py-2">
        <Button variant="ghost" onClick={() => navigate('/')} title="Back to lobby" icon className="mb-1">
          <House size="md" />
        </Button>
        {rail.map(({ to, label, icon: Icon, active }) => (
          <NavLink key={to} to={to} title={label} aria-current={active === false ? 'false' : 'page'}
            className={({ isActive }) => railLink({ isActive: active ?? isActive })}>
            <Icon size="md" />
          </NavLink>
        ))}
        <div className="settings-dock">
          <NavLink to="settings" title="Settings" className={railLink}>
            <Settings size="md" />
          </NavLink>
        </div>
      </Column>

      {/* The dice tray anchors to this frame, not the scrolling main, so it stays put while pages scroll.
          --dice-clear is the room its button takes above a page's own bottom padding (`.dice-dock`); Page and Catalogue leave it. */}
      <Box grow minWidth0 column className="relative [--dice-clear:4.5rem]">
        <Box as="main" grow minWidth0 scroll="both">
          <Outlet />
        </Box>
        <DiceMenu />
      </Box>

      <Box as="aside" column minHeight0 className={`${width} shrink-0 border-l border-line-soft bg-ink transition-[width] duration-200`}>
        <Row className="px-2 py-2 border-b border-line-soft min-w-0">
          {dockOpen && (
            <>
              <H4 as="span" className="truncate min-w-0 flex-1" title={identity?.role === 'gm' ? 'Game Master' : identity?.name}>
                {campaign?.name ?? '…'}
              </H4>
              {/* Live only once the server has this tab back in the campaign, not merely when the socket is up. */}
              <Caption as="span" tone={connected && joined ? 'ally' : 'enemy'} title={connected && joined ? 'Live' : connected ? 'Connected, rejoining the table…' : 'Reconnecting…'} className="shrink-0 inline-flex items-center">
                {connected && joined ? <Wifi size="sm" /> : <WifiOff size="sm" />}
                <span className="sr-only">{connected && joined ? 'Live' : connected ? 'Rejoining the table' : 'Reconnecting'}</span>
              </Caption>
              <Row gap="none" align="stretch" className="-space-x-1.5 shrink-0">
                {presence.slice(0, 4).map((p, i) => (
                  <span key={i} title={`${p.name} (${p.role === 'gm' ? 'GM' : 'player'})`}
                    className={`h-6 w-6 rounded-full grid place-items-center text-[10px] font-semibold border ${p.role === 'gm' ? 'bg-gold-deep/40 border-gold text-gold' : 'bg-panel-3 border-line text-parch'}`}>
                    {p.name.slice(0, 2).toUpperCase()}
                  </span>
                ))}
                {presence.length > 4 && <Caption as="span" className="pl-2 self-center">+{presence.length - 4}</Caption>}
              </Row>
            </>
          )}
          <Button variant="ghost" size="sm" className={dockOpen ? 'shrink-0' : 'shrink-0 mx-auto'} aria-label="Side panel" aria-expanded={dockOpen} onClick={() => setDockOpen(o => !o)}>
            {dockOpen ? <ChevronRight size="md" /> : <ChevronLeft size="md" />}
          </Button>
        </Row>
        {dockOpen && <Dock />}
      </Box>

      <DiceOverlay />
    </Row>
  );
}
