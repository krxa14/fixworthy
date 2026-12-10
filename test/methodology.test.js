'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../js/logic.js');

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} vs ${b}`);

test('envCompare: equal service period, deferred not avoided', () => {
  const e = L.envCompare({ newKg: 80, repairKg: 4, extraYears: 2, replaceYears: 4 });
  near(e.newSharePeriodKg, 40); // 2 of 4 years of an 80 kg device
  near(e.repairPeriodKg, 4);
  near(e.deferredKg, 36);
  assert.equal(e.periodYears, 2);
  assert.equal(e.operatingIncluded, false);
  assert.equal(e.adjustedDeferredKg, undefined);
});

test('envCompare: operating-energy delta applies only when supplied', () => {
  const e = L.envCompare({ newKg: 80, repairKg: 4, extraYears: 2, replaceYears: 4, operatingDeltaKgPerYear: 10 });
  assert.equal(e.operatingIncluded, true);
  near(e.adjustedDeferredKg, 36 - 20);
  const neg = L.envCompare({ newKg: 80, repairKg: 4, extraYears: 2, replaceYears: 4, operatingDeltaKgPerYear: -5 });
  near(neg.adjustedDeferredKg, 46);
  const blank = L.envCompare({ newKg: 80, repairKg: 4, extraYears: 2, replaceYears: 4, operatingDeltaKgPerYear: '' });
  assert.equal(blank.operatingIncluded, false);
});

test('envCompare: boundaries and invalid input return null, never a number', () => {
  for (const bad of [{ newKg: 0 }, { newKg: -1 }, { newKg: 'abc' }, { newKg: 80, extraYears: 0 }, { newKg: 80, extraYears: -1 }, { newKg: 80, replaceYears: 0 }, { newKg: 80, replaceYears: '' }]) {
    assert.equal(L.envCompare({ repairKg: 3, extraYears: 2, replaceYears: 4, ...bad }), null, JSON.stringify(bad));
  }
  assert.equal(L.envCompare({ newKg: undefined, repairKg: 1, extraYears: 2, replaceYears: 4 }), null);
});

test('envCompare: missing repair part footprint counted as zero and flagged', () => {
  const e = L.envCompare({ newKg: 80, repairKg: '', extraYears: 2, replaceYears: 4 });
  assert.equal(e.repairIncluded, false);
  near(e.deferredKg, 40);
  const z = L.envCompare({ newKg: 80, repairKg: 0, extraYears: 2, replaceYears: 4 });
  assert.equal(z.repairIncluded, true);
});

test('envCompare: repair longer than the new device life is just a larger equal-period share', () => {
  const e = L.envCompare({ newKg: 60, repairKg: 3, extraYears: 6, replaceYears: 3 });
  near(e.newSharePeriodKg, 120);
  near(e.deferredKg, 117);
});

test('envCompare: repair footprint larger than the new share gives a negative deferral', () => {
  const e = L.envCompare({ newKg: 10, repairKg: 8, extraYears: 0.5, replaceYears: 5 });
  assert.ok(e.deferredKg < 0);
});

test('assessRepair: unsafe devices get no environmental comparison', () => {
  const r = L.assessRepair({ repairCost: 50, extraYears: 2, replaceCost: 500, replaceYears: 4, newKg: 80, repairKg: 4, unsafe: true });
  assert.equal(r.verdict, 'unsafe');
  assert.equal(r.env, null);
});

test('assessRepair: passes operating delta through', () => {
  const r = L.assessRepair({ repairCost: 90, extraYears: 2, replaceCost: 700, replaceYears: 4, newKg: 80, repairKg: 4, operatingDeltaKgPerYear: 3 });
  assert.equal(r.env.operatingIncluded, true);
});

const ev = (o) => ({ id: Math.random().toString(36).slice(2), status: 'confirmed', createdAt: '2026-01-01T00:00:00Z', ...o });
const model = (kg) => ({ deferredKg: kg, periodYears: 2, unit: 'kg CO2e' });

test('ledger: repair + cancelled replacement on one product counts modeled kg and the product once', () => {
  const s = L.summarizeEvents([
    ev({ productId: 'p1', type: 'repair', extraYears: 2, model: model(36) }),
    ev({ productId: 'p1', type: 'purchase_avoided', valueUsd: 700 }),
  ]);
  assert.equal(s.retained, 1);
  assert.equal(s.modeledProducts, 1);
  near(s.modeledDeferredKgConfirmed, 36);
  near(s.extraYearsReported, 2);
  assert.equal(s.distinctProducts, 1);
  assert.equal(s.overlap, 1);
});

test('ledger: two repairs on one product use the larger modeled value once', () => {
  const s = L.summarizeEvents([
    ev({ productId: 'p1', type: 'repair', extraYears: 1, model: model(10) }),
    ev({ productId: 'p1', type: 'repair', extraYears: 2, model: model(36) }),
  ]);
  near(s.modeledDeferredKgConfirmed, 36);
  near(s.extraYearsReported, 2);
});

test('ledger: pending repairs are a separate column and never added to confirmed', () => {
  const s = L.summarizeEvents([
    ev({ productId: 'p1', type: 'repair', status: 'initiated', extraYears: 2, model: model(36) }),
    ev({ productId: 'p2', type: 'repair', extraYears: 1, model: model(10) }),
  ]);
  near(s.modeledDeferredKgConfirmed, 10);
  near(s.modeledDeferredKgPending, 36);
  assert.equal(s.modeledProductsPending, 1);
});

test('ledger: a product confirmed later leaves the pending column', () => {
  const s = L.summarizeEvents([
    ev({ productId: 'p1', type: 'repair', status: 'initiated', model: model(36) }),
    ev({ productId: 'p1', type: 'repair', model: model(30) }),
  ]);
  near(s.modeledDeferredKgPending, 0);
  near(s.modeledDeferredKgConfirmed, 30);
});

test('ledger: declined events count nowhere', () => {
  const s = L.summarizeEvents([ev({ productId: 'p1', type: 'repair', status: 'declined', model: model(36), extraYears: 2 })]);
  assert.equal(s.retained, 0);
  assert.equal(s.modeledProducts, 0);
  assert.equal(s.modeledProductsPending, 0);
  assert.equal(s.extraYearsReported, 0);
});

test('ledger: events without a model add no kg figure (missing footprint data)', () => {
  const s = L.summarizeEvents([ev({ productId: 'p1', type: 'repair', extraYears: 2 })]);
  assert.equal(s.repairs, 1);
  assert.equal(s.modeledProducts, 0);
  assert.equal(s.modeledDeferredKgConfirmed, 0);
});

test('ledger: postponement is open and is not cancellation', () => {
  const open = L.summarizeEvents([ev({ productId: 'p1', type: 'purchase_deferred', status: 'initiated', due: '2026-02-01' })]);
  assert.equal(open.postponed, 1);
  assert.equal(open.cancelled, 0);
  assert.equal(open.avoided, 0);
  const done = L.summarizeEvents([ev({ productId: 'p1', type: 'purchase_avoided' })]);
  assert.equal(done.cancelled, 1);
  assert.equal(done.postponed, 0);
});

test('ledger: resale proceeds are money only, listings are not transfers, recycling is not recovery', () => {
  const s = L.summarizeEvents([
    ev({ productId: 'p1', type: 'recovery', proceedsUsd: 120 }),
    ev({ productId: 'p2', type: 'recovery', status: 'initiated' }),
    ev({ productId: 'p3', type: 'recycle' }),
  ]);
  assert.equal(s.transferred, 1);
  assert.equal(s.listedOrScheduled, 1);
  assert.equal(s.recycled, 1);
  assert.equal(s.resaleProceeds, 120);
  assert.equal(s.modeledDeferredKgConfirmed, 0);
  assert.equal(s.retained, 0);
});

test('ledger: empty and malformed input do not throw', () => {
  const s = L.summarizeEvents([]);
  assert.equal(s.retained, 0);
  assert.equal(s.extraYearsReported, 0);
  assert.doesNotThrow(() => L.summarizeEvents([ev({ type: 'repair', extraYears: 'abc', model: { deferredKg: 'x' } })]));
});

test('routing: reuse options precede recycling; repurposing is offered before recycling for working items', () => {
  const r = L.routeProduct({ category: 'phone', condition: 'working', hasUse: 'no' });
  const ids = r.routes.map((x) => x.id);
  assert.ok(ids.indexOf('resale') < ids.indexOf('repurpose'));
  assert.ok(ids.indexOf('repurpose') < ids.indexOf('recycle'));
  assert.equal(ids[ids.length - 1], 'recycle');
});
