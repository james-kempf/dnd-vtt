// GM: award (or remove) XP for several characters at once over xp:award. The server floors each character at its
// level's threshold, so a removal can apply less than asked; those characters are named before the dialog closes.
import { useId, useState, type FormEvent } from 'react';
import { useStore } from '../lib/store';
import { live } from '../lib/socket';
import { XP_AWARD_MAX, XP_AWARD_MAX_IDS } from '../../../shared/rules';
import { Button, Checkbox, Column, Dialog, Field, Input, List, ListItem, Row, P, Caption } from '../ui';

const fmt = (n: number) => n.toLocaleString();
const signed = (n: number) => `${n > 0 ? '+' : ''}${fmt(n)}`;

/** Null when the text is a usable amount, else why not. Empty text has no message: the button is just disabled. */
function amountProblem(raw: string): string | null {
  const t = raw.trim();
  if (!t) return '';
  if (!/^-?\d+$/.test(t) || Number(t) === 0) return 'Enter a whole number other than 0.';
  if (Math.abs(Number(t)) > XP_AWARD_MAX) return `Enter an amount between -${fmt(XP_AWARD_MAX)} and ${fmt(XP_AWARD_MAX)}.`;
  return null;
}

export function XpAwardDialog({ onClose }: { onClose: () => void }) {
  const characters = useStore(s => s.characters);
  const showToast = useStore(s => s.showToast);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [amount, setAmount] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [clamped, setClamped] = useState<{ name: string; delta: number }[] | null>(null);
  const errorId = useId();
  const amountHintId = useId();

  // Characters deleted while the dialog is open drop out of the selection.
  const ids = characters.filter(c => picked.has(c.id)).map(c => c.id);
  const allPicked = characters.length > 0 && ids.length === characters.length;
  const problem = amountProblem(amount);
  const tooMany = ids.length > XP_AWARD_MAX_IDS;
  const canSubmit = ids.length > 0 && !tooMany && problem === null && !busy;
  const nameOf = (id: number) => characters.find(c => c.id === id)?.data.name || 'Unnamed character';

  const toggle = (id: number) => {
    setError(null);
    setPicked(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    const n = Number(amount.trim());
    setBusy(true);
    setError(null);
    try {
      const applied = await live.awardXp(ids, n);
      const short = applied.filter(a => a.delta !== n).map(a => ({ name: nameOf(a.id), delta: a.delta }));
      showToast(`${n > 0 ? 'Awarded' : 'Removed'} ${fmt(Math.abs(n))} XP ${n > 0 ? 'to' : 'from'} ${ids.length === 1 ? nameOf(ids[0]) : `${ids.length} characters`}.`);
      if (short.length) setClamped(short);
      else onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The server refused that.');
    } finally {
      setBusy(false);
    }
  };

  if (clamped) {
    return (
      <Dialog title="XP awarded" onClose={onClose}>
        <Column gap="lg">
          <P tone="soft">XP never drops below the start of a character's level, so these characters changed by less:</P>
          <List gap="xs" size="sm">
            {clamped.map((c, i) => (
              <ListItem key={i}><P as="span" tone="parch">{c.name}</P>: <P as="span" numeric>{signed(c.delta)} XP</P></ListItem>
            ))}
          </List>
          <Row justify="end"><Button variant="primary" onClick={onClose}>Done</Button></Row>
        </Column>
      </Dialog>
    );
  }

  return (
    <Dialog title="Award XP" onClose={onClose}>
      <Column as="form" gap="lg" onSubmit={submit}>
        {characters.length === 0 ? (
          <P tone="muted">No characters in this campaign yet. Players create them from the roster.</P>
        ) : (
          <Column gap="sm">
            <Checkbox label="Select all" checked={allPicked} indeterminate={ids.length > 0 && !allPicked}
              onChange={() => { setError(null); setPicked(allPicked ? new Set() : new Set(characters.map(c => c.id))); }} />
            <Column gap="xs" className="max-h-64 overflow-auto border-t border-line-soft pt-2">
              {characters.map(c => (
                <Checkbox key={c.id} checked={picked.has(c.id)} onChange={() => toggle(c.id)}
                  label={<>
                    <Caption as="span" tone="parch">{c.data.name || 'Unnamed character'}</Caption>
                    {` · ${c.owner} · level ${c.data.level} · ${fmt(c.data.xp)} XP`}
                  </>} />
              ))}
            </Column>
            {tooMany && <Caption tone="enemy">Choose at most {XP_AWARD_MAX_IDS} characters at a time.</Caption>}
          </Column>
        )}
        <Column gap="xs">
          <Field label="XP amount" hint="Use a negative number to remove XP.">
            <Input numeric width="32" inputMode="numeric" value={amount} placeholder="e.g. 300"
              onChange={e => { setAmount(e.target.value); setError(null); }}
 />
          </Field>
          {problem && <Caption tone="enemy" id={amountHintId}>{problem}</Caption>}
        </Column>
        {error && <Caption tone="danger" id={errorId}>{error}</Caption>}
        <Row justify="end">
          <Button type="button" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!canSubmit}>{busy ? 'Awarding…' : 'Award XP'}</Button>
        </Row>
      </Column>
    </Dialog>
  );
}
