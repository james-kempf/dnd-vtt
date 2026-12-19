// Right-hand dock: the shared log (rolls + chat) and (GM) the soundboard. Dice live in the floating DiceMenu.
import { useEffect, useRef, useState } from 'react';
import { MessageSquare, Music, ScrollText, Send, Trash2, Upload, Square, Play, Volume2 } from '../ui/icons';
import type { IconComponent } from '../ui/icons';
import { useStore, type DockTab } from '../lib/store';
import Sheet from '../pages/Sheet';
import { live } from '../lib/socket';
import { api } from '../lib/api';
import { Box, Button, buttonClass, Checkbox, Chip, Input, Card, List, Tab, TabList, Row, H2, P, Caption } from '../ui';
import type { ChatEntry } from '../../../shared/types';
import { stopAll } from '../lib/audio';

export default function Dock() {
  const identity = useStore(s => s.identity);
  const isGm = identity?.role === 'gm';
  const tab = useStore(s => s.dockTab);
  const setTab = useStore(s => s.setDockTab);
  const dockSheetId = useStore(s => s.dockSheetId);
  const tabs: { id: DockTab; label: string; icon: IconComponent }[] = [
    { id: 'log', label: 'Log', icon: MessageSquare },
    ...(dockSheetId ? [{ id: 'sheet' as DockTab, label: 'Sheet', icon: ScrollText }] : []),
    ...(isGm ? [{ id: 'sound' as DockTab, label: 'Sound', icon: Music }] : []),
  ];
  return (
    <Box column grow>
      <TabList variant="filled">
        {tabs.map(t => (
          <Tab key={t.id} selected={tab === t.id} onSelect={() => setTab(t.id)}>
            <t.icon size="md" /> {t.label}
          </Tab>
        ))}
      </TabList>
      {tab === 'log' && <LogPane />}
      {tab === 'sound' && isGm && <SoundPane />}
      {tab === 'sheet' && dockSheetId && (
        <Box grow scroll="both" pad="sm"><Sheet charId={dockSheetId} variant="dock" /></Box>
      )}
    </Box>
  );
}

function LogPane() {
  const chat = useStore(s => s.chat);
  const identity = useStore(s => s.identity);
  const [text, setText] = useState('');
  const [whisper, setWhisper] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }); }, [chat.length]);

  const send = () => {
    const t = text.trim();
    if (!t) return;
    live.chat(t, whisper);
    setText('');
  };

  return (
    <Box column grow>
      {/* Box grow adds min-h-0, a no-op on a scroll container (its automatic minimum size is already 0). */}
      <Box grow scroll="both" pad="md" className="space-y-2">
        {chat.length === 0 && <P tone="muted" className="text-center mt-8">The table is quiet. Roll something.</P>}
        {chat.map((e) => <LogItem key={e.id} e={e} mine={e.author === identity?.name} />)}
        <div ref={endRef} />
      </Box>
      <Box as="form" pad="sm" column gap="sm" className="border-t border-line-soft" onSubmit={(ev) => { ev.preventDefault(); send(); }}>
        <Row gap="sm" align="stretch">
          <Input grow placeholder="Say something…" value={text} onChange={e => setText(e.target.value)} maxLength={500} />
          <Button variant="primary" size="sm" type="submit"><Send size="md" /></Button>
        </Row>
        <Checkbox checked={whisper} onChange={e => setWhisper(e.target.checked)}
          label={identity?.role === 'gm' ? 'Whisper to GM only (shared with you)' : 'Private to the GM'} />
      </Box>
    </Box>
  );
}

function LogItem({ e, mine }: { e: ChatEntry; mine: boolean }) {
  if (e.kind === 'message') {
    return (
      <P as="div" className="enter">
        <span className="text-gold-deep font-semibold">{e.author}</span>
        {e.visibility === 'gm' && <span className="ml-1"><Chip tone="muted">private</Chip></span>}
        <P tone="soft" className="break-words">{e.text}</P>
      </P>
    );
  }
  const tone = e.crit ? 'border-gold text-gold' : e.fumble ? 'border-wax-deep text-wax-text' : 'border-line text-parch';
  return (
    <Card surface="inset" className={`p-2.5 enter border-l-2 ${e.crit ? 'border-l-gold' : e.fumble ? 'border-l-enemy' : 'border-l-line'}`}>
      <Row className="text-xs text-muted">
        <Caption as="span" tone={mine ? 'gold' : 'parch'}>{e.author}</Caption>
        {e.label && <Caption as="span" className="truncate">· {e.label}</Caption>}
        {e.visibility === 'gm' && <Chip tone="muted">GM only</Chip>}
        <Caption as="span" numeric className="ml-auto">{e.expression}</Caption>
      </Row>
      <Row align="end" gap="md" className="mt-1">
        <H2 as="span" tone="inherit" numeric className={tone}>{e.total}</H2>
        <Caption as="span" className="break-all">{e.detail}</Caption>
      </Row>
      {(e.crit || e.fumble) && <Caption tone={e.crit ? 'gold' : 'danger'} className="uppercase mt-1 tracking-widest">{e.crit ? 'Critical' : 'Fumble'}</Caption>}
    </Card>
  );
}

function SoundPane() {
  const sounds = useStore(s => s.sounds);
  const campaignId = useStore(s => s.campaign?.id);
  const showToast = useStore(s => s.showToast);
  const [busy, setBusy] = useState(false);
  const [playing, setPlaying] = useState<Record<number, boolean>>({});
  const [volume, setVolume] = useState(0.6);

  const upload = async (file: File) => {
    if (!campaignId) return;
    setBusy(true);
    try {
      const { url } = await api.upload(file);
      // The server's sounds:list broadcast updates the list.
      await live.addSound(file.name.replace(/\.[^.]+$/, ''), url);
    } catch (err) {
      showToast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const cue = (id: number, on: boolean) => {
    live.soundCue({ action: on ? 'play' : 'stop', soundId: id, volume });
    setPlaying(p => ({ ...p, [id]: on }));
  };

  return (
    <Box pad="md" column gap="md" scroll="both" minHeight0>
      <Caption>Tracks play for every connected player. Loops run until stopped.</Caption>
      <label className="flex items-center gap-2 text-xs text-muted">
        <Volume2 size="sm" />
        <input type="range" min={0} max={1} step={0.05} value={volume} onChange={e => setVolume(Number(e.target.value))} className="flex-1 accent-[var(--color-gold)]" />
      </label>
      <List gap="sm">
        {sounds.map(s => (
          <Card as="li" key={s.id} surface="inset" gap="sm" className="flex items-center">
            <P as="span" className="truncate flex-1">{s.name}</P>
            <Button size="sm" onClick={() => cue(s.id, !playing[s.id])}>
              {playing[s.id] ? <Square size="sm" /> : <Play size="sm" />}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => live.deleteSound(s.id).catch(err => showToast((err as Error).message, 'error'))}>
              <Trash2 size="sm" />
            </Button>
          </Card>
        ))}
      </List>
      <Row align="stretch">
        <label className={buttonClass({ grow: true, className: `cursor-pointer ${busy ? 'opacity-50' : ''}` })}>
          <Upload size="md" /> {busy ? 'Uploading…' : 'Add track'}
          <input type="file" accept="audio/*" className="sr-only" disabled={busy}
            onChange={e => { const f = e.target.files?.[0]; if (f) void upload(f); e.target.value = ''; }} />
        </label>
        <Button variant="danger" onClick={() => { live.soundCue({ action: 'stopAll' }); setPlaying({}); stopAll(); }}>Stop all</Button>
      </Row>
    </Box>
  );
}
