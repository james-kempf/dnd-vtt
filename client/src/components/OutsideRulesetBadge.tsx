// Marks a character's pick that is not part of the campaign's ruleset (kept from before a switch, or from another
// edition). The words carry the meaning; the muted tone is only decoration.
import type { Ruleset } from '../../../shared/types';
import { Chip } from '../ui';

export default function OutsideRulesetBadge({ ruleset, name }: { ruleset: Ruleset; name?: string }) {
  return (
    <Chip tone="muted" className="ml-2" title={name ? `${name} is not part of the campaign's ${ruleset} rules` : undefined}>
      {name ? `${name}: ` : ''}Outside {ruleset} rules
    </Chip>
  );
}
