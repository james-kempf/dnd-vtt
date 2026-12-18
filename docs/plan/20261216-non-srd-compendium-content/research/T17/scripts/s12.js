const { chromium, BASE, ctx, pick, shot, join, SHOT } = require('./h');
(async () => {
  const b = await chromium.launch(); const logs = [];
  const gm = await ctx(b, 'gm', logs); const pl = await ctx(b, 'player', logs);
  await join(gm, 'T17 Twenty-Fourteen');
  await join(pl, 'T17 Twenty-Fourteen', 'player', 'Pat');
  await pl.getByRole('dialog').getByRole('button').filter({ hasText: 'Ursa R4' }).click(); await pl.waitForURL(/characters\/7/); await pl.waitForTimeout(1200);
  const sheetText = async (p) => (await p.locator('main').innerText()).replace(/\n+/g, ' | ');
  const chip = async (p) => (await p.locator('aside[aria-label="Log, dice, sound and sheet"]').innerText()).split('\n').slice(0, 4).join(' / ');
  console.log('player header', await chip(pl));
  console.log('player ruleset controls (buttons named Ruleset)', await pl.getByRole('button', { name: /Ruleset|Change ruleset/i }).count(), '| chip', await pl.getByTitle("This campaign's ruleset (set by the GM)").innerText());
  const plBefore = await sheetText(pl); console.log('player sheet before', plBefore.slice(0, 600));
  await shot(pl, '25-player-sheet-before-switch');
  // move player to Spells (client-side) to watch live offers
  await pl.getByRole('link', { name: 'Spells' }).click(); await pl.waitForTimeout(800);
  await pl.getByRole('combobox', { name: 'Class' }).click(); const clsBefore = (await pl.getByRole('option').allInnerTexts()).join(','); await pl.keyboard.press('Escape');
  await pl.evaluate(() => { window.__noReload = 'marker'; });
  // GM opens control
  await gm.getByRole('button', { name: /Change ruleset/ }).click(); await gm.waitForTimeout(300);
  await shot(gm, '26-gm-ruleset-dialog');
  const dlg = gm.getByRole('dialog', { name: 'Campaign ruleset' });
  console.log('dialog', (await dlg.innerText()).replace(/\n+/g, ' | '));
  await dlg.getByRole('radio', { name: '2024 rules' }).or(dlg.getByRole('button', { name: '2024 rules' })).first().click();
  await dlg.getByRole('button', { name: 'Switch to 2024 rules' }).click();
  await pl.waitForTimeout(1500);
  console.log('marker survives', await pl.evaluate(() => window.__noReload));
  console.log('player chip after', await pl.getByTitle("This campaign's ruleset (set by the GM)").innerText());
  await pl.getByRole('combobox', { name: 'Class' }).click(); const clsAfter = (await pl.getByRole('option').allInnerTexts()).join(','); await pl.keyboard.press('Escape');
  console.log('player spells class before:', clsBefore, '\nafter:', clsAfter);
  await shot(pl, '27-player-spells-after-switch');
  await shot(gm, '28-gm-after-switch');
  console.log('gm header', await chip(gm));
  // Player back to own sheet (client nav)
  await pl.getByRole('link', { name: 'My sheet' }).click(); await pl.waitForTimeout(1200);
  const plAfter = await sheetText(pl); console.log('player sheet after', plAfter.slice(0, 600));
  console.log('marker still', await pl.evaluate(() => window.__noReload));
  await shot(pl, '29-player-sheet-after-switch');
  // GM opens other sheets
  for (const id of [4, 6]) { await gm.goto(BASE + `/c/2/characters/${id}`); await gm.waitForTimeout(1200); console.log('gm sheet', id, (await sheetText(gm)).slice(0, 420)); await shot(gm, `30-gm-sheet-${id}-after-switch`); }
  await b.close(); console.log(logs.filter(l => !/Konva/.test(l)).join('\n'));
})();
