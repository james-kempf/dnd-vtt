// Right-hand dock: the shared log (rolls + chat), a dice tray, and (GM) the soundboard.
import { useEffect, useRef, useState } from 'react';
import { Dices, MessageSquare, Music, ScrollText, Send, Trash2, Upload, Square, Play, Volume2 } from 'lucide-react';
import { useStore, type DockTab } from '../lib/store';
import Sheet from '../pages/Sheet';
import { live } from '../lib/socket';
import { api } from '../lib/api';
import { Chip } from './ui';
import type { ChatEntry } from '../../../shared/types';
import { stopAll } from '../lib/audio';

type Tab = DockTab;

export default function Dock() {
  const identity = useStore(s => s.identity);
  const isGm = identity?.role === 'gm';
  const tab = useStore(s => s.dockTab);
  const setTab = useStore(s => s.setDockTab);
  const dockSheetId = useStore(s => s.dockSheetId);
  const tabs: { id: Tab; label: string; icon: typeof Dices }[] = [
    { id: 'log', label: 'Log', icon: MessageSquare },
    { id: 'dice', label: 'Dice', icon: Dices },
    ...(dockSheetId ? [{ id: 'sheet' as Tab, label: 'Sheet', icon: ScrollText }] : []),
    ...(isGm ? [{ id: 'sound' as Tab, label: 'Sound', icon: Music }] : []),
  ];
  return (
    <div className="flex flex-col min-h-0 flex-1">
      <div role="tablist" className="flex gap-1 p-2 border-b border-line-soft">
        {tabs.map(t => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
            className={`flex-1 flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-sm transition-colors ${tab === t.id ? 'bg-panel-3 text-gold' : 'text-muted hover:text-parch'}`}>
            <t.icon size={15} /> {t.label}
          </button>
        ))}
      </div>
      {tab === 'log' && <LogPane />}
      {tab === 'dice' && <DicePane />}
      {tab === 'sound' && isGm && <SoundPane />}
      {tab === 'sheet' && dockSheetId && (
        <div className="flex-1 min-h-0 overflow-auto p-2"><Sheet charId={dockSheetId} variant="dock" /></div>
      )}
    </div>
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
    <div className="flex flex-col min-h-0 flex-1">
      <div className="flex-1 overflow-auto p-3 space-y-2" aria-live="polite" aria-label="Log">
        {chat.length === 0 && <p className="text-sm text-muted text-center mt-8">The table is quiet. Roll something.</p>}
        {chat.map((e) => <LogItem key={e.id} e={e} mine={e.author === identity?.name} />)}
        <div ref={endRef} />
      </div>
      <form className="p-2 border-t border-line-soft flex flex-col gap-2" onSubmit={(ev) => { ev.preventDefault(); send(); }}>
        <div className="flex gap-2">
          <input className="input flex-1" placeholder="Say something…" value={text} onChange={e => setText(e.target.value)} aria-label="Message" maxLength={500} />
          <button className="btn btn-gold btn-sm" type="submit" aria-label="Send message"><Send size={15} /></button>
        </div>
        <label className="flex items-center gap-2 text-xs text-muted">
          <input type="checkbox" checked={whisper} onChange={e => setWhisper(e.target.checked)} />
          {identity?.role === 'gm' ? 'Whisper to GM only (shared with you)' : 'Private to the GM'}
        </label>
      </form>
    </div>
  );
}

function LogItem({ e, mine }: { e: ChatEntry; mine: boolean }) {
  if (e.kind === 'message') {
    return (
      <div className="text-sm enter">
        <span className="text-gold-deep font-semibold">{e.author}</span>
        {e.visibility === 'gm' && <span className="ml-1"><Chip tone="muted">private</Chip></span>}
        <p className="text-parch/90 break-words">{e.text}</p>
      </div>
    );
  }
  const tone = e.crit ? 'border-gold text-gold' : e.fumble ? 'border-[#5a2c28] text-[#f0a197]' : 'border-line text-parch';
  return (
    <div className={`panel-2 p-2.5 enter border-l-2 ${e.crit ? 'border-l-gold' : e.fumble ? 'border-l-enemy' : 'border-l-line'}`}>
      <div className="flex items-center gap-2 text-xs text-muted">
        <span className={mine ? 'text-gold' : 'text-parch'}>{e.author}</span>
        {e.label && <span className="truncate">· {e.label}</span>}
        {e.visibility === 'gm' && <Chip tone="muted">GM only</Chip>}
        <span className="ml-auto stat-num">{e.expression}</span>
      </div>
      <div className="flex items-end gap-3 mt-1">
        <span className={`font-display text-2xl stat-num leading-none ${tone}`}>{e.total}</span>
        <span className="text-[11px] text-muted leading-snug break-all">{e.detail}</span>
      </div>
      {(e.crit || e.fumble) && <p className={`text-[11px] mt-1 uppercase tracking-widest ${e.crit ? 'text-gold' : 'text-[#f0a197]'}`}>{e.crit ? 'Critical' : 'Fumble'}</p>}
    </div>
  );
}

