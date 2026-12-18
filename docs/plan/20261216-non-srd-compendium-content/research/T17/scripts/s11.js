const { chromium, BASE, ctx, pick, shot, join, autofill, levelOnce, SHOT } = require('./h');
(async () => {
  const b = await chromium.launch(); const logs = [];
  const p = await ctx(b, 'gm', logs);
  await join(p, 'T17 Twenty-Fourteen');
  await p.goto(BASE + '/c/2/characters/6'); await p.waitForTimeout(1500);
  await shot(p, '22-sheet14-fighter2024-l3');
  console.log('badges', (await p.locator('main').innerText()).replace(/\n+/g, ' | ').slice(0, 300));
  for (const L of [4, 5]) {
    const r = await levelOnce(p, { beforeConfirm: async d => d.page().screenshot({ path: SHOT + `23-levelup14-fighter2024-to${L}.png` }), onStep: async (s, d) => { if (/Ability/.test(s)) { const inc = d.getByRole('button', { name: 'Increase Strength increase' }); await inc.click(); await inc.click(); console.log('ASI str+2'); } } });
    console.log('L' + L, JSON.stringify(r).slice(0, 1600));
  }
  await shot(p, '24-sheet14-fighter2024-l5');
  console.log('HEADER', (await p.locator('main').innerText()).replace(/\n+/g, ' | ').slice(0, 300));
  await b.close(); console.log(logs.filter(l => !/Konva/.test(l)).join('\n'));
})();
