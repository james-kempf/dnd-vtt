const { chromium, BASE, ctx, pick, shot, join, SHOT } = require('./h');
(async () => {
  const b = await chromium.launch(); const logs = [];
  const p = await ctx(b, 'gm', logs);
  for (const [camp, cid, tag] of [['T17 Twenty-TwentyFour', 3, '24'], ['T17 Twenty-Fourteen', 2, '14']]) {
    await join(p, camp);
    await p.goto(BASE + `/c/${cid}/bestiary`); await p.waitForTimeout(1200);
    const items = async () => (await p.locator('section[aria-label="Monster list"] li').allInnerTexts()).map(s => s.replace(/\n+/g, ' | '));
    const all = await items(); console.log(tag, 'monsters', all.length);
    await p.getByRole('combobox', { name: 'Source' }).click(); const so = await p.getByRole('option').allInnerTexts(); await p.keyboard.press('Escape');
    console.log(tag, 'sources', so.join(','));
    console.log(tag, 'non-srd', all.filter(s => /MM '25|MM25|MPMM|VGtM|MTF|\'25/.test(s)).slice(0, 30));
    console.log(tag, 'beholder/dragon', all.filter(s => /Beholder|Red Dragon|Lich|Tarrasque|Goblin/i.test(s)));
    if (tag === '24') {
      await p.locator('section[aria-label="Monster list"] li').filter({ hasText: 'Beholder' }).first().click(); await p.waitForTimeout(600);
      await shot(p, '17-bestiary24-beholder');
      console.log('statblock', (await p.locator('[aria-label="Stat block"]').innerText().catch(() => 'n/a')).replace(/\n+/g, ' | ').slice(0, 400));
    } else await shot(p, '18-bestiary14');
    await p.goto(BASE + `/c/${cid}/homebrew`); await p.waitForTimeout(1200);
    await p.getByRole('combobox', { name: 'Content type' }).click(); const types = await p.getByRole('option').allInnerTexts();
    const mi = types.find(t => /magic/i.test(t)); console.log(tag, 'types', types.join(','));
    await p.getByRole('option', { name: mi }).click();
    await pick(p, 'Source', 'Reference'); await p.waitForTimeout(500);
    const list = (await p.locator('section li').allInnerTexts()).map(s => s.replace(/\n+/g, ' | '));
    console.log(tag, 'magic items', list.length, list.slice(0, 8));
    await p.getByRole('combobox', { name: 'Sourcebook' }).click().catch(() => {}); console.log(tag, 'books', (await p.getByRole('option').allInnerTexts().catch(() => [])).join(',')); await p.keyboard.press('Escape');
    await p.locator('section li').filter({ hasText: /Vecna|Deck of Many|Bag of Holding/ }).first().click(); await p.waitForTimeout(600);
    const ed = p.locator('[aria-label$="editor"]');
    console.log(tag, 'editor', (await ed.innerText()).replace(/\n+/g, ' | ').slice(0, 500));
    console.log(tag, 'editable inputs', await ed.locator('input:not([disabled]):not([readonly]), textarea:not([disabled]):not([readonly])').count(), 'save btn', await ed.getByRole('button', { name: /^Save/ }).count());
    await shot(p, `19-homebrew${tag}-magic-item`);
  }
  await b.close(); console.log(logs.filter(l => !/Konva/.test(l)).join('\n'));
})();
