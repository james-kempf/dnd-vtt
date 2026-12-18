const { chromium } = require('playwright-core');
const SHOT = '/home/jkempf/Repositories/dnd-vtt/docs/plan/20261216-non-srd-compendium-content/research/T17/';
const BASE = 'http://localhost:3957';
async function ctx(browser, label, logs) {
  const c = await browser.newContext({ viewport: { width: 1440, height: 950 } });
  const p = await c.newPage();
  p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') logs.push(`[${label}] console.${m.type()}: ${m.text()}`); });
  p.on('pageerror', e => logs.push(`[${label}] pageerror: ${e.message}`));
  p.on('response', r => { if (r.status() >= 400) logs.push(`[${label}] HTTP ${r.status()} ${r.url()}`); });
  p.on('requestfailed', r => logs.push(`[${label}] reqfailed ${r.url()} ${r.failure()?.errorText}`));
  return p;
}
async function pick(p, triggerLabel, optionName) {
  await p.getByRole('combobox', { name: triggerLabel }).first().click();
  await p.getByRole('option', { name: optionName, exact: true }).first().click();
}
const shot = (p, n) => p.screenshot({ path: SHOT + n + '.png', fullPage: false });
module.exports = { chromium, SHOT, BASE, ctx, pick, shot };
async function join(p, campName, role = 'gm', who = 'GM') {
  await p.goto(BASE); await p.getByLabel('Your name').fill(who);
  const card = p.locator('li').filter({ hasText: campName });
  if (role === 'gm') { await card.getByRole('button', { name: 'Run as GM' }).click(); await p.waitForURL(/\/table/); }
  else { await card.getByRole('button', { name: 'Play' }).click(); }
  await p.waitForTimeout(800);
}
module.exports.join = join;
// Click unpressed choice buttons in order until the `done` predicate holds. Returns clicked labels.
async function autofill(p, done, scope = 'main', max = 40) {
  const clicked = [];
  for (let i = 0; i < max; i++) {
    if (await done()) break;
    const cands = p.locator(`${scope} [aria-pressed="false"]:not([disabled]):not([aria-disabled="true"])`);
    const n = await cands.count(); if (!n) break;
    let did = false;
    for (let j = 0; j < n; j++) {
      const c = cands.nth(j); const t = (await c.innerText()).split('\n')[0];
      if (clicked.includes(t)) continue;
      await c.click(); clicked.push(t); did = true; break;
    }
    if (!did) break; await p.waitForTimeout(120);
  }
  return clicked;
}
module.exports.autofill = autofill;
// Level a character once from its open sheet. subclass: RegExp to choose; returns {subclassOptions, missing, ok, title}
async function levelOnce(p, opts = {}) {
  await p.getByRole('button', { name: /^Level up$/i }).first().click();
  const d = p.getByRole('dialog'); await d.waitFor(); await p.waitForTimeout(300);
  const title = (await d.locator('h1,h2,h3').first().innerText().catch(() => ''));
  const res = { title, subclassOptions: null, picks: [] };
  for (let guard = 0; guard < 12; guard++) {
    const cur = d.locator('[aria-current="step"]'); const curText = (await cur.innerText()).replace(/\s+/g, ' ');
    if (/Confirm/.test(curText)) break;
    const stepNeeds = async () => (await d.locator('[aria-current="step"] [aria-label="needs a choice"]').count()) === 0;
    if (/Subclass|Archetype|Path|College|Domain|Circle|Tradition|Oath|Patron|Origin|Conclave|Specialist|Way/i.test(curText) && !/Features|Hit points/.test(curText)) {
      const cards = d.locator('[aria-pressed]');
      res.subclassOptions = (await cards.allInnerTexts()).map(s => s.split('\n')[0] + (s.split('\n')[1] ? ' | ' + s.split('\n')[1] : ''));
      if (opts.subclass) { await cards.filter({ hasText: opts.subclass }).first().click(); await p.waitForTimeout(200); }
      if (opts.onSubclass) await opts.onSubclass(d);
    }
    res.picks.push(...await autofill(p, stepNeeds, '[role="dialog"]'));
    if (opts.onStep) await opts.onStep(curText, d);
    await d.getByRole('button', { name: /^Next/ }).click(); await p.waitForTimeout(200);
  }
  res.missing = (await d.locator('[role="status"]').allInnerTexts()).join(' ');
  const confirm = d.getByRole('button', { name: /^Confirm level/ });
  res.ok = await confirm.isEnabled();
  res.summary = (await d.innerText()).replace(/\n+/g, ' | ').slice(0, 1200);
  if (opts.beforeConfirm) await opts.beforeConfirm(d);
  if (res.ok) { await confirm.click(); await p.waitForTimeout(800); } else { await p.keyboard.press('Escape'); await p.waitForTimeout(300); }
  return res;
}
module.exports.levelOnce = levelOnce;
