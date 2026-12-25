// Right-hand dock: the shared log (rolls, chat and entries posted from a sheet), the sheet of the character being played and (GM) the character tokens and the soundboard. Dice live in the floating DiceMenu.
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { ArrowDown, GripVertical, MessageSquare, Music, ScrollText, Send, Trash2, Upload, Square, Play, Users, Volume2 } from '../ui/icons';
import type { IconComponent } from '../ui/icons';
import { useStore, type DockTab } from '../lib/store';
import Sheet from '../pages/Sheet';
import { live } from '../lib/socket';
import { api } from '../lib/api';
import { useDeriveRefs, useRuleset } from '../lib/ruleset';
import { characterDrop, DRAG_TYPE } from '../lib/rules-ui';
import { Avatar, Box, boxClass, Button, buttonClass, Checkbox, Chip, Column, EmptyState, Input, Card, LinkButton, List, Tab, TabList, Row, H2, P, Caption } from '../ui';
import type { ChatEntry } from '../../../shared/types';
import { stopAll } from '../lib/audio';
import { PostedListing } from './Listings';

export default function Dock() {
  const identity = useStore(s => s.identity);
  const isGm = identity?.role === 'gm';
  const chosen = useStore(s => s.dockTab);
  const setTab = useStore(s => s.setDockTab);
  const sheetId = identity?.characterId ?? null;
  const campaignId = useStore(s => s.campaign?.id);
  const panelId = useId();
  const tabs: { id: DockTab; label: string; icon: IconComponent }[] = [
    { id: 'log', label: 'Log', icon: MessageSquare },
    ...(isGm ? [{ id: 'tokens' as DockTab, label: 'Tokens', icon: Users }] : []),
    ...(sheetId ? [{ id: 'sheet' as DockTab, label: 'Sheet', icon: ScrollText }] : []),
    ...(isGm ? [{ id: 'sound' as DockTab, label: 'Sound', icon: Music }] : []),
  ];
  // A tab this viewer does not have (a GM tab, another character's sheet) falls back to the log.
  const tab = tabs.some(t => t.id === chosen) ? chosen : 'log';
  return (
    <Box column grow>
      <TabList variant="filled">
        {tabs.map(t => (
          <Tab key={t.id} panelId={panelId} selected={tab === t.id} onSelect={() => setTab(t.id)}>
            <t.icon size="md" /> {t.label}
          </Tab>
        ))}
      </TabList>
      <Box column grow id={panelId} role="tabpanel" aria-label={tabs.find(t => t.id === tab)!.label}>
        {/* Keyed so another campaign's log starts at its own latest entry. */}
        {tab === 'log' && <LogPane key={campaignId} />}
        {tab === 'tokens' && isGm && <TokensPane />}
        {tab === 'sound' && isGm && <SoundPane />}
        {tab === 'sheet' && sheetId && (
          <Box grow scroll="both" pad="sm"><Sheet charId={sheetId} variant="dock" /></Box>
        )}
      </Box>
    </Box>
  );
}

/** Within this many px of the end, the log counts as showing the latest entry. */
const AT_END_PX = 32;

/**
 * Keeps the log at its latest entry until the viewer scrolls up, then leaves the position alone and counts what arrives.
 * Counting goes by which entries were there at that moment, so the capped list, a fresh snapshot and a roll that joins
 * above newer messages once its dice settle do not upset it.
 */
