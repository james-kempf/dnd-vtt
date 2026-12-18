const { chromium, BASE, ctx, pick, shot, join, autofill, levelOnce, SHOT } = require('./h');
(async () => {
  const b = await chromium.launch(); const logs = [];
  const p = await ctx(b, 'gm', logs);
  await join(p, 'T17 Twenty-TwentyFour');
  await p.goto(BASE + '/c/3/characters/3'); await p.waitForTimeout(1200);
  let r = await levelOnce(p); console.log('L2', JSON.stringify(r).slice(0, 800));
  r = await levelOnce(p, { subclass: /Echo Knight|Psi Warrior|Rune Knight|Arcane Archer|Cavalier|Samurai/, onSubclass: d => d.page().screenshot({ path: SHOT + '10-levelup24-subclass.png' }) });
  console.log('L3', JSON.stringify(r).slice(0, 2500));
  await p.waitForTimeout(500); await shot(p, '11-sheet24-level3');
  console.log('HEADER', (await p.locator('main').innerText()).slice(0, 200).replace(/\n+/g, ' | '));
  await b.close(); console.log(logs.filter(l => !/Konva/.test(l)).join('\n'));
})();
