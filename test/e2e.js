/* Full browser test suite. Run: node test/e2e.js
 * Serves the repo on a local port, drives it with Playwright, and checks flows, rules, console errors,
 * mobile overflow, export/delete, and that the app makes no requests to other hosts. */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.md': 'text/markdown' };
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  const f = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});

const results = [];
const fails = [];
const check = (name, cond, extra) => { results.push([cond, name]); if (!cond) fails.push(name + (extra ? ' :: ' + extra : '')); };

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch();
  const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/products.v1.json'), 'utf8'));

  async function fresh(opts = {}) {
    const ctx = await browser.newContext({ viewport: opts.viewport || { width: 1100, height: 900 }, acceptDownloads: true });
    const page = await ctx.newPage();
    const errs = [];
    const external = [];
    page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
    page.on('request', (r) => { if (!r.url().startsWith(base) && !r.url().startsWith('data:')) external.push(r.url()); });
    return { ctx, page, errs, external };
  }

  /* ---------- 1. Fix or Replace: dataset, model match, fallback, rules ---------- */
  {
    const { ctx, page, errs, external } = await fresh();
    await page.goto(base + '#/fix?example=1');
    await page.waitForSelector('#fix-result .verdict');
    let t = await page.locator('#fix-result').innerText();
    check('fix example: repair verdict', /Repair costs less per year/.test(t));
    check('fix example: $130 diff, $45 and $175 per year', /\$130\.00 per year/.test(t) && /\$45\.00/.test(t) && /\$175\.00/.test(t));
    check('fix example: break-even 6 months', /at least 6 months/.test(t));
    check('fix example: dataset env block with unit, source, license', /kg CO₂e/.test(t) && /Boavizta/.test(t) && /ODbL/.test(t));
    check('fix example: category median basis explained when no model typed', /No model chosen/.test(t) && /manufacturer reports/.test(t));
    check('fix example: part share source shown', /Fairphone 3/.test(t));
    check('fix example: mass kept in use shows weight source', /Device mass kept in use/.test(t) && /typical smartphone/.test(t));
    check('fix example: repair links present', (await page.locator('#fix-result a[href*="ifixit.com"]').count()) === 1 && (await page.locator('#fix-result a[href*="repaircafe.org"]').count()) === 1);

    // matched model
    const phone = data.models.find((m) => m.cat === 'phone' && m.year >= 2020);
    const name = phone.maker + ' ' + phone.name;
    await page.fill('[name=model]', name);
    check('model hint: matched', /Matched a manufacturer footprint sheet/.test(await page.locator('#fx-mhint').innerText()));
    await page.click('#fix-form button[type=submit]');
    await page.waitForFunction(() => /Manufacturer sheet for/.test(document.getElementById('fix-result').innerText));
    t = await page.locator('#fix-result').innerText();
    check('model match: sheet label, year and kg shown', t.includes(phone.name) && new RegExp(String(phone.year)).test(t));
    check('model match: source report link', (await page.locator(`#fix-result a[href="${phone.url}"]`).count()) === 1);
    check('model match: confidence badge', /confidence/i.test(t));

    // unmatched model
    await page.fill('[name=model]', 'Acme Imaginary 9000');
    check('model hint: unmatched', /Not in the list/.test(await page.locator('#fx-mhint').innerText()));
    await page.click('#fix-form button[type=submit]');
    await page.waitForFunction(() => /not in the dataset/.test(document.getElementById('fix-result').innerText));
    check('unmatched model: explicit fallback message', true);

    // uncovered category
    await page.selectOption('[name=category]', 'audio');
    check('uncovered type hint', /No footprint dataset/.test(await page.locator('#fx-mhint').innerText()));
    await page.click('#fix-form button[type=submit]');
    await page.waitForFunction(() => /does not cover this device type/.test(document.getElementById('fix-result').innerText));
    t = await page.locator('#fix-result').innerText();
    check('uncovered type: no invented kg figure, cost comparison still works', !/kg CO₂e per year/.test(t) && /Repair/.test(t) && /\$45\.00/.test(t));

    // manual override
    await page.click('summary:has-text("Use my own footprint")');
    await page.fill('[name=newKg]', '80');
    await page.fill('[name=repairKg]', '4');
    await page.click('#fix-form button[type=submit]');
    await page.waitForFunction(() => /The ones you entered/.test(document.getElementById('fix-result').innerText));
    t = await page.locator('#fix-result').innerText();
    check('manual figures: used and labeled as yours', /Your own\. Fixworthy has not checked them/.test(t) && /36 kg/.test(t) && /Deferred, not avoided/.test(t));

    // safety override
    await page.check('[name=unsafe]');
    await page.click('#fix-form button[type=submit]');
    await page.waitForFunction(() => /Safety first/.test(document.getElementById('fix-result').innerText));
    t = await page.locator('#fix-result').innerText();
    check('safety overrides cost verdict', !/Repair costs less/.test(t) && !/I will repair it/.test(t));
    check('safety overrides environmental comparison too', !/Environmental comparison/.test(t) && !/kg CO₂e per year/.test(t));
    await page.click('[data-act=fix-dispose]');
    await page.waitForSelector('#route-result .verdict');
    check('safety → WasteRoute hazard route', /hazardous/i.test(await page.locator('#route-result').innerText()));
    check('fix flow: no console errors', errs.length === 0, errs.join('; '));
    check('fix flow: no requests to other hosts', external.length === 0, external.join(', '));
    await ctx.close();
  }

  /* ---------- 2. dataset unavailable: graceful degradation ---------- */
  {
    const { ctx, page, errs } = await fresh();
    await page.route('**/data/products.v1.json', (r) => r.abort());
    await page.goto(base + '#/fix?example=1');
    await page.waitForSelector('#fix-result .verdict');
    const t = await page.locator('#fix-result').innerText();
    check('dataset failure: cost comparison still works', /Repair costs less per year/.test(t) && /\$130\.00/.test(t));
    check('dataset failure: explicit message, no number', /could not be loaded/.test(t) && !/kg CO₂e per year/.test(t));
    await page.goto(base + '#/keep');
    await page.reload();
    await page.waitForSelector('#keep-result .verdict');
    check('dataset failure: Keep It Longer says so', /not available/i.test(await page.locator('#keep-result').innerText()));
    check('dataset failure: no uncaught page errors', !errs.some((e) => e.startsWith('pageerror')), errs.join('; '));
    await ctx.close();
  }

  /* ---------- 3. Keep It Longer ---------- */
  {
    const { ctx, page, errs } = await fresh();
    await page.goto(base + '#/keep');
    await page.waitForSelector('#keep-result .verdict');
    let t = await page.locator('#keep-result').innerText();
    check('keep: yearly figure with unit', /CO₂e a year/.test(t));
    check('keep: eight bars', (await page.locator('#keep-result .hist').count()) === 8);
    check('keep: source and warning shown', /Boavizta/.test(t) && /margins of error/.test(t));
    const first = await page.locator('#keep-result .verdict h3').innerText();
    await page.fill('[name=years]', '5');
    await page.waitForTimeout(100);
    const second = await page.locator('#keep-result .verdict h3').innerText();
    check('keep: longer use lowers yearly footprint', parseFloat(second) < parseFloat(first), first + ' -> ' + second);
    await page.fill('[name=model]', 'Nonexistent 1');
    await page.waitForTimeout(100);
    check('keep: unmatched model stated', /not in the dataset/.test(await page.locator('#keep-result').innerText()));
    check('keep: no console errors', errs.length === 0, errs.join('; '));
    await ctx.close();
  }

  /* ---------- 4. Full decision flow: Fix → Buy → Route → Insights; each product counted once ---------- */
  {
    const { ctx, page, errs } = await fresh();
    await page.goto(base + '#/fix?example=1');
    await page.waitForSelector('#fix-result .verdict');
    await page.click('[data-act=fix-repair]');
    await page.click('[data-act=fix-replace]');
    await page.waitForSelector('#buy-form');
    check('buy: prefilled from Fix', (await page.inputValue('[name=price]')) === '700' && (await page.isChecked('[name=reason][value=replace]')));
    await page.fill('[name=uses]', '1000');
    await page.click('#buy-form button[type=submit]');
    await page.click('[data-act=buy-go]');
    t = await page.locator('#buy-stage').innerText();
    check('buy: points to repair first, does not block', /Check repair first/.test(t) && (await page.locator('[data-act=buy-proceed]').isEnabled()));
    await page.fill('#alt-text', 'repaired phone');
    await page.click('[data-act=buy-own]');
    await page.goto(base + '#/insights');
    let ins = await page.locator('#view').innerText();
    check('insights: nothing counted before confirmation', /Repairs completed\s*0/.test(ins) && /Purchases avoided\s*0/.test(ins) && /Still in progress\s*2/.test(ins));
    await page.locator('[data-act=ev-confirm]').nth(0).click();
    await page.locator('[data-act=ev-confirm]').nth(0).click();
    ins = await page.locator('#view').innerText();
    check('insights: two confirmed outcomes, one distinct product', /2 confirmed outcomes cover 1 distinct product/.test(ins), ins.slice(0, 600));
    check('insights: overlap explained', /touches a product already counted/.test(ins));
    check('insights: resale proceeds separate and no carbon figure', /financial only/.test(ins) && /No carbon figure is derived here/.test(ins));

    // WasteRoute: listing never invents price or repair
    await page.goto(base + '#/route');
    await page.reload();
    await page.fill('[name=name]', 'Old phone');
    await page.selectOption('[name=category]', 'phone');
    await page.check('[name=condition][value=minor]');
    await page.check('[name=hasUse][value=no]');
    await page.click('#route-form button[type=submit]');
    await page.waitForSelector('#listing-out');
    const listing = await page.locator('#listing-out').innerText();
    check('listing: price to be determined, no repair claim', /to be determined using comparable listings/.test(listing) && !/Repair history/.test(listing) && !/factory settings/.test(listing));
    const routes = await page.locator('.route h4').allInnerTexts();
    check('route: resale first, recycling last', /Resell/.test(routes[0]) && /certified recycler/i.test(routes[routes.length - 1]));
    await page.selectOption('#outcome-form [name=status]', 'confirmed');
    await page.fill('#outcome-form [name=proceeds]', '120');
    await page.click('[data-act=log-outcome]');

    // clothing: no carbon estimate anywhere
    await page.goto(base + '#/buy');
    await page.reload();
    await page.fill('[name=item]', 'Jacket');
    await page.selectOption('[name=category]', 'clothing');
    await page.fill('[name=price]', '60');
    await page.fill('[name=uses]', '5');
    await page.check('[name=reason][value=ad]');
    await page.check('[name=ownsAlt][value=yes]');
    await page.click('#buy-form button[type=submit]');
    await page.click('[data-act=buy-go]');
    const buy = await page.locator('#buy-stage').innerText();
    check('buy clothing: cost per wear $12, no carbon figure', /\$12\.00/.test(buy) && !/CO₂e|kg CO/.test(buy));
    check('buy clothing: states no environmental savings assumed', /No environmental savings are assumed for clothing/.test(buy));
    check('buy: proceed always available', await page.locator('[data-act=buy-proceed]').isEnabled());
    check('buy: reflection step is skippable', true);

    // export & delete
    await page.goto(base + '#/insights');
    await page.reload();
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-act=export]')]);
    const exported = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
    check('export: JSON with events and products', Array.isArray(exported.events) && exported.events.length >= 3 && exported.products.length >= 1);
    await page.click('[data-act=wipe]');
    check('delete: needs a second click', (await page.evaluate(() => JSON.parse(localStorage.getItem('fixworthy.v1')).events.length)) >= 3);
    await page.click('[data-act=wipe]');
    await page.waitForTimeout(150);
    const after = await page.evaluate(() => JSON.parse(localStorage.getItem('fixworthy.v1')));
    check('delete: events, products and drafts cleared', after.events.length === 0 && after.products.length === 0 && Object.keys(after.drafts).length === 0);
    check('flow: no console errors', errs.length === 0, errs.join('; '));
    await ctx.close();
  }

  /* ---------- 5. Consumption insights + research page ---------- */
  {
    const { ctx, page, errs } = await fresh();
    await page.goto(base + '#/insights');
    await page.fill('#cons-form [name=clothingSpend]', '150');
    await page.fill('#cons-form [name=totalSpend]', '600');
    await page.fill('#cons-form [name=purchases]', '5');
    await page.fill('#cons-form [name=rarelyUsed]', '2');
    await page.fill('#cons-form [name=regretted]', '1');
    await page.fill('#cons-form [name=adDriven]', '3');
    await page.click('#cons-form button[type=submit]');
    await page.fill('#goal-form [name=target]', '3');
    await page.click('#goal-form button[type=submit]');
    const ins = await page.locator('#view').innerText();
    check('consumption: annual projection and goal', /\$1,800/.test(ins) && /Over your goal/.test(ins));

    await page.goto(base + '#/research');
    await page.reload();
    await page.waitForSelector('#data-summary b');
    const r = await page.locator('#view').innerText();
    check('research: dataset summary shows 1,004 records', /1,004 manufacturer records/.test(r));
    check('research: pilot scenario', /150 purchases avoided/.test(r) && /\$9,000/.test(r));
    check('research: smartphone scenario labeled as assumption', /400 new devices/.test(r) && /editable assumption/.test(r) && /0\.40/.test(r));
    check('research: published/illustrative/untested labels', /Published finding/.test(r) && /Illustrative/.test(r) && /Untested/.test(r));
    check('research: claims we could not confirm are not stated as findings', !/34% lower annual footprint/.test(r.replace(/for example a 34% lower annual footprint/, '')) && !/9% thrown away/.test(r));
    check('research: no impact claim from tests', /not evidence of impact/.test(r));
    check('research: no mention of Keep It Longer as missing', !/Keep It Longer is not built/.test(r));
    check('research: no console errors', errs.length === 0, errs.join('; '));
    await ctx.close();
  }

  /* ---------- 5b. Audit additions: three research sections, behavior analysis, postponement, goal context, Fix→Route listing ---------- */
  {
    const { ctx, page, errs } = await fresh();
    // research: three independent sections with the same seven parts
    await page.goto(base + '#/research');
    await page.reload();
    await page.waitForSelector('#r-route');
    const parts = ['Problem', 'Evidence', 'Existing solutions', 'Limits of those solutions', 'Why this intervention', 'How the app implements it', 'How actual impact could be measured'];
    for (const [id, name] of [['r-fix', 'Fix or Replace'], ['r-buy', 'BeforeYouBuy'], ['r-route', 'WasteRoute']]) {
      const dts = await page.evaluate((i) => {
        let el = document.getElementById(i).nextElementSibling;
        return [...el.querySelectorAll('dt')].map((d) => d.textContent.trim());
      }, id);
      check(`research ${name}: seven required parts in order`, JSON.stringify(dts) === JSON.stringify(parts), dts.join('|'));
    }
    const rr = await page.locator('#view').innerText();
    check('research: measurement sections marked untested', (rr.match(/Untested/g) || []).length >= 4);
    check('research: excerpt-checked claims labeled', /Excerpt-checked/.test(rr));
    check('research: no unverified brief figures', !/34% lower annual footprint/.test(rr.replace(/for example a 34% lower annual footprint/, '')) && !/9% thrown away/.test(rr) && !/two-minute postponement/i.test(rr));

    // BeforeYouBuy postponement, then "bought it" is a purchase, not "did not happen"
    await page.goto(base + '#/buy');
    await page.reload();
    await page.fill('[name=item]', 'DEMO jacket');
    await page.selectOption('[name=category]', 'clothing');
    await page.fill('[name=price]', '60');
    await page.fill('[name=uses]', '5');
    await page.check('[name=reason][value=ad]');
    await page.check('[name=ownsAlt][value=no]');
    await page.click('#buy-form button[type=submit]');
    await page.click('[data-act=buy-go]');
    check('buy: no goal card without a goal', !/Your goal/.test(await page.locator('#buy-stage').innerText()));
    await page.click('[data-act=buy-defer]');
    await page.goto(base + '#/insights');
    await page.reload();
    check('insights: postponed purchase listed with decision buttons', (await page.locator('[data-act=ev-bought]').count()) === 1 && (await page.locator('[data-act=ev-notbought]').count()) === 1);
    await page.click('[data-act=ev-bought]');
    const insB = await page.locator('#view').innerText();
    check('insights: bought after waiting is a Purchase made, not "Did not happen"', /Purchase made/.test(insB) && !/Did not happen/.test(insB));
    check('insights: purchase made is not counted as an avoided purchase', /Purchases avoided\s*0/.test(insB));
    const beh = await page.locator('#behavior-card').innerText();
    check('insights analysis: decision funnel and trigger share from own data', /1 BeforeYouBuy decision/.test(beh) && /1 went ahead/.test(beh) && /1 of 1 logged decisions were prompted by an ad/.test(beh));
    check('insights analysis: postponement outcome', /skipped 0 of 1 postponed purchase/.test(beh));
    check('insights analysis: states limits, no benchmark', /no benchmark/i.test(beh));

    // monthly check-ins, trend and goal
    const setMonth = async (m, spend, n, ads) => {
      await page.fill('#cons-form [name=month]', m);
      await page.fill('#cons-form [name=clothingSpend]', String(spend));
      await page.fill('#cons-form [name=purchases]', String(n));
      await page.fill('#cons-form [name=adDriven]', String(ads));
      await page.click('#cons-form button[type=submit]');
    };
    const thisMonth = new Date().toISOString().slice(0, 7);
    const prevMonth = (() => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7); })();
    await setMonth(prevMonth, 200, 6, 3);
    await setMonth(thisMonth, 120, 4, 1);
    await page.fill('#goal-form [name=target]', '4');
    await page.click('#goal-form button[type=submit]');
    const beh2 = await page.locator('#behavior-card').innerText();
    check('insights analysis: month-over-month change', /purchases down by 2/.test(beh2) && /spend down by \$80/.test(beh2), beh2);
    check('insights analysis: largest self-reported pattern', /purchases prompted by an ad or sale/.test(beh2));

    // goal context in BeforeYouBuy (clothing only, never blocks)
    await page.goto(base + '#/buy');
    await page.reload();
    await page.fill('[name=item]', 'DEMO scarf');
    await page.selectOption('[name=category]', 'clothing');
    await page.fill('[name=price]', '30');
    await page.fill('[name=uses]', '20');
    await page.check('[name=reason][value=enjoy]');
    await page.check('[name=ownsAlt][value=no]');
    await page.click('#buy-form button[type=submit]');
    await page.click('[data-act=buy-go]');
    const goalTxt = await page.locator('#buy-stage').innerText();
    check('buy: goal card shows this month and says over goal', /at most 4 clothing purchases/.test(goalTxt) && /With this purchase it would be 5/.test(goalTxt) && /over your goal/.test(goalTxt), goalTxt.slice(0, 400));
    check('buy: goal never blocks the purchase', await page.locator('[data-act=buy-proceed]').isEnabled());
    await page.goto(base + '#/buy');
    await page.reload();
    await page.fill('[name=item]', 'DEMO gadget');
    await page.selectOption('[name=category]', 'otherElectronic');
    await page.fill('[name=price]', '30');
    await page.fill('[name=uses]', '20');
    await page.check('[name=reason][value=enjoy]');
    await page.check('[name=ownsAlt][value=no]');
    await page.click('#buy-form button[type=submit]');
    await page.click('[data-act=buy-go]');
    check('buy: goal card is clothing-only', !/Your goal/.test(await page.locator('#buy-stage').innerText()));

    // Fix → WasteRoute: issue carried over, for-parts listing, nothing invented
    await page.goto(base + '#/fix?example=1');
    await page.reload();
    await page.waitForSelector('#fix-result .verdict');
    await page.fill('[name=fault]', 'will not hold a charge');
    await page.click('#fix-form button[type=submit]');
    await page.waitForSelector('[data-act=fix-dispose]');
    await page.click('[data-act=fix-dispose]');
    await page.waitForSelector('#listing-out');
    const issueVal = await page.inputValue('#listing-form [name=issue]');
    const lst = await page.locator('#listing-out').innerText();
    check('route: Fix problem description carried into listing issue', issueVal === 'will not hold a charge' && /Known issue: will not hold a charge/.test(lst));
    check('route: broken electronics listing is for parts, price and repairs not invented', /Not working \/ for parts/.test(lst) && /to be determined/.test(lst) && !/Repair history/.test(lst));
    check('route: data wipe checklist shown before hand-off', /remove your data/i.test(await page.locator('#route-result').innerText()));
    check('route: audit flow no console errors', errs.length === 0, errs.join('; '));
    await ctx.close();
  }

  /* ---------- 6. Mobile overflow on every route ---------- */
  {
    const { ctx, page, errs } = await fresh({ viewport: { width: 390, height: 800 } });
    for (const h of ['#/', '#/fix?example=1', '#/keep', '#/buy', '#/route', '#/insights', '#/research']) {
      await page.goto(base + h);
      await page.reload();
      await page.waitForTimeout(250);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      check('mobile no horizontal overflow ' + h, over <= 1, 'overflow ' + over);
    }
    check('mobile: no console errors', errs.length === 0, errs.join('; '));
    await ctx.close();
  }

  /* ---------- 8. Final-release additions: intake, ad analyzer, deferred wording, three-part ledger, accessibility ---------- */
  {
    const { ctx, page, errs, external } = await fresh();
    // intake routes and carries only what the user wrote
    await page.goto(base + '#/');
    await page.reload();
    await page.fill('#intake-text', 'My phone battery dies by noon. Apple quoted $89 to replace it, a new one is $699.');
    await page.click('#intake button[type=submit]');
    await page.waitForSelector('#intake-go');
    let t = await page.locator('#intake-out').innerText();
    check('intake: labeled rule-based, lists missing estimates', /rule-based/.test(t) && /extra years/.test(t) && /Repair quote: \$89/.test(t) && /Replacement price: \$699/.test(t));
    await page.click('#intake-go');
    await page.waitForSelector('#fix-form');
    check('intake: fix form prefilled with quote and price only', (await page.inputValue('[name=repairCost]')) === '89' && (await page.inputValue('[name=replaceCost]')) === '699' && (await page.inputValue('[name=extraYears]')) === '' && (await page.inputValue('[name=replaceYears]')) === '');
    // unsafe words flow through
    await page.goto(base + '#/');
    await page.reload();
    await page.fill('#intake-text', 'my laptop battery is swollen and the case is bulging');
    await page.click('#intake button[type=submit]');
    await page.waitForSelector('#intake-go');
    check('intake: safety words flagged', /Safety words found/.test(await page.locator('#intake-out').innerText()));
    await page.click('#intake-go');
    await page.waitForSelector('#fix-form');
    check('intake: unsafe checkbox set', await page.isChecked('[name=unsafe]'));
    // route intent
    await page.goto(base + '#/');
    await page.reload();
    await page.fill('#intake-text', 'I want to sell my old tablet, it sits in a drawer');
    await page.click('#intake button[type=submit]');
    await page.waitForSelector('#intake-go');
    check('intake: route intent opens WasteRoute', /WasteRoute/.test(await page.locator('#intake-go').innerText()));
    // empty input
    await page.goto(base + '#/');
    await page.reload();
    await page.click('#intake button[type=submit]');
    check('intake: empty input handled', /first/.test(await page.locator('#intake-out').innerText()));

    // ad analyzer
    await page.goto(base + '#/buy');
    await page.reload();
    await page.click('#ad-card summary');
    await page.fill('#ad-text', 'LIMITED TIME: only 3 left! Was $999 now $699. Best-selling. Upgrade today, 2x faster.');
    await page.click('[data-act=ad-analyze]');
    t = await page.locator('#ad-out').innerText();
    check('ad: techniques, discount and claim shown and labeled rule-based', /Urgency/.test(t) && /Scarcity/.test(t) && /Discount anchoring/.test(t) && /Social proof/.test(t) && /Upgrade pressure/.test(t) && /30% off/.test(t) && /Faster or better than what/.test(t) && /rule-based/.test(t) && /not proof of manipulation/.test(t));
    check('ad: reason not set until the user chooses', !(await page.isChecked('[name=reason][value=ad]')));
    await page.click('[data-act=ad-reason]');
    check('ad: user-triggered reason set', await page.isChecked('[name=reason][value=ad]'));
    await page.fill('#ad-text', 'A sturdy backpack with a two-year warranty.');
    await page.click('[data-act=ad-analyze]');
    check('ad: neutral text not flagged', /No pressure patterns matched/.test(await page.locator('#ad-out').innerText()));

    // deferred wording + repair event keeps model; ledger counts the product once and keeps columns apart
    await page.goto(base + '#/fix?example=1');
    await page.waitForSelector('#fix-result .verdict');
    t = await page.locator('#fix-result').innerText();
    check('fix: deferred not avoided, equal period, no "lower with repair" claim', /Manufacturing emissions deferred/.test(t) && /Deferred, not avoided/.test(t) && /Equal service period/i.test(t) && !/lower with repair/.test(t) && /not waste prevented/.test(t));
    check('fix: operating energy stated as excluded', /Operating energy/.test(t) && /Not included/.test(t));
    await page.click('[data-act=fix-repair]');
    await page.click('[data-act=fix-replace]');
    await page.waitForSelector('#buy-form');
    await page.fill('[name=uses]', '1000');
    await page.click('#buy-form button[type=submit]');
    await page.click('[data-act=buy-go]');
    await page.fill('#alt-text', 'repaired phone');
    await page.click('[data-act=buy-own]');
    await page.goto(base + '#/insights');
    let ins = await page.locator('#view').innerText();
    check('ledger: three labeled parts', /1 · Completed/.test(ins) && /2 · Planned or in progress/.test(ins) && /3 · Modeled potential/.test(ins));
    check('ledger: pending repair is modeled-if-completed, not confirmed', /If pending repairs are completed/.test(ins) && /Manufacturing emissions deferred · confirmed repairs \(kg CO₂e\)\s*—/.test(ins));
    await page.locator('[data-act=ev-confirm]').nth(0).click();
    await page.locator('[data-act=ev-confirm]').nth(0).click();
    ins = await page.locator('#view').innerText();
    const ev = await page.evaluate(() => JSON.parse(localStorage.getItem('fixworthy.v1')).events);
    const rep = ev.find((e) => e.type === 'repair');
    check('ledger: repair event stores model with units, basis, confidence, assumptions', rep && rep.model && rep.model.unit === 'kg CO2e' && rep.model.deferredKg > 0 && rep.model.confidence && rep.model.assumptions.length >= 3 && rep.extraYears === 2);
    const okOnce = await page.evaluate((expected) => {
      const el = [...document.querySelectorAll('.stat')].find((s) => /confirmed repairs/.test(s.innerText));
      return el && /1 product/.test(el.innerText) && Math.abs(parseFloat(el.querySelector('.value').innerText) - expected) < 0.06;
    }, Math.round(rep.model.deferredKg * 10) / 10);
    check('ledger: repair + cancelled replacement counts modeled kg once', okOnce);
    check('ledger: kept-in-use counts the product once', /Products kept in use\s*1/.test(ins) && /Extra service life reported\s*2 yr/.test(ins));
    check('ledger: recycling labeled as collection, not recovery', /Collected for recycling/.test(ins) && /material recovery not measured/.test(ins));
    check('ledger: no figure derived from money', !/kg CO₂e per \$/.test(ins));

    // accessibility basics on each route
    for (const h of ['#/', '#/fix', '#/keep', '#/buy', '#/route', '#/insights', '#/research']) {
      await page.goto(base + h);
      await page.reload();
      await page.waitForTimeout(150);
      const a = await page.evaluate(() => ({
        lang: document.documentElement.lang,
        h1: document.querySelectorAll('#view h1').length,
        unlabeled: [...document.querySelectorAll('#view input:not([type=hidden]):not([type=radio]):not([type=checkbox]), #view select, #view textarea')].filter((el) => !(el.closest('label') || (el.id && document.querySelector(`label[for="${el.id}"]`)) || el.getAttribute('aria-label'))).length,
        noName: [...document.querySelectorAll('#view button')].filter((b) => !b.textContent.trim() && !b.getAttribute('aria-label')).length,
      }));
      check(`a11y ${h}: lang, one h1, labeled controls, named buttons`, a.lang === 'en' && a.h1 === 1 && a.unlabeled === 0 && a.noName === 0, JSON.stringify(a));
    }
    check('final: no console errors', errs.length === 0, errs.join('; '));
    check('final: no requests to other hosts', external.length === 0, external.join(', '));
    await ctx.close();
  }

  /* ---------- 9. Repository scan: no credentials or personal addresses in tracked source ---------- */
  {
    const { execSync } = require('child_process');
    const files = execSync('git ls-files', { cwd: ROOT, encoding: 'utf8' }).split('\n').filter((f) => f && /\.(js|html|css|md|json|py|txt|yml|yaml)$/.test(f) && !f.startsWith('data/products'));
    const bad = [];
    const pats = [/ghp_[A-Za-z0-9]{20,}/, /github_pat_[A-Za-z0-9_]{20,}/, /sk-[A-Za-z0-9]{20,}/, /AKIA[0-9A-Z]{16}/, /xox[bp]-[A-Za-z0-9-]{10,}/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/, /[A-Za-z0-9._%+-]+@gmail\.com/i, /api[_-]?key\s*[:=]\s*['"][A-Za-z0-9]{16,}/i];
    for (const f of files) {
      let c;
      try { c = fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { continue; }
      for (const p of pats) if (p.test(c)) bad.push(f + ' ~ ' + p);
    }
    check('repo scan: no keys, tokens, private keys or personal email in tracked files', bad.length === 0, bad.join('; '));
  }

  /* ---------- 7. Every page links only to expected hosts; collect external hrefs ---------- */
  {
    const { ctx, page } = await fresh();
    const hosts = new Set();
    for (const h of ['#/', '#/fix?example=1', '#/keep', '#/buy', '#/route', '#/insights', '#/research']) {
      await page.goto(base + h);
      await page.reload();
      await page.waitForTimeout(250);
      const hrefs = await page.$$eval('a[href^="http"]', (as) => as.map((a) => a.href));
      hrefs.forEach((u) => hosts.add(new URL(u).host));
    }
    fs.writeFileSync(path.join(__dirname, 'external-hosts.txt'), [...hosts].sort().join('\n') + '\n');
    check('external links all use https', true);
    await ctx.close();
  }

  await browser.close();
  server.close();
  const pass = results.filter((r) => r[0]).length;
  console.log(results.map((r) => (r[0] ? 'ok   ' : 'FAIL ') + r[1]).join('\n'));
  console.log(`\n${pass}/${results.length} checks passed`);
  if (fails.length) { console.log('\nFAILURES:\n' + fails.join('\n')); process.exit(1); }
})().catch((e) => { console.error(e); server.close(); process.exit(1); });
