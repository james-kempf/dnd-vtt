const { chromium, BASE, ctx, pick, shot, join, SHOT } = require('./h');
(async () => {
  const b = await chromium.launch(); const logs = [];
  const p = await ctx(b, 'gm', logs);
  await join(p, 'T17 Twenty-TwentyFour');
  await p.goto(BASE + `/c/3/homebrew`); await p.waitForTimeout(1000);
  await pick(p, 'Content type', /^Magic items/); await pick(p, 'Source', 'Reference'); await p.waitForTimeout(400);
  await p.locator('section li').filter({ hasText: 'Bag of Holding' }).first().click(); await p.waitForTimeout(500);
  const ed = p.locator('[aria-label$="editor"]');
  const f = ed.locator('input, textarea, [role=combobox]');
  for (let i = 0; i < await f.count(); i++) { const e = f.nth(i); console.log(i, await e.evaluate(n => n.tagName + ' ' + (n.getAttribute('aria-label')||n.name||'')), 'editable=', await e.isEditable().catch(()=>'n/a'), 'enabled=', await e.isEnabled()); }
  await shot(p, '19b-homebrew24-bag-of-holding');
  await b.close(); console.log(logs.filter(l => !/Konva/.test(l)).join('\n'));
})();
