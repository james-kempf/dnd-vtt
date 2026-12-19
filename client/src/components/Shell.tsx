// Campaign chrome: a slim icon rail for the workspaces (settings pinned at its foot), and one docked right panel. The panel
// header holds the campaign name, live status, players and collapse; below it are the log and sound
// tabs, plus a character sheet when one is opened to the side. The dice tray floats at the bottom left.
import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { Anvil, ChevronLeft, ChevronRight, House, Layers, Map as MapIcon, Rabbit, ScrollText, Settings, Users, Wifi, WifiOff } from '../ui/icons';
import { useStore } from '../lib/store';
import Dock from './Dock';
import { Box, Button, Column, Row, Text, Toast } from '../ui';
import DiceOverlay from './DiceOverlay';
import DiceMenu from './DiceMenu';
import RulesetControl from './RulesetControl';
const railLink = ({ isActive }: { isActive: boolean }) =>
  `grid place-items-center h-10 w-10 rounded-md border transition-colors ${isActive ? 'bg-panel-3 text-gold border-gold-deep' : 'border-transparent text-muted hover:text-gold hover:bg-panel-2'}`;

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
    <Row gap="none" align="stretch" className="h-full overflow-hidden">
      <Column as="nav" align="center" gap="xs" className="w-14 shrink-0 border-r border-line-soft bg-ink py-2" aria-label="Workspaces">
        <Button variant="ghost" onClick={() => navigate('/')} title="Back to lobby" aria-label="Back to lobby" icon className="mb-1">
          <House size="md" />
        </Button>
        {rail.map(({ to, label, icon: Icon }) => (
          <NavLink key={to} to={to} title={label} aria-label={label}
            className={railLink}>
            <Icon size="md" />
          </NavLink>
        ))}
        <div className="settings-dock">
          <NavLink to="settings" title="Settings" aria-label="Settings" className={railLink}>
            <Settings size="md" />
          </NavLink>
        </div>
      </Column>

      {/* The dice tray anchors to this frame, not the scrolling main, so it stays put while pages scroll. */}
      <Box grow minWidth0 relative column>
        <Box as="main" grow minWidth0 scroll="both">
          <Outlet />
        </Box>
        <DiceMenu />
      </Box>

      <Box as="aside" column minHeight0 className={`${width} shrink-0 border-l border-line-soft bg-ink transition-[width] duration-200`} aria-label="Log, sound and sheet">
        <Row className="px-2 py-2 border-b border-line-soft min-w-0">
          {dockOpen && (
            <>
              <Text as="span" font="display" size="sm" tone="parch" truncate className="min-w-0 flex-1" title={identity?.role === 'gm' ? 'Game Master' : identity?.name}>
                {campaign?.name ?? '…'}
              </Text>
              <RulesetControl />
              {/* Live only once the server has this tab back in the campaign, not merely when the socket is up. */}
              <Text as="span" role="status" title={connected && joined ? 'Live' : connected ? 'Connected, rejoining the table…' : 'Reconnecting…'}
                size="xs" tone={connected && joined ? 'ally' : 'enemy'} className="shrink-0 inline-flex items-center">
                {connected && joined ? <Wifi size="sm" /> : <WifiOff size="sm" />}
                <span className="sr-only">{connected && joined ? 'Live' : connected ? 'Rejoining the table' : 'Reconnecting'}</span>
              </Text>
              <Row gap="none" align="stretch" className="-space-x-1.5 shrink-0" aria-label="Players connected">
                {presence.slice(0, 4).map((p, i) => (
                  <span key={i} title={`${p.name} (${p.role === 'gm' ? 'GM' : 'player'})`}
                    className={`h-6 w-6 rounded-full grid place-items-center text-[10px] font-semibold border ${p.role === 'gm' ? 'bg-gold-deep/40 border-gold text-gold' : 'bg-panel-3 border-line text-parch'}`}>
                    {p.name.slice(0, 2).toUpperCase()}
                  </span>
                ))}
                {presence.length > 4 && <Text as="span" size="xs" tone="muted" className="pl-2 self-center">+{presence.length - 4}</Text>}
              </Row>
            </>
          )}
          <Button variant="ghost" size="sm" className={dockOpen ? 'shrink-0' : 'shrink-0 mx-auto'} onClick={() => setDockOpen(o => !o)} aria-expanded={dockOpen}
            aria-label={dockOpen ? 'Collapse panel' : 'Expand panel'}>
            {dockOpen ? <ChevronRight size="md" /> : <ChevronLeft size="md" />}
          </Button>
        </Row>
        {dockOpen && <Dock />}
      </Box>

      <DiceOverlay />
      {toast && <Toast tone={toast.tone}>{toast.text}</Toast>}
    </Row>
  );
}
