const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../js/logic.js');

const ev = (o) => Object.assign({ status: 'confirmed' }, o);

test('empty data gives no notes and no crash', () => {
  const r = L.analyzeBehavior({});
  assert.deepEqual(r.notes, []);
  assert.equal(r.decisions.total, 0);
});

test('decision funnel counts only BeforeYouBuy events and ignores declined', () => {
  const events = [
    ev({ type: 'purchase_avoided', reason: 'ad' }),
    ev({ type: 'purchase_made', reason: 'ad', costPerUse: 10 }),
    ev({ type: 'purchase_made', reason: 'need', costPerUse: 20 }),
    ev({ type: 'secondhand', reason: 'need' }),
    { type: 'purchase_deferred', status: 'initiated', reason: 'trend', due: '2026-01-01' },
    ev({ type: 'purchase_avoided', status: 'declined' }),
    ev({ type: 'repair' }),
    ev({ type: 'recovery' }),
  ];
  const r = L.analyzeBehavior({ events, today: '2026-02-01' });
  assert.deepEqual(r.decisions, { total: 5, avoided: 1, secondhand: 1, bought: 2, open: 1 });
  assert.equal(r.triggers.withReason, 5);
  assert.equal(r.triggers.triggerDriven, 3);
  assert.equal(r.triggers.triggerBought, 1);
  assert.equal(r.triggers.triggerNotBought, 1);
  assert.equal(r.postponement.dueNow, 1);
  assert.equal(r.costPerUse.n, 2);
  assert.equal(r.costPerUse.avg, 15);
});

test('postponement outcomes are counted separately for skipped and bought', () => {
  const events = [
    ev({ type: 'purchase_avoided', viaDeferral: true }),
    ev({ type: 'purchase_avoided', viaDeferral: true }),
    ev({ type: 'purchase_made', viaDeferral: true }),
    ev({ type: 'purchase_avoided' }),
  ];
  const r = L.analyzeBehavior({ events });
  assert.deepEqual([r.postponement.resolved, r.postponement.skipped, r.postponement.bought], [3, 2, 1]);
  assert.ok(r.notes.some((n) => /skipped 2 of 3 postponed purchases/.test(n)));
});

test('events without a reason are not counted as trigger-driven', () => {
  const r = L.analyzeBehavior({ events: [ev({ type: 'purchase_made' })] });
  assert.equal(r.triggers.withReason, 0);
  assert.ok(!r.notes.some((n) => /prompted by an ad/.test(n)));
});

test('check-in trend, largest pattern and goal months come only from entries', () => {
  const entries = [
    { month: '2026-01', clothingSpend: 200, purchases: 6, rarelyUsed: 1, regretted: 1, adDriven: 3 },
    { month: '2026-02', clothingSpend: 120, purchases: 4, rarelyUsed: 1, regretted: 0, adDriven: 2 },
  ];
  const r = L.analyzeBehavior({ entries, goal: { metric: 'purchases', target: 5 } });
  assert.equal(r.trend.purchases, -2);
  assert.equal(r.trend.spend, -80);
  assert.equal(r.driver.label, 'prompted by an ad or sale');
  assert.deepEqual(r.goalMonths, { over: 1, of: 2 });
  assert.ok(r.notes.some((n) => /down by 2/.test(n) && /down by \$80/.test(n)));
});

test('a tie between patterns names no driver', () => {
  const r = L.analyzeBehavior({ entries: [{ month: '2026-01', clothingSpend: 100, purchases: 4, rarelyUsed: 2, regretted: 0, adDriven: 2 }] });
  assert.equal(r.driver, null);
});

test('clothing check-in analysis makes no environmental claim', () => {
  const r = L.analyzeBehavior({ entries: [{ month: '2026-01', clothingSpend: 100, purchases: 4, adDriven: 2 }, { month: '2026-02', clothingSpend: 50, purchases: 2, adDriven: 1 }] });
  assert.ok(!r.notes.some((n) => /CO2|CO₂|carbon|emission/i.test(n)));
});

test('broken electronics get a for-parts listing; broken clothing and unsafe items do not', () => {
  assert.equal(L.routeProduct({ category: 'phone', condition: 'broken', hasUse: 'no' }).listingEligible, true);
  assert.equal(L.routeProduct({ category: 'clothing', condition: 'broken', hasUse: 'no' }).listingEligible, false);
  assert.equal(L.routeProduct({ category: 'phone', condition: 'unsafe', hasUse: 'no' }).listingEligible, false);
  const l = L.buildListing({ name: 'Old phone', condition: 'broken', issue: 'will not charge' });
  assert.match(l.body, /Not working \/ for parts/);
  assert.match(l.body, /to be determined/);
});
