const { chromium, BASE, ctx, pick, shot, join } = require('./h');
(async () => {
  const b = await chromium.launch(); const logs = [];
  const p = await ctx(b, 'gm', logs);
  for (const [camp, cid] of [['T17 Twenty-TwentyFour', 3], ['test', 1]]) {
    await join(p, camp); await p.goto(BASE + `/c/${cid}/spells`); await p.waitForTimeout(1000);
    await pick(p, 'Class', 'Artificer'); await p.waitForTimeout(300);
    const all = (await p.locator('section[aria-label="Spell list"] li').allInnerTexts()).map(s => s.split('\n').filter(Boolean).slice(0, 3).join(' '));
    console.log(camp, all.length, all.join(' ; '));
    if (cid === 3) await shot(p, '03b-spells24-artificer-all');
  }
  await b.close();
})();
