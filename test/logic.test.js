const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../js/logic.js');

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} !~ ${b}`);

test('repair economics match the research example', () => {
  const r = L.assessRepair({ repairCost: 90, replaceCost: 700, extraYears: 2, replaceYears: 4 });
  assert.equal(r.valid, true);
  close(r.repairAnnual, 45);
  close(r.newAnnual, 175);
  close(r.diffRepairVsNew, 130);
  close(r.breakEvenYears, 90 / 175);
  assert.equal(r.verdict, 'repair');
});

test('replace wins when repair is dear and short-lived', () => {
  const r = L.assessRepair({ repairCost: 400, replaceCost: 500, extraYears: 1, replaceYears: 5 });
  assert.equal(r.verdict, 'new');
  assert.ok(r.cautions.some((c) => /over half/.test(c)));
});

test('close call within 10%', () => {
  const r = L.assessRepair({ repairCost: 100, replaceCost: 400, extraYears: 1, replaceYears: 4.2 });
  assert.equal(r.verdict, 'close');
});

test('refurbished option can win', () => {
  const r = L.assessRepair({ repairCost: 300, replaceCost: 800, extraYears: 1, replaceYears: 4, refurbCost: 300, refurbYears: 3 });
  assert.equal(r.best.id, 'refurb');
});

test('safety flag overrides cost verdict, flags lower confidence', () => {
  const r = L.assessRepair({ repairCost: 50, replaceCost: 700, extraYears: 2, replaceYears: 4, unsafe: true });
  assert.equal(r.verdict, 'unsafe');
  const r2 = L.assessRepair({ repairCost: 50, replaceCost: 700, extraYears: 2, replaceYears: 4, partsUncertain: true });
  assert.equal(r2.confidence, 'low');
});

test('invalid input rejected, not NaN', () => {
  assert.equal(L.assessRepair({ repairCost: '', replaceCost: 700, extraYears: 2, replaceYears: 4 }).valid, false);
  assert.equal(L.assessRepair({ repairCost: 10, replaceCost: 0, extraYears: 2, replaceYears: 4 }).valid, false);
  assert.equal(L.assessRepair({ repairCost: 10, replaceCost: 100, extraYears: 0, replaceYears: 4 }).valid, false);
});

test('env comparison only with user-supplied figure; flags missing repair footprint', () => {
  assert.equal(L.envCompare({ newKg: '', repairKg: '', extraYears: 2, replaceYears: 4 }), null);
  const e = L.envCompare({ newKg: 80, repairKg: '', extraYears: 2, replaceYears: 4 });
  assert.equal(e.repairIncluded, false);
  close(e.newAnnualKg, 20);
  const e2 = L.envCompare({ newKg: 80, repairKg: 4, extraYears: 2, replaceYears: 4 });
  assert.equal(e2.repairIncluded, true);
  close(e2.diffKg, 18);
});

test('purchase: ad-driven with alternative → pause; cost per use', () => {
  const r = L.assessPurchase({ price: 60, uses: 5, reason: 'ad', ownsAlt: 'yes', category: 'clothing' });
  assert.equal(r.level, 'pause');
  close(r.costPerUse, 12);
  close(r.expenditureAvoided, 60);
});

test('purchase: genuine need, nothing owned → proceed; broken electronics → repair-first', () => {
  assert.equal(L.assessPurchase({ price: 120, uses: 200, reason: 'need', ownsAlt: 'no', category: 'other' }).level, 'proceed');
  assert.equal(L.assessPurchase({ price: 700, uses: 1000, reason: 'replace', ownsAlt: 'no', category: 'phone' }).level, 'repair-first');
  assert.equal(L.assessPurchase({ price: 40, uses: 50, reason: 'need', ownsAlt: 'unsure', category: 'other' }).level, 'check');
});

test('purchase: enjoyment is not treated as manipulation', () => {
  assert.equal(L.assessPurchase({ price: 40, uses: 50, reason: 'enjoy', ownsAlt: 'no', category: 'other' }).level, 'proceed');
});

test('wait-day defaults scale with price', () => {
  assert.equal(L.suggestedWaitDays(10), 1);
  assert.equal(L.suggestedWaitDays(60), 3);
  assert.equal(L.suggestedWaitDays(150), 7);
  assert.equal(L.suggestedWaitDays(800), 14);
});

test('consumption derivation and validation', () => {
  const d = L.deriveConsumption({ totalSpend: 600, clothingSpend: 150, purchases: 5, rarelyUsed: 2, regretted: 1, adDriven: 3 });
  assert.equal(d.valid, true);
  close(d.annualProjection, 1800);
  close(d.concentration, 0.25);
  close(d.avgPrice, 30);
  close(d.underutilization, 0.4);
  close(d.regretSpendEstimate, 30);
  close(d.adShare, 0.6);
  assert.equal(L.deriveConsumption({ clothingSpend: 100, purchases: 2, regretted: 3 }).valid, false);
});

test('goal progress', () => {
  const entries = [
    { month: '2026-10', purchases: 8, clothingSpend: 200 },
    { month: '2026-11', purchases: 4, clothingSpend: 90 },
  ];
  const g = L.goalProgress(entries, { metric: 'purchases', target: 5 });
  assert.equal(g.atOrUnderGoal, true);
  assert.equal(g.changeSinceFirst, -4);
  assert.equal(L.goalProgress([], { metric: 'purchases', target: 5 }), null);
});

test('routing: safety first, use means keep, working → resale first, broken → repair check', () => {
  assert.equal(L.routeProduct({ category: 'phone', condition: 'unsafe', hasUse: 'no' }).routes[0].id, 'hazard');
  assert.equal(L.routeProduct({ category: 'phone', condition: 'working', hasUse: 'yes' }).routes[0].id, 'keep');
  const w = L.routeProduct({ category: 'phone', condition: 'working', hasUse: 'no' });
  assert.equal(w.routes[0].id, 'resale');
  assert.equal(w.routes[w.routes.length - 1].id, 'recycle'); // recycling last
  assert.equal(w.dataWipe, true);
  assert.equal(w.listingEligible, true);
  const b = L.routeProduct({ category: 'computer', condition: 'broken', hasUse: 'no' });
  assert.equal(b.routes[0].id, 'repair');
  assert.equal(L.routeProduct({ category: 'computer', condition: 'broken', hasUse: 'yes' }).routes[0].id, 'repair');
  const c = L.routeProduct({ category: 'clothing', condition: 'working', hasUse: 'no' });
  assert.equal(c.dataWipe, false);
});

test('listing never invents price or repairs', () => {
  const l = L.buildListing({ name: 'Wireless headphones', condition: 'working', issue: 'Reduced battery runtime', includes: 'charging cable' });
  assert.match(l.body, /to be determined using comparable listings/);
  assert.doesNotMatch(l.body, /Repair history/);
  assert.doesNotMatch(l.body, /factory settings/);
  assert.match(l.body, /Not professionally tested/);
  assert.match(l.comparablesUrl, /LH_Sold=1/);
  const p = L.buildListing({ name: 'X', condition: 'minor', price: '45', wiped: true });
  assert.match(p.body, /\$45\.00/);
  assert.match(p.body, /factory settings/);
});

test('smartphone scenario matches research example; pilot scenario', () => {
  const s = L.smartphoneScenario({ transactions: 1000, grams: 180, displacement: 0.4 });
  close(s.displaced, 400);
  close(s.massKg, 180);
  const p = L.pilotScenario({ assessments: 1000, cancelRate: 15, avgValue: 60 });
  close(p.avoided, 150);
  close(p.spendAvoided, 9000);
});

test('ledger counts only confirmed and de-duplicates per product', () => {
  const events = [
    { id: '1', productId: 'p1', type: 'repair', status: 'confirmed' },
    { id: '2', productId: 'p1', type: 'purchase_avoided', status: 'confirmed', valueUsd: 700 },
    { id: '3', productId: 'p2', type: 'recovery', status: 'confirmed', proceedsUsd: 120 },
    { id: '4', productId: 'p3', type: 'recycle', status: 'initiated' },
    { id: '5', productId: 'p4', type: 'purchase_avoided', status: 'declined', valueUsd: 50 },
    { id: '6', type: 'purchase_made', status: 'confirmed' },
  ];
  const s = L.summarizeEvents(events);
  assert.equal(s.confirmedOutcomes, 3);
  assert.equal(s.distinctProducts, 2);
  assert.equal(s.overlap, 1);
  assert.equal(s.pending, 1);
  assert.equal(s.expenditureAvoided, 700);
  assert.equal(s.resaleProceeds, 120);
  assert.equal(s.recycled, 0);
});
