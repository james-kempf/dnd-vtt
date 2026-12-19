// Settings page, reached from the gear at the foot of the workspace rail: per-device display preferences
// (app colour theme, dice theme). Both persist in the store, so they apply at once and survive a reload.
import { useStore } from '../lib/store';
import { APP_THEMES, type AppThemeId } from '../lib/appTheme';
import { DICE_THEMES, type DiceThemeId } from '../dice3d/themes';
import { Card, Dropdown, Field, Heading, Page, PageBody, PageHeader } from '../ui';

const APP_OPTIONS = (Object.keys(APP_THEMES) as AppThemeId[]).map(id => ({ value: id, label: APP_THEMES[id] }));
const DICE_OPTIONS = (Object.keys(DICE_THEMES) as DiceThemeId[]).map(id => ({ value: id, label: DICE_THEMES[id].label }));

export default function Settings() {
  const appTheme = useStore(s => s.appTheme);
  const setAppTheme = useStore(s => s.setAppTheme);
  const diceTheme = useStore(s => s.diceTheme);
  const setDiceTheme = useStore(s => s.setDiceTheme);

  return (
    <Page>
      <PageHeader title="Settings" />
      <PageBody>
        <Card as="section" aria-labelledby="settings-display" measure="lg" column gap="md">
          <Heading level={2} size="sm" id="settings-display">Display</Heading>
          <Field label="App theme" hint="Changes the colours on this device only.">
            <Dropdown width="full" value={appTheme} onChange={setAppTheme} options={APP_OPTIONS} />
          </Field>
          <Field label="Dice theme" hint="Only changes the dice on your screen.">
            <Dropdown width="full" value={diceTheme} onChange={setDiceTheme} options={DICE_OPTIONS} />
          </Field>
        </Card>
      </PageBody>
    </Page>
  );
}
