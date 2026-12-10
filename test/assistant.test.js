'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../js/assistant.js');
const data = require('../data/products.v1.json');

test('interpret: phone battery with quote and price', () => {
  const r = A.interpretProblem('My phone battery dies by noon. Apple quoted $89 to replace it, a new one is $699.', data);
  assert.equal(r.mode, 'rule-based');
  assert.equal(r.intent, 'fix');
  assert.equal(r.category, 'phone');
  assert.equal(r.faultType, 'battery');
  assert.equal(r.amounts.repairCost, 89);
  assert.equal(r.amounts.replaceCost, 699);
  assert.equal(r.route, '#/fix');
});

test('interpret: never fills estimates or unknown values', () => {
  const r = A.interpretProblem('my laptop is slow', data);
  assert.equal(r.draft.repairCost, undefined);
  assert.equal(r.draft.replaceCost, undefined);
  assert.equal(r.draft.extraYears, undefined);
  assert.ok(r.missing.some((m) => /repair quote/.test(m)));
  assert.ok(r.missing.some((m) => /extra years/.test(m)));
});

test('interpret: ambiguous amounts stay unlabelled and unused', () => {
  const r = A.interpretProblem('it costs $50', data);
  assert.deepEqual(r.amounts.unlabelled, [50]);
  assert.equal(r.draft.repairCost, undefined);
});

test('interpret: model names are matched exactly or offered as choices, never invented', () => {
  const m = data.models.find((x) => x.cat === 'phone');
  const hit = A.interpretProblem(`my ${m.maker} ${m.name} has a dead battery`, data);
  assert.equal(hit.model.status, 'match');
  assert.equal(hit.draft.model, m.maker + ' ' + m.name);
  const sug = A.interpretProblem('my iPhone 13 battery is bad', data);
  assert.notEqual(sug.model.status, 'match');
  assert.equal(sug.draft.model, undefined);
  for (const s of sug.model.suggestions) assert.ok(data.models.some((x) => x.maker + ' ' + x.name === s));
  const none = A.interpretProblem('my zzz qqq phone is broken', data);
  assert.equal(none.model.status, 'none');
});

test('interpret: safety words set unsafe', () => {
  for (const t of ['laptop battery is swollen', 'phone smells like burning smell', 'it got very hot to the touch and is smoking']) {
    assert.equal(A.interpretProblem(t, data).unsafe, true, t);
  }
  assert.equal(A.interpretProblem('phone battery drains fast', data).unsafe, false);
});

test('interpret: intents route to the right module, fix wins ties', () => {
  assert.equal(A.interpretProblem('I want to sell my old tablet, it sits in a drawer', data).intent, 'route');
  assert.equal(A.interpretProblem('the sale ends tonight, should I buy this new phone? tempted by the ad', data).intent, 'buy');
  assert.equal(A.interpretProblem('screen cracked', data).intent, 'fix');
  assert.equal(A.interpretProblem('hello', data).intent, 'unknown');
  assert.equal(A.interpretProblem('hello', data).route, '#/fix');
});

test('interpret: empty, non-string and very long input are safe', () => {
  assert.equal(A.interpretProblem('', data).missing.length, 1);
  assert.doesNotThrow(() => A.interpretProblem(null, data));
  assert.doesNotThrow(() => A.interpretProblem(undefined));
  assert.doesNotThrow(() => A.interpretProblem(12345, data));
  assert.doesNotThrow(() => A.interpretProblem('battery '.repeat(10000), data));
});

test('interpret: works without the dataset (fallback)', () => {
  const r = A.interpretProblem('iPhone battery dies fast', null);
  assert.equal(r.category, 'phone');
  assert.equal(r.model.status, 'n/a');
});

test('interpret: HTML in input is just text (escaping is the UI job) and does not throw', () => {
  const r = A.interpretProblem('<img src=x onerror=alert(1)> phone battery', data);
  assert.equal(r.category, 'phone');
});

test('ad: flags each technique with the matched text', () => {
  const r = A.analyzeAd('Hurry! Limited time offer. Only 2 left in stock. Was $200, now $120, save 40%. Best-selling and loved by thousands of customers. Upgrade to the all-new model today.');
  const ids = r.techniques.map((t) => t.id);
  for (const id of ['urgency', 'scarcity', 'anchoring', 'social', 'upgrade']) assert.ok(ids.includes(id), id);
  assert.ok(r.techniques.every((t) => t.matches.length && t.says && t.ask));
  assert.equal(r.mode, 'rule-based');
  assert.ok(/not proof/.test(r.note));
});

test('ad: stated discount is computed from the text and labelled as the seller claim', () => {
  const r = A.analyzeAd('Was $999 now $699');
  assert.equal(r.discount.savings, 300);
  assert.ok(Math.abs(r.discount.pct - 0.3003) < 1e-3);
  assert.ok(/seller/.test(r.discount.note));
  assert.equal(A.analyzeAd('Now $699, was $999').discount, null); // the "was" figure must be followed by the current price
  assert.equal(A.analyzeAd('Was $100 now $150').discount, null);
});

test('ad: comparison claims flagged only when no baseline is stated', () => {
  const vague = A.analyzeAd('2x faster performance').claims;
  assert.ok(vague.some((c) => /than what/.test(c.issue)));
  const named = A.analyzeAd('2x faster than the previous model').claims;
  assert.ok(named.some((c) => /comparison is named/.test(c.issue)));
});

test('ad: neutral text and empty text', () => {
  const n = A.analyzeAd('A sturdy backpack with two zip pockets and a two-year warranty.');
  assert.equal(n.techniques.length, 0);
  assert.equal(n.discount, null);
  assert.equal(A.analyzeAd('').empty, true);
  assert.doesNotThrow(() => A.analyzeAd(null));
  assert.doesNotThrow(() => A.analyzeAd('x'.repeat(100000)));
});

test('ad: always returns the utility questions', () => {
  assert.equal(A.analyzeAd('anything').questions.length, 4);
});
