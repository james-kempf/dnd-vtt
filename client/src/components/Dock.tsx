// Right-hand dock: the shared log (rolls + chat), a dice tray, and (GM) the soundboard.
import { useEffect, useRef, useState } from 'react';
import { Dices, MessageSquare, Music, ScrollText, Send, Trash2, Upload, Square, Play, Volume2 } from '../ui/icons';
import type { IconComponent } from '../ui/icons';
import { useStore, type DockTab } from '../lib/store';
import Sheet from '../pages/Sheet';
import { live } from '../lib/socket';
import { api } from '../lib/api';
import { Box, Button, buttonClass, Checkbox, Chip, Input, Card, List, Tab, TabList, Row, Text } from '../ui';
import type { ChatEntry } from '../../../shared/types';
import { stopAll } from '../lib/audio';
import { DICE_THEMES, type DiceThemeId } from '../dice3d/themes';

export default function Dock() {
  const identity = useStore(s => s.identity);
  const isGm = identity?.role === 'gm';
  const tab = useStore(s => s.dockTab);
  const setTab = useStore(s => s.setDockTab);
  const dockSheetId = useStore(s => s.dockSheetId);
  const tabs: { id: DockTab; label: string; icon: IconComponent }[] = [
    { id: 'log', label: 'Log', icon: MessageSquare },
    { id: 'dice', label: 'Dice', icon: Dices },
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
      {tab === 'dice' && <DicePane />}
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
      <Box grow scroll="both" pad="md" className="space-y-2" aria-live="polite" aria-label="Log">
        {chat.length === 0 && <Text size="sm" tone="muted" center mt="2xl">The table is quiet. Roll something.</Text>}
        {chat.map((e) => <LogItem key={e.id} e={e} mine={e.author === identity?.name} />)}
        <div ref={endRef} />
      </Box>
      <Box as="form" pad="sm" column gap="sm" className="border-t border-line-soft" onSubmit={(ev) => { ev.preventDefault(); send(); }}>
        <Row gap="sm" align="stretch">
          <Input grow placeholder="Say something…" value={text} onChange={e => setText(e.target.value)} aria-label="Message" maxLength={500} />
          <Button variant="primary" size="sm" type="submit" aria-label="Send message"><Send size="md" /></Button>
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
      <Text as="div" size="sm" className="enter">
        <span className="text-gold-deep font-semibold">{e.author}</span>
        {e.visibility === 'gm' && <span className="ml-1"><Chip tone="muted">private</Chip></span>}
        <Text tone="soft" className="break-words">{e.text}</Text>
      </Text>
    );
  }
  const tone = e.crit ? 'border-gold text-gold' : e.fumble ? 'border-wax-deep text-wax-text' : 'border-line text-parch';
  return (
    <Card surface="inset" className={`p-2.5 enter border-l-2 ${e.crit ? 'border-l-gold' : e.fumble ? 'border-l-enemy' : 'border-l-line'}`}>
      <Row className="text-xs text-muted">
        <Text as="span" tone={mine ? 'gold' : 'parch'}>{e.author}</Text>
        {e.label && <Text as="span" truncate>· {e.label}</Text>}
        {e.visibility === 'gm' && <Chip tone="muted">GM only</Chip>}
        <Text as="span" numeric className="ml-auto">{e.expression}</Text>
      </Row>
      <Row align="end" gap="md" className="mt-1">
        <Text as="span" font="display" size="2xl" numeric leading="none" className={tone}>{e.total}</Text>
        <Text as="span" size="tiny" tone="muted" leading="snug" className="break-all">{e.detail}</Text>
      </Row>
      {(e.crit || e.fumble) && <Text size="tiny" mt="xs" uppercase className={`tracking-widest ${e.crit ? 'text-gold' : 'text-wax-text'}`}>{e.crit ? 'Critical' : 'Fumble'}</Text>}
    </Card>
  );
}

