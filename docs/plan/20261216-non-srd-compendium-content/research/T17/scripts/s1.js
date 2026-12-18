const { chromium, BASE, ctx, pick, shot } = require('./h');
(async () => {
  const b = await chromium.launch(); const logs = [];
  const p = await ctx(b, 'gm', logs);
  await p.goto(BASE); await p.getByLabel('Your name').fill('GM');
  for (const [n, r] of [['T17 Twenty-Fourteen', '2014'], ['T17 Twenty-TwentyFour', '2024']]) {
    await p.getByLabel('New campaign name').fill(n);
    await p.getByRole('combobox', { name: 'Ruleset for the new campaign' }).click();
    const opts = await p.getByRole('option').allInnerTexts(); console.log('opts', opts);
    await p.getByRole('option').filter({ hasText: r }).first().click();
    await p.getByRole('button', { name: 'Create' }).click(); await p.waitForTimeout(500);
  }
  await p.reload(); await p.waitForTimeout(800);
  console.log(await p.locator('li').allInnerTexts());
  await shot(p, '01-lobby-rulesets');
  console.log(logs.join('\n')); await b.close();
})();
