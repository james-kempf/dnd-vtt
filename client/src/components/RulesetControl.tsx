// The campaign's ruleset in the panel header. The GM can switch it (with a confirmation that explains what changes);
// players see it read-only. The switch only changes what is offered: existing characters keep their picks.
import { useState } from 'react';
import { useStore } from '../lib/store';
import { live } from '../lib/socket';
import { RULESET_LABEL } from '../lib/ruleset';
import { RULESETS } from '../../../shared/ruleset';
import type { Ruleset } from '../../../shared/types';
import { Button, Chip, Column, Dialog, Row, Segmented, Text } from '../ui';

export default function RulesetControl() {
  const ruleset = useStore(s => s.campaign?.ruleset);
  const isGm = useStore(s => s.identity?.role === 'gm');
  const showToast = useStore(s => s.showToast);
  const [open, setOpen] = useState(false);
  const [next, setNext] = useState<Ruleset>('2024');
  const [busy, setBusy] = useState(false);
  if (!ruleset) return null;

  if (!isGm) return <Chip tone="gold" className="shrink-0" title="This campaign's ruleset (set by the GM)">{RULESET_LABEL[ruleset]}</Chip>;

  const apply = async () => {
    setBusy(true);
    try {
      await live.setRuleset(next);
      showToast(`The campaign now uses ${RULESET_LABEL[next]}.`);
      setOpen(false);
    } catch (e) {
      showToast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button size="sm" variant="ghost" className="shrink-0" aria-haspopup="dialog" aria-label={`Ruleset: ${RULESET_LABEL[ruleset]}. Change ruleset`}
        onClick={() => { setNext(ruleset); setOpen(true); }}>
        {RULESET_LABEL[ruleset]}
      </Button>
      {open && (
        <Dialog title="Campaign ruleset" onClose={() => !busy && setOpen(false)}>
          <Column gap="lg">
            <Segmented label="Ruleset" value={next} onChange={setNext} options={RULESETS.map(r => ({ value: r, label: RULESET_LABEL[r] }))} />
            <Text size="sm" tone="muted" leading="relaxed">
              The ruleset decides what the character builder, level up, spell list, bestiary and homebrew browser offer.
              Existing characters keep every pick they already have; picks from the other ruleset are marked on their sheets.
              Ability scores can change: switching to 2024 drops a race&apos;s fixed ability increases for characters whose
              background gives ability increases. Switching back to 2014 gives those race increases back.
            </Text>
            <Row justify="end" gap="sm">
              <Button onClick={() => setOpen(false)} disabled={busy}>Cancel</Button>
              <Button variant="gold" onClick={apply} disabled={busy || next === ruleset}>
                {busy ? 'Switching…' : next === ruleset ? `Using ${RULESET_LABEL[next]}` : `Switch to ${RULESET_LABEL[next]}`}
              </Button>
            </Row>
          </Column>
        </Dialog>
      )}
    </>
  );
}