const DICE = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20', 'd100'];
const THEME_OPTIONS = (Object.keys(DICE_THEMES) as DiceThemeId[]).map(id => ({ value: id, label: DICE_THEMES[id].label }));

function DicePane() {
  const [expr, setExpr] = useState('1d20');
  const [label, setLabel] = useState('');
  const [mode, setMode] = useState<'normal' | 'advantage' | 'disadvantage'>('normal');
  const [whisper, setWhisper] = useState(false);
  const diceTheme = useStore(s => s.diceTheme);
  const setDiceTheme = useStore(s => s.setDiceTheme);
  const roll = () => {
    const e = expr.trim();
    if (!e) return;
    live.roll({ expression: e, label: label.trim(), mode, whisper });
  };
  const addDie = (d: string) => {
    // Pressing a die adds one of that die to the expression (a "1d20" becomes "2d20" after two presses).
    setExpr(prev => {
      const cur = prev.trim();
      const sameDie = cur.match(new RegExp(`^(\\d*)${d}$`));
      if (sameDie) return `${Number(sameDie[1] || 1) + 1}${d}`;
      if (!cur || cur === '0') return `1${d}`;
      return `${cur}+1${d}`;
    });
  };
  return (
    <div className="p-3 flex flex-col gap-3 overflow-auto">
      <div className="grid grid-cols-4 gap-1.5">
        {DICE.map(d => (
          <Button key={d} size="sm" className="justify-center font-display" onClick={() => addDie(d)} aria-label={`Add a ${d}`}>{d}</Button>
        ))}
        <Button size="sm" className="text-muted" onClick={() => setExpr('')} aria-label="Clear dice">clear</Button>
      </div>
      <Field label="Expression">
        <Input numeric value={expr} onChange={e => setExpr(e.target.value)} onKeyDown={e => e.key === 'Enter' && roll()} placeholder="2d6+3, 4d6kh3, 1d20+5" aria-label="Dice expression" />
      </Field>
      <Field label="Label">
        <Input value={label} onChange={e => setLabel(e.target.value)} placeholder="Stealth check" aria-label="Roll label" maxLength={60} />
      </Field>
      <Segmented label="Roll mode" value={mode} onChange={setMode} options={[
        { value: 'normal', label: 'Normal' },
        { value: 'advantage', label: 'Advantage' },
        { value: 'disadvantage', label: 'Disadvantage' },
      ]} />
      <Checkbox label="Blind roll (GM only)" checked={whisper} onChange={e => setWhisper(e.target.checked)} />
      <Button variant="gold" onClick={roll} disabled={!expr.trim()}><Dices size={16} /> Roll</Button>
      <Field label="Dice theme" hint="Only changes the dice on your screen." className="border-t border-line-soft pt-3">
        <Dropdown width="full" value={diceTheme} onChange={setDiceTheme} options={THEME_OPTIONS} />
      </Field>
    </div>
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
      <Text size="xs" tone="muted" leading="relaxed">Tracks play for every connected player. Loops run until stopped.</Text>
      <label className="flex items-center gap-2 text-xs text-muted">
        <Volume2 size="sm" />
        <input type="range" min={0} max={1} step={0.05} value={volume} onChange={e => setVolume(Number(e.target.value))} className="flex-1 accent-[var(--color-gold)]" aria-label="Track volume" />
      </label>
      <List gap="sm">
        {sounds.map(s => (
          <Card as="li" key={s.id} surface="inset" gap="sm" className="flex items-center">
            <Text as="span" truncate size="sm" className="flex-1">{s.name}</Text>
            <Button size="sm" onClick={() => cue(s.id, !playing[s.id])} aria-label={`${playing[s.id] ? 'Stop' : 'Play'} ${s.name}`}>
              {playing[s.id] ? <Square size="sm" /> : <Play size="sm" />}
            </Button>
            <Button variant="ghost" size="sm" aria-label={`Delete ${s.name}`} onClick={() => live.deleteSound(s.id).catch(err => showToast((err as Error).message, 'error'))}>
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
