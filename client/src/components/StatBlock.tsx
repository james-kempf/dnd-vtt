// Classic parchment stat block. Attack bonuses and damage expressions are buttons that roll.
import { Dices, Sparkles, Trash2 } from 'lucide-react';
import type { MonsterDef } from '../../../shared/types';
import { ABILITIES, abilityMod, fmtMod } from '../../../shared/rules';
import { Button, Grid, Row } from '../ui';

export default function StatBlock({ m, onRoll, onPlace, onDelete }: {
  m: MonsterDef; onRoll: (expr: string, label: string) => void; onPlace?: () => void; onDelete?: () => void;
}) {
  return (
    <article className="statblock p-5 md:p-6 space-y-2 enter" aria-label={`${m.name} stat block`}>
      <Row align="start" gap="md">
        <div className="flex-1 min-w-0">
          <h2 className="text-2xl leading-tight">{m.name}</h2>
          <p className="italic text-[13px] text-[#5a3b26]">{m.size} {m.type}, {m.alignment}</p>
        </div>
        {m.portrait && <img src={m.portrait} alt="" className="h-16 w-16 rounded-lg object-cover border border-stat-rule" />}
      </Row>
      <div className="sb-rule" />
      <p><span className="sb-tag">Armor Class</span> {m.ac}{m.acNote ? ` (${m.acNote})` : ''}</p>
      <p><span className="sb-tag">Hit Points</span> {m.hp} ({m.hpFormula})</p>
      <p><span className="sb-tag">Speed</span> {m.speed}</p>
      <div className="sb-rule" />
      <Grid columns={6} gap="none" className="text-center text-sm">
        {ABILITIES.map(a => (
          <div key={a}>
            <p className="font-semibold uppercase text-stat-red text-xs">{a}</p>
            <p>{m.abilities[a]} ({fmtMod(abilityMod(m.abilities[a]))})</p>
          </div>
        ))}
      </Grid>
      <div className="sb-rule" />
      {m.damageVulnerabilities && <p><span className="sb-tag">Damage Vulnerabilities</span> {m.damageVulnerabilities}</p>}
      {m.damageResistances && <p><span className="sb-tag">Damage Resistances</span> {m.damageResistances}</p>}
      {m.damageImmunities && <p><span className="sb-tag">Damage Immunities</span> {m.damageImmunities}</p>}
      {m.conditionImmunities && <p><span className="sb-tag">Condition Immunities</span> {m.conditionImmunities}</p>}
      <p><span className="sb-tag">Senses</span> {m.senses}</p>
      <p><span className="sb-tag">Languages</span> {m.languages}</p>
      <p><span className="sb-tag">Challenge</span> {m.cr}</p>
      {m.traits.length > 0 && <div className="sb-rule" />}
      {m.traits.map(t => <p key={t.name}><span className="sb-tag italic">{t.name}.</span> {t.desc}</p>)}
      {m.actions.length > 0 && (
        <>
          <h3 className="text-xl mt-3 border-b border-stat-red/40 pb-1">Actions</h3>
          {m.actions.map(a => (
            <div key={a.name} className="text-sm">
              <p><span className="sb-tag italic">{a.name}.</span>{' '}
                {a.kind === 'attack' && a.attackBonus !== undefined && (
                  <button className="font-semibold underline decoration-dotted underline-offset-2 hover:text-stat-red mr-1" onClick={() => onRoll(`1d20${a.attackBonus! >= 0 ? '+' : ''}${a.attackBonus}`, `${m.name} — ${a.name} (to hit)`)} aria-label={`${a.name} to hit ${fmtMod(a.attackBonus)}`}>
                    <Dices size={11} className="inline -mt-0.5" /> {fmtMod(a.attackBonus)} to hit
                  </button>
                )}
                {a.kind === 'attack' && a.damage && (
                  <button className="font-semibold underline decoration-dotted underline-offset-2 hover:text-stat-red" onClick={() => onRoll(a.damage!, `${m.name} — ${a.name} (${a.damageType ?? 'damage'})`)} aria-label={`${a.name} damage ${a.damage}`}>
                    {a.damage} {a.damageType}
                  </button>
                )}
                <span className="text-stat-ink/85"> {a.desc}</span>
              </p>
            </div>
          ))}
        </>
      )}
      <Row wrap align="stretch" className="pt-3 text-xs">
        {onPlace && <Button size="sm" onClick={onPlace}><Sparkles size={12} /> Place on map</Button>}
        {onDelete && <Button variant="danger" size="sm" onClick={onDelete}><Trash2 size={12} /> Delete custom monster</Button>}
      </Row>
    </article>
  );
}
