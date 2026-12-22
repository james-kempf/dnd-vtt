// Settings page, reached from the gear at the foot of the workspace rail. Everyone gets the per-device display
// preferences (app colour theme, dice theme), which persist in the store, so they apply at once and survive a reload.
// The GM also gets the campaign section: the campaign's ruleset, switched on the server after a confirmation that
// explains what changes (the switch only changes what is offered: existing characters keep their picks), and which
// tokens' health bars players see (the server strips HP from the tokens it sends them; the GM always sees every bar).
import { useState } from 'react';
import { useStore } from '../lib/store';
import { live } from '../lib/socket';
import { APP_THEMES, type AppThemeId } from '../lib/appTheme';
import { RULESET_LABEL } from '../lib/ruleset';
import { DICE_THEMES, type DiceThemeId } from '../dice3d/themes';
import { RULESETS } from '../../../shared/ruleset';
import type { HpBars, Ruleset } from '../../../shared/types';
import { Card, Checkbox, Column, Dropdown, Field, Page, PageBody, PageHeader, Segmented, H4, P, confirmDialog } from '../ui';

const APP_OPTIONS = (Object.keys(APP_THEMES) as AppThemeId[]).map(id => ({ value: id, label: APP_THEMES[id] }));
const DICE_OPTIONS = (Object.keys(DICE_THEMES) as DiceThemeId[]).map(id => ({ value: id, label: DICE_THEMES[id].label }));
const RULESET_OPTIONS = RULESETS.map(r => ({ value: r, label: RULESET_LABEL[r] }));

export default function Settings() {
  const appTheme = useStore(s => s.appTheme);
  const setAppTheme = useStore(s => s.setAppTheme);
  const diceTheme = useStore(s => s.diceTheme);
  const setDiceTheme = useStore(s => s.setDiceTheme);
  const isGm = useStore(s => s.identity?.role === 'gm');
  const ruleset = useStore(s => s.campaign?.ruleset);
  const hpBars = useStore(s => s.campaign?.hpBars);

  return (
    <Page>
      <PageHeader title="Settings" />
      <PageBody>
        <Column gap="md">
          {isGm && ruleset && hpBars && <CampaignSettings ruleset={ruleset} hpBars={hpBars} />}
          <Card as="section" measure="lg" column gap="md">
            <H4 as="h2">Display</H4>
            <Field label="App theme" hint="Changes the colours on this device only.">
              <Dropdown width="full" value={appTheme} onChange={setAppTheme} options={APP_OPTIONS} />
            </Field>
            <Field label="Dice theme" hint="Only changes the dice on your screen.">
              <Dropdown width="full" value={diceTheme} onChange={setDiceTheme} options={DICE_OPTIONS} />
            </Field>
          </Card>
        </Column>
      </PageBody>
    </Page>
  );
}

const HP_BAR_KINDS: { key: 'pc' | 'npc' | 'monster'; label: string }[] = [
  { key: 'pc', label: 'Player characters' },
  { key: 'npc', label: 'NPCs' },
  { key: 'monster', label: 'Monsters' },
];

/** GM only: the campaign's ruleset and health bars. The controls show the server's values; a ruleset pick is applied
 *  after a confirmation, a health bar toggle at once. */
function CampaignSettings({ ruleset, hpBars }: { ruleset: Ruleset; hpBars: HpBars }) {
  const showToast = useStore(s => s.showToast);
  const [busy, setBusy] = useState(false);

  const choose = async (next: Ruleset) => {
    if (busy || next === ruleset) return;
    const ok = await confirmDialog({
      title: `Switch to ${RULESET_LABEL[next]}?`,
      message: (
        <P tone="muted">
          Existing characters keep every pick they already have; picks from the other ruleset are marked on their sheets.
          Ability scores can change: switching to 2024 drops a race&apos;s fixed ability increases for characters whose
          background gives ability increases. Switching back to 2014 gives those race increases back.
        </P>
      ),
      confirmLabel: `Switch to ${RULESET_LABEL[next]}`,
    });
    if (!ok) return;
    setBusy(true);
    try {
      await live.setRuleset(next);
      showToast(`The campaign now uses ${RULESET_LABEL[next]}.`);
    } catch (e) {
      showToast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const setBars = async (patch: Partial<HpBars>) => {
    try {
      await live.setHpBars({ ...hpBars, ...patch });
    } catch (e) {
      showToast((e as Error).message, 'error');
    }
  };

  return (
    <Card as="section" measure="lg" column gap="md">
      <H4 as="h2">Campaign</H4>
      <Field group label="Ruleset" hint="Decides what the character builder, level up, spell list, bestiary and homebrew browser offer.">
        <Segmented label="Ruleset" value={ruleset} onChange={choose} options={RULESET_OPTIONS} />
      </Field>
      <Field group label="Health bars" hint="Which tokens show a health bar to players. You always see every bar.">
        <Column gap="sm">
          <Checkbox label="Hide all health bars" checked={hpBars.hideAll} onChange={e => setBars({ hideAll: e.target.checked })} />
          {HP_BAR_KINDS.map(k => (
            <Checkbox
              key={k.key} label={k.label} disabled={hpBars.hideAll}
              checked={!hpBars.hideAll && hpBars[k.key]} onChange={e => setBars({ [k.key]: e.target.checked })}
            />
          ))}
        </Column>
      </Field>
    </Card>
  );
}