const DICE = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20', 'd100'];

function DicePane() {
  const [expr, setExpr] = useState('1d20');
  const [label, setLabel] = useState('');
  const [mode, setMode] = useState<'normal' | 'advantage' | 'disadvantage'>('normal');
  const [whisper, setWhisper] = useState(false);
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
          <button key={d} className="btn btn-sm justify-center font-display" onClick={() => addDie(d)} aria-label={`Add a ${d}`}>{d}</button>
        ))}
        <button className="btn btn-sm text-muted" onClick={() => setExpr('')} aria-label="Clear dice">clear</button>
      </div>
      <label className="flex flex-col gap-1">
        <span className="label">Expression</span>
        <input className="input stat-num" value={expr} onChange={e => setExpr(e.target.value)} onKeyDown={e => e.key === 'Enter' && roll()} placeholder="2d6+3, 4d6kh3, 1d20+5" aria-label="Dice expression" />
      </label>
      <label className="flex flex-col gap-1">
        <span className="label">Label</span>
        <input className="input" value={label} onChange={e => setLabel(e.target.value)} placeholder="Stealth check" aria-label="Roll label" maxLength={60} />
      </label>
      <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#0d0b09] border border-line-soft" role="radiogroup" aria-label="Roll mode">
        {(['normal', 'advantage', 'disadvantage'] as const).map(m => (
          <button key={m} role="radio" aria-checked={mode === m} onClick={() => setMode(m)}
            className={`rounded-md py-1.5 text-xs capitalize transition-colors ${mode === m ? 'bg-panel-3 text-gold' : 'text-muted hover:text-parch'}`}>{m}</button>
        ))}
      </div>
      <label className="flex items-center gap-2 text-xs text-muted">
        <input type="checkbox" checked={whisper} onChange={e => setWhisper(e.target.checked)} /> Blind roll (GM only)
      </label>
      <button className="btn btn-gold" onClick={roll} disabled={!expr.trim()}><Dices size={16} /> Roll</button>
    </div>
  );
}

function SoundPane() {
  const sounds = useStore(s => s.sounds);
  const campaignId = useStore(s => s.campaign?.id);
  const setSounds = useStore(s => s.setSounds);
  const showToast = useStore(s => s.showToast);
  const [busy, setBusy] = useState(false);
  const [playing, setPlaying] = useState<Record<number, boolean>>({});
  const [volume, setVolume] = useState(0.6);

  const upload = async (file: File) => {
    if (!campaignId) return;
    setBusy(true);
    try {
      const { url } = await api.upload(file);
      const s = await api.addSound(campaignId, file.name.replace(/\.[^.]+$/, ''), url);
      setSounds([...sounds, s]);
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
    <div className="p-3 flex flex-col gap-3 overflow-auto min-h-0">
      <p className="text-xs text-muted leading-relaxed">Tracks play for every connected player. Loops run until stopped.</p>
      <label className="flex items-center gap-2 text-xs text-muted">
        <Volume2 size={14} />
        <input type="range" min={0} max={1} step={0.05} value={volume} onChange={e => setVolume(Number(e.target.value))} className="flex-1 accent-[var(--color-gold)]" aria-label="Track volume" />
      </label>
      <ul className="space-y-2">
        {sounds.map(s => (
          <li key={s.id} className="panel-2 p-2 flex items-center gap-2">
            <span className="flex-1 truncate text-sm">{s.name}</span>
            <button className="btn btn-sm" onClick={() => cue(s.id, !playing[s.id])} aria-label={`${playing[s.id] ? 'Stop' : 'Play'} ${s.name}`}>
              {playing[s.id] ? <Square size={13} /> : <Play size={13} />}
            </button>
            <button className="btn btn-ghost btn-sm" aria-label={`Delete ${s.name}`} onClick={async () => { if (campaignId) { await api.deleteSound(campaignId, s.id); setSounds(sounds.filter(x => x.id !== s.id)); } }}>
              <Trash2 size={13} />
            </button>
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        <label className={`btn flex-1 cursor-pointer ${busy ? 'opacity-50' : ''}`}>
          <Upload size={15} /> {busy ? 'Uploading…' : 'Add track'}
          <input type="file" accept="audio/*" className="sr-only" disabled={busy}
            onChange={e => { const f = e.target.files?.[0]; if (f) void upload(f); e.target.value = ''; }} />
        </label>
        <button className="btn btn-danger" onClick={() => { live.soundCue({ action: 'stopAll' }); setPlaying({}); stopAll(); }}>Stop all</button>
      </div>
    </div>
  );
}
