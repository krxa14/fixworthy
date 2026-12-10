const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const FW = require('../js/engine.js');
const FP = require('../js/footprint.js');
const L = require('../js/logic.js');

const data = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/products.v1.json'), 'utf8'));
const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} !~ ${b}`);

/* ---------------- dataset integrity ---------------- */
test('dataset: exactly 1,004 manufacturer records, no duplicates', () => {
  assert.equal(data.models.length, 1004);
  const keys = new Set(data.models.map((m) => `${m.maker}|${m.name}|${m.cat}`));
  assert.equal(keys.size, 1004);
});

test('dataset: schema, units and sanity on every record', () => {
  for (const m of data.models) {
    assert.ok(m.maker && m.name && m.cat in data.categories, 'maker/name/cat');
    assert.ok(m.total > 0 && m.embodied > 0 && m.embodied <= m.total, `embodied<=total ${m.name}`);
    assert.ok(m.use_ratio >= 0 && m.use_ratio <= 1, 'use_ratio');
    close(m.embodied, m.total * (1 - m.use_ratio), 0.08 * m.total);
    assert.ok(/^https:\/\//.test(m.url), 'source url');
    assert.ok(m.year >= 2015 && m.year <= 2023, 'year');
  }
});

test('dataset: category medians reproduce from records (reports from 2019 on)', () => {
  for (const [cat, c] of Object.entries(data.categories)) {
    const xs = data.models.filter((m) => m.cat === cat && m.year >= 2019).map((m) => m.embodied);
    assert.equal(xs.length, c.n, `${cat} n`);
    close(median(xs), c.embodied.median, 0.06);
    assert.equal(c.embodied.unit, 'kg CO2e');
  }
});

test('dataset: provenance declares Boavizta ODbL source', () => {
  assert.match(data.sources.boavizta.license, /ODbL/);
  assert.match(data.sources.boavizta.url, /Boavizta\/environmental-footprint-data/);
});

/* ---------------- lookups ---------------- */
test('lookup: exact model matches, case and spacing insensitive', () => {
  const m = data.models.find((x) => x.cat === 'phone');
  const fp = FP.resolve(data, { cat: 'phone', model: '  ' + (m.maker + ' ' + m.name).toUpperCase().replace(/ /g, '   '), fault: 'battery' });
  assert.equal(fp.status, 'model');
  assert.equal(fp.embodiedKg, m.embodied);
  assert.equal(fp.unit, 'kg CO2e');
  assert.equal(fp.url, m.url);
  assert.equal(fp.confidence, 'medium'); // part share is medium confidence for phones, min(high, medium)
  close(fp.partKg, m.embodied * data.part_share.value);
});

test('lookup: unmatched model falls back to category median and says so', () => {
  const fp = FP.resolve(data, { cat: 'laptop', model: 'Acme Imaginary 9000', fault: 'screen' });
  assert.equal(fp.status, 'category');
  assert.equal(fp.lookup, 'nomatch');
  assert.equal(fp.embodiedKg, data.categories.laptop.embodied.median);
  assert.deepEqual(fp.range, [data.categories.laptop.embodied.p25, data.categories.laptop.embodied.p75]);
  assert.match(FP.describe(fp), /not in the dataset/);
});

test('lookup: no model typed uses category median, flagged differently', () => {
  const fp = FP.resolve(data, { cat: 'tablet', model: '', fault: 'battery' });
  assert.equal(fp.status, 'category');
  assert.equal(fp.lookup, 'empty');
  assert.match(FP.describe(fp), /No model chosen/);
});

test('lookup: a model typed under the wrong device type does not match', () => {
  const phone = data.models.find((x) => x.cat === 'phone');
  const fp = FP.resolve(data, { cat: 'laptop', model: phone.maker + ' ' + phone.name });
  assert.equal(fp.lookup, 'nomatch');
});

test('lookup: uncovered type and missing dataset are explicit, never a number', () => {
  const u = FP.resolve(data, { cat: 'audio', model: 'x' });
  assert.equal(u.status, 'uncovered');
  assert.equal(u.embodiedKg, undefined);
  const n = FP.resolve(null, { cat: 'phone' });
  assert.equal(n.status, 'unavailable');
  assert.equal(n.embodiedKg, undefined);
  assert.match(FP.describe(n), /could not be loaded/);
});

test('lookup: no-parts fault means zero part footprint; non-phone part share is low confidence', () => {
  assert.equal(FP.resolve(data, { cat: 'phone', model: '', fault: 'noparts' }).partKg, 0);
  assert.equal(FP.resolve(data, { cat: 'laptop', model: '', fault: 'battery' }).partConfidence, 'low');
});

test('lookup: weight source is stated; model without weight uses typical weight', () => {
  const noKg = data.models.find((m) => m.cat === 'laptop' && !m.kg);
  const fp = FP.resolve(data, { cat: 'laptop', model: noKg.maker + ' ' + noKg.name });
  assert.equal(fp.status, 'model');
  assert.match(fp.weightSource, /typical/);
  const withKg = data.models.find((m) => m.cat === 'laptop' && m.kg);
  assert.equal(FP.resolve(data, { cat: 'laptop', model: withKg.maker + ' ' + withKg.name }).weightSource, 'manufacturer sheet');
});

test('every model in the dataset resolves to itself', () => {
  for (const m of data.models) {
    const fp = FP.resolve(data, { cat: m.cat, model: m.maker + ' ' + m.name, fault: 'part' });
    assert.equal(fp.status, 'model', m.name);
    assert.equal(fp.embodiedKg, m.embodied);
  }
});

/* ---------------- footprint feeds the cost comparison ---------------- */
test('dataset figure flows into assessRepair env; same arithmetic as original engine', () => {
  const fp = FP.resolve(data, { cat: 'phone', model: '', fault: 'battery' });
  const r = L.assessRepair({ repairCost: 90, replaceCost: 700, extraYears: 2, replaceYears: 3, newKg: fp.embodiedKg, repairKg: fp.partKg });
  const orig = FW.fixOrReplace(data, { cat: 'phone', model: null, fault: 'battery', repairCost: 90, newPrice: 700, extraYears: 2, newLife: 3 });
  close(r.env.diffKg * 2, orig.avoidedKg, 1e-6); // per-year difference x years kept = original avoided kg
  assert.equal(r.env.repairIncluded, true);
});

test('safety flag removes the environmental benefit as well as the cost verdict', () => {
  const r = L.assessRepair({ repairCost: 90, replaceCost: 700, extraYears: 2, replaceYears: 4, newKg: 60, repairKg: 4, unsafe: true });
  assert.equal(r.verdict, 'unsafe');
  assert.equal(r.env, null);
});

test('keep longer: yearly footprint falls with each extra year', () => {
  const k = FW.keepLonger(data, 'phone', null, 3, [1, 2, 3, 4, 5]);
  for (let i = 1; i < k.rows.length; i++) assert.ok(k.rows[i].kgPerYear < k.rows[i - 1].kgPerYear);
  assert.ok(k.next < k.now);
});