function useFollowLatest(chat: ChatEntry[]) {
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const lastTop = useRef(0);
  /** While scrolled away: the last entry on screen and how far it sits below the top of the view. */
  const held = useRef<{ el: HTMLElement; offset: number } | null>(null);
  /** Ids of the entries in the log when the viewer scrolled away; null while following. */
  const [seen, setSeen] = useState<ReadonlySet<number> | null>(null);

  const follow = () => { following.current = true; setSeen(null); };
  const atEnd = (el: HTMLElement) => el.scrollHeight - el.clientHeight - el.scrollTop <= AT_END_PX;
  const hold = () => {
    const { scrollTop, clientHeight } = scroller.current!;
    const el = ([...content.current!.children] as HTMLElement[]).reverse().find(c => c.offsetTop < scrollTop + clientHeight);
    held.current = el ? { el, offset: el.offsetTop - scrollTop } : null;
  };
  // Following: go to the end. Scrolled away: keep the held entry still while older ones are trimmed or wrap differently
  // (browser scroll anchoring does not do this reliably here, so it is switched off on the scroller).
  const settle = () => {
    const el = scroller.current;
    if (!el) return;
    if (following.current) el.scrollTop = el.scrollHeight;
    else if (held.current?.el.isConnected) el.scrollTop = held.current.el.offsetTop - held.current.offset;
    lastTop.current = el.scrollTop;
    if (!following.current) hold();
  };

  // New entries. At the cap one leaves as one arrives, so the height may not change and the observer alone is not enough.
  useLayoutEffect(settle, [chat]);
  // Everything else that moves the end: late content, wrapping at a new width, a resized panel, a cleared log.
  useEffect(() => {
    const ro = new ResizeObserver(() => {
      if (scroller.current && atEnd(scroller.current)) follow();
      settle();
    });
    ro.observe(scroller.current!);
    ro.observe(content.current!);
    return () => ro.disconnect();
  }, []);

  const onScroll = () => {
    const el = scroller.current!;
    // Only a move up stops following: the smooth scroll to the end passes through here too.
    const up = el.scrollTop < lastTop.current;
    lastTop.current = el.scrollTop;
    if (atEnd(el)) follow();
    else if (up && following.current) {
      following.current = false;
      setSeen(new Set(chat.map(e => e.id)));
    }
    if (!following.current) hold();
  };
  const toLatest = () => {
    follow();
    const el = scroller.current!;
    el.scrollTo({ top: el.scrollHeight, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };

  return { scroller, content, onScroll, toLatest, unseen: seen ? chat.filter(e => !seen.has(e.id)).length : 0 };
}

function LogPane() {
  const entries = useStore(s => s.chat);
  const heldRolls = useStore(s => s.heldRolls);
  const chat = useMemo(() => entries.filter(e => !heldRolls.includes(e.id)), [entries, heldRolls]);
  const identity = useStore(s => s.identity);
  const [text, setText] = useState('');
  const [whisper, setWhisper] = useState(false);
  const { scroller, content, onScroll, toLatest, unseen } = useFollowLatest(chat);

  const send = () => {
    const t = text.trim();
    if (!t) return;
    live.chat(t, whisper);
    setText('');
    toLatest();
  };

  return (
    <Box column grow>
      <Box column grow className="relative">
        <div ref={scroller} onScroll={onScroll} tabIndex={0} role="region" aria-label="Log"
          className={`${boxClass({ grow: true, scroll: 'both', pad: 'md' })} [overflow-anchor:none] focus-visible:-outline-offset-2`}>
          <div ref={content} className="space-y-2">
            {chat.length === 0 && <P tone="muted" className="text-center mt-8">The table is quiet. Roll something.</P>}
            {chat.map((e) => <LogItem key={e.id} e={e} mine={e.author === identity?.name} />)}
          </div>
        </div>
        <Row justify="center" role="status" className="absolute inset-x-0 bottom-2 pointer-events-none">
          {unseen > 0 && (
            // The button goes away on use, so focus moves to the log rather than being lost.
            <Button size="sm" className="rounded-full pointer-events-auto"
              onClick={() => { scroller.current?.focus({ preventScroll: true }); toLatest(); }}>
              <ArrowDown size="sm" /> {unseen} new {unseen === 1 ? 'message' : 'messages'}
            </Button>
          )}
        </Row>
      </Box>
      <Box as="form" pad="sm" column gap="sm" className="border-t border-line-soft" onSubmit={(ev) => { ev.preventDefault(); send(); }}>
        <Row gap="sm" align="stretch">
          <Input grow placeholder="Say something…" value={text} onChange={e => setText(e.target.value)} maxLength={500} />
          <Button variant="primary" size="sm" type="submit" aria-label="Send"><Send size="md" /></Button>
        </Row>
        <Checkbox checked={whisper} onChange={e => setWhisper(e.target.checked)}
          label={identity?.role === 'gm' ? 'Whisper to GM only (shared with you)' : 'Private to the GM'} />
      </Box>
    </Box>
  );
}

function LogItem({ e, mine }: { e: ChatEntry; mine: boolean }) {
  const ruleset = useRuleset();
  if (e.kind === 'listing') {
    return e.listing ? (
      <Column gap="xs">
        <P as="span" className="text-gold-deep font-semibold">{e.author}</P>
        <PostedListing listing={e.listing} showMastery={ruleset === '2024'} />
      </Column>
    ) : null;
  }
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
    <Card className={`enter border-l-2 ${e.crit ? 'border-l-gold' : e.fumble ? 'border-l-enemy' : 'border-l-line'}`}>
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

/** The campaign's characters, dragged onto the map as tokens. The map is only on the Table, with a scene open. */
function TokensPane() {
  const characters = useStore(s => s.characters);
  const campaignId = useStore(s => s.campaign?.id);
  const scene = useStore(s => s.scene);
  const refs = useDeriveRefs();
  const onTable = /\/table\/?$/.test(useLocation().pathname);
  const mapShown = onTable && !!scene;

  return (
    <Box pad="md" column gap="md" scroll="both" minHeight0>
      {characters.length === 0 ? (
        <EmptyState icon={<Users size="lg" />} title="No characters">Characters made for this campaign appear here, ready to drag onto the map.</EmptyState>
      ) : (
        <>
          <Caption>
            {mapShown ? 'Drag a character onto the map to place its token.'
              : onTable ? 'No scene is on screen. Pick one on the Table to place tokens.'
                : 'Tokens go on the map. Open the Table to place them.'}
          </Caption>
          {!onTable && <LinkButton size="sm" to={`/c/${campaignId}/table`}>Open the Table</LinkButton>}
          <List gap="sm">
            {characters.map(rec => {
              const name = rec.data.name || 'Unnamed';
              return (
                <Card as="li" key={rec.id} interactive={mapShown} draggable={mapShown}
                  className={`flex items-center gap-3 ${mapShown ? 'cursor-grab' : ''}`}
                  onDragStart={mapShown ? (e) => {
                    e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(characterDrop(rec, refs)));
                    e.dataTransfer.effectAllowed = 'copy';
                  } : undefined}>
                  <Avatar src={rec.data.portrait} fallback={name[0]} />
                  <P as="span" className="truncate flex-1" title={name}>{name}</P>
                  {mapShown && <GripVertical size="md" className="shrink-0 text-muted" />}
                </Card>
              );
            })}
          </List>
        </>
      )}
    </Box>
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
        <input type="range" aria-label="Volume" min={0} max={1} step={0.05} value={volume} onChange={e => setVolume(Number(e.target.value))} className="flex-1 accent-[var(--color-gold)]" />
      </label>
      <List gap="sm">
        {sounds.map(s => (
          <Card as="li" key={s.id} gap="sm" className="flex items-center">
            <P as="span" className="truncate flex-1">{s.name}</P>
            <Button size="sm" aria-label={`${playing[s.id] ? 'Stop' : 'Play'} ${s.name}`} onClick={() => cue(s.id, !playing[s.id])}>
              {playing[s.id] ? <Square size="sm" /> : <Play size="sm" />}
            </Button>
            <Button variant="ghost" size="sm" aria-label={`Delete ${s.name}`} onClick={() => live.deleteSound(s.id).catch(err => showToast((err as Error).message, 'error'))}>
              <Trash2 size="sm" />
            </Button>
          </Card>
        ))}
      </List>
      <Row align="stretch">
        <label className={buttonClass({ className: `flex-1 cursor-pointer has-disabled:cursor-not-allowed ${busy ? 'opacity-50' : ''}` })}>
          <Upload size="md" /> {busy ? 'Uploading…' : 'Add track'}
          <input type="file" accept="audio/*" className="sr-only" disabled={busy}
            onChange={e => { const f = e.target.files?.[0]; if (f) void upload(f); e.target.value = ''; }} />
        </label>
        <Button variant="danger" onClick={() => { live.soundCue({ action: 'stopAll' }); setPlaying({}); stopAll(); }}>Stop all</Button>
      </Row>
    </Box>
  );
}
