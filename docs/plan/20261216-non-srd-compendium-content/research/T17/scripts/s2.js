const { chromium, BASE, ctx, pick, shot, join } = require('./h');
(async () => {
  const b = await chromium.launch(); const logs = [];
  const p = await ctx(b, 'gm', logs);
  for (const [camp, tag] of [['T17 Twenty-TwentyFour', '24'], ['T17 Twenty-Fourteen', '14']]) {
    await join(p, camp);
    await p.getByRole('link', { name: 'Spells' }).click(); await p.waitForTimeout(800);
    const list = p.getByRole('region', { name: 'Spell list' }).or(p.locator('section[aria-label="Spell list"]'));
    const items = async () => (await list.locator('li').allInnerTexts()).map(s => s.replace(/\n+/g, ' | '));
    let all = await items(); console.log(tag, 'total', all.length);
    console.log(tag, 'fireball', all.filter(s => /fireball/i.test(s)));
    // options
    await p.getByRole('combobox', { name: 'Class' }).click(); console.log(tag, 'class opts', (await p.getByRole('option').allInnerTexts()).join(',')); await p.keyboard.press('Escape');
    await p.getByRole('combobox', { name: 'Source' }).click(); console.log(tag, 'source opts', (await p.getByRole('option').allInnerTexts()).join(',')); await p.keyboard.press('Escape');
    await p.getByRole('combobox', { name: 'Spell level' }).click(); console.log(tag, 'level opts', (await p.getByRole('option').allInnerTexts()).join(',')); await p.keyboard.press('Escape');
    console.log(tag, 'badges', [...new Set(all.map(s => s.split(' | ').slice(1).join(' ')))].slice(0, 15));
    await shot(p, `02-spells-${tag}`);
    if (tag === '24') {
      await pick(p, 'Class', 'Artificer'); await p.waitForTimeout(300);
      let a = await items(); console.log('artificer all', a.length);
      await pick(p, 'Spell level', /^(Level )?2(nd)?/); await p.waitForTimeout(300);
      let a2 = await items(); console.log('artificer L2', a2.length, a2.slice(0, 40));
      await p.getByRole('combobox', { name: 'Source' }).click(); const so = await p.getByRole('option').allInnerTexts(); await p.keyboard.press('Escape');
      for (const s of so) { await pick(p, 'Source', s); await p.waitForTimeout(300); const x = await items(); console.log('artificer L2 src', s, x.length, x.slice(0, 12)); }
      await shot(p, '03-spells-24-artificer-l2-book');
    }
  }
  console.log(logs.join('\n')); await b.close();
})();
