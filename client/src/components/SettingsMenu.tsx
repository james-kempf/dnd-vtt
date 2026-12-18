// Floating settings at the bottom left of the workspace, beside the dice ring: a gilt ring with a gear opens a
// panel of per-device display preferences (app colour theme, dice theme). Both persist in the store.
import { useStore } from '../lib/store';
import { APP_THEMES, type AppThemeId } from '../lib/appTheme';
import { Dropdown, Field, Heading } from '../ui';
import { Settings } from '../ui/icons';
import { DICE_THEMES, type DiceThemeId } from '../dice3d/themes';
import { useFloatingMenu } from './useFloatingMenu';

const APP_OPTIONS = (Object.keys(APP_THEMES) as AppThemeId[]).map(id => ({ value: id, label: APP_THEMES[id] }));
const DICE_OPTIONS = (Object.keys(DICE_THEMES) as DiceThemeId[]).map(id => ({ value: id, label: DICE_THEMES[id].label }));

export default function SettingsMenu() {
  const { open, panelId, fabRef, panelRef, dockProps, fabProps } = useFloatingMenu('settings', '.dropdown');
  const appTheme = useStore(s => s.appTheme);
  const setAppTheme = useStore(s => s.setAppTheme);
  const diceTheme = useStore(s => s.diceTheme);
  const setDiceTheme = useStore(s => s.setDiceTheme);

  return (
    <div className="dice-dock settings-dock" {...dockProps}>
      {open && (
        <div ref={panelRef} id={panelId} role="dialog" aria-labelledby={`${panelId}-title`} className="dice-menu panel">
          <Heading level={2} size="sm" id={`${panelId}-title`}>Settings</Heading>
          <Field label="App theme" hint="Changes the colours on this device only.">
            <Dropdown width="full" value={appTheme} onChange={setAppTheme} options={APP_OPTIONS} />
          </Field>
          <Field label="Dice theme" hint="Only changes the dice on your screen.">
            <Dropdown width="full" value={diceTheme} onChange={setDiceTheme} options={DICE_OPTIONS} />
          </Field>
        </div>
      )}
      <button ref={fabRef} type="button" className="dice-fab" aria-label="Settings" title="Settings" {...fabProps}>
        <Settings size="lg" />
      </button>
    </div>
  );
}
