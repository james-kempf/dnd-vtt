const { chromium, BASE, ctx, pick, shot, join, autofill, SHOT } = require('./h');
(async () => {
  const b = await chromium.launch(); const logs = [];
  const p = await ctx(b, 'gm', logs);
  await join(p, 'T17 Twenty-TwentyFour');
  await p.goto(BASE + '/c/3/characters/new'); await p.waitForTimeout(1000);
  await p.getByLabel('Character name').fill('Ursa R4');
  await pick(p, 'Race', 'Half-Orc'); await pick(p, 'Class', "Cleric (2024) · PHB '24"); await pick(p, 'Background', "Acolyte (2024) · PHB '24");
  const nextBtn = () => p.getByRole('button', { name: /^Next/ }); const ready = async () => await nextBtn().isEnabled();
  await nextBtn().click(); await p.waitForTimeout(300);
  console.log('ABIL', (await p.locator('main').innerText()).replace(/\n+/g, ' | ').slice(150, 1500));
  await shot(p, '20-builder24-r4-halforc-acolyte');
  for (let i = 0; i < 6; i++) {
    if (await p.getByRole('button', { name: /Create character/ }).count()) break;
    if (!(await ready())) console.log('fill', await autofill(p, ready));
    if (!(await ready())) { console.log('STUCK', (await p.locator('main').innerText()).replace(/\n+/g,' | ').slice(0, 1500)); break; }
    await nextBtn().click(); await p.waitForTimeout(300);
  }
  console.log('REVIEW', (await p.locator('main').innerText()).replace(/\n+/g, ' | ').slice(130, 700));
  await p.getByRole('button', { name: /Create character/ }).click(); await p.waitForTimeout(1500);
  console.log('URL', p.url()); await shot(p, '21-sheet24-r4');
  await b.close(); console.log(logs.filter(l => !/Konva/.test(l)).join('\n'));
})();
