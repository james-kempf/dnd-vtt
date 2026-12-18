const { chromium, BASE, ctx, pick, shot, join } = require('./h');
(async () => {
  const b = await chromium.launch(); const logs = [];
  const p = await ctx(b, 'gm', logs);
  for (const [camp, tag] of [['T17 Twenty-TwentyFour', '24'], ['T17 Twenty-Fourteen', '14']]) {
    await join(p, camp);
    await p.goto(p.url().replace('/table', '/characters/new')); await p.waitForTimeout(1000);
    for (const f of ['Race', 'Class', 'Background']) {
      await p.getByRole('combobox', { name: f }).click();
      const o = await p.getByRole('option').allInnerTexts(); await p.keyboard.press('Escape');
      console.log(tag, f, o.length, o.join(' ; '));
    }
  }
  console.log(logs.filter(l => !/Konva/.test(l)).join('\n')); await b.close();
})();
