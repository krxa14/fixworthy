/* Fixworthy calculation engine. Pure functions, no DOM. Browser: window.FW. Node: require(). */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FW = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const FAULTS = {
    battery: { label: 'Battery', part: true },
    screen: { label: 'Screen or display', part: true },
    part: { label: 'Other part (port, camera, keyboard, fan…)', part: true },
    noparts: { label: 'No parts (software, cleaning, reseat)', part: false },
  };

  /** Footprint profile of the device: a specific model if given, else the category median. */
  function profile(data, cat, modelName) {
    const c = data.categories[cat];
    if (!c) throw new Error('unknown category: ' + cat);
    const m = modelName ? data.models.find((x) => x.cat === cat && (x.maker + ' ' + x.name) === modelName) : null;
    if (m) {
      return {
        cat, label: m.maker + ' ' + m.name, isModel: true,
        embodied: m.embodied,
        usePerYear: (m.total * m.use_ratio) / (m.life || c.life.value),
        life: m.life || c.life.value,
        kg: m.kg || c.weight.value,
        conf: 'high', url: m.url, year: m.year,
      };
    }
    return {
      cat, label: 'typical ' + c.label.toLowerCase(), isModel: false,
      embodied: c.embodied.median, range: [c.embodied.p25, c.embodied.p75],
      usePerYear: c.use_per_year.value,
      life: c.life.value, kg: c.weight.value,
      conf: 'medium', url: null, year: null,
    };
  }

  function partShare(data, cat, fault) {
    if (!FAULTS[fault] || !FAULTS[fault].part) return { value: 0, conf: 'high' };
    const ps = data.part_share;
    return { value: ps.value, conf: cat === 'phone' || cat === 'tablet' ? ps.confidence_phone : ps.confidence_other };
  }

  /**
   * Repair vs replace.
   * input: { cat, model, fault, repairCost, newPrice, extraYears, newLife?, updates (bool) }
   * Repairing delays buying a new device by extraYears. The avoided footprint is the share of a new
   * device's embodied footprint that those years would have used up, minus the footprint of the part.
   */
  function fixOrReplace(data, input) {
    const p = profile(data, input.cat, input.model);
    const E = Math.max(0.25, +input.extraYears || 0);
    const L = Math.max(1, +input.newLife || p.life);
    const share = partShare(data, input.cat, input.fault);
    const partKg = p.embodied * share.value;
    const avoidedKg = (p.embodied * E) / L - partKg;
    const R = Math.max(0, +input.repairCost || 0);
    const N = Math.max(0, +input.newPrice || 0);
    const repairPerYear = R / E;
    const newPerYear = N > 0 ? N / L : null;
    const moneySaved = newPerYear == null ? null : newPerYear * E - R;
    const ewasteKg = p.kg ? (p.kg * E) / L : null;
    const greener = avoidedKg > 0;
    const cheaper = moneySaved == null ? null : moneySaved >= 0;
    let verdict;
    if (N > 0 && R >= N) verdict = 'replace-cost';
    else if (greener && cheaper !== false) verdict = 'repair';
    else if (greener && cheaper === false) verdict = 'close';
    else verdict = 'replace';
    const warnUpdates = input.updates === false && (input.cat === 'phone' || input.cat === 'tablet' || input.cat === 'laptop');
    return {
      profile: p, E, L, partKg, partConf: share.conf, avoidedKg, newNowKg: p.embodied,
      repairPerYear, newPerYear, moneySaved, ewasteKg, verdict, warnUpdates,
      confidence: minConf(p.conf, share.value ? share.conf : 'high', 'medium'), // 'medium': lifetime assumption
    };
  }

  /** Yearly footprint for keeping a device Y years: embodied spread over Y + use phase per year. */
  function perYear(p, years) {
    return p.embodied / years + p.usePerYear;
  }

  function keepLonger(data, cat, model, years, range) {
    const p = profile(data, cat, model);
    const ys = range || [2, 3, 4, 5, 6, 7, 8];
    const rows = ys.map((y) => ({ years: y, kgPerYear: perYear(p, y) }));
    const now = perYear(p, years);
    const next = perYear(p, years + 1);
    return { profile: p, rows, now, next, cutNextPct: ((now - next) / now) * 100, savedNextKg: now - next };
  }

  /** New vs refurbished, using ADEME's range of annual impact avoided. */
  function refurb(data, cat, model, priceNew, priceRefurb) {
    const p = profile(data, cat, model);
    const r = data.categories[cat].refurb_avoided;
    if (!r) return { profile: p, covered: false };
    const [lifeNew, lifeRef] = r.lives;
    const annualNew = perYear(p, lifeNew);
    const avoidedLow = annualNew * r.range[0];
    const avoidedHigh = annualNew * r.range[1];
    const N = +priceNew || 0, Rf = +priceRefurb || 0;
    return {
      profile: p, covered: true, lifeNew, lifeRef, annualNew,
      annualRefurbHigh: annualNew - avoidedLow, annualRefurbLow: annualNew - avoidedHigh,
      avoidedLow, avoidedHigh, pctLow: r.range[0] * 100, pctHigh: r.range[1] * 100,
      costPerYearNew: N ? N / lifeNew : null, costPerYearRefurb: Rf ? Rf / lifeRef : null,
    };
  }

  const CONF = { low: 0, medium: 1, high: 2 };
  function minConf(...cs) {
    const v = cs.filter(Boolean).map((c) => CONF[c]);
    return ['low', 'medium', 'high'][Math.min(...v)];
  }

  function repairLink(cat, model, fault) {
    const q = (model || data_label(cat)) + (fault && FAULTS[fault] && fault !== 'noparts' ? ' ' + FAULTS[fault].label.split(' ')[0].toLowerCase() + ' replacement' : '');
    return 'https://www.ifixit.com/Search?query=' + encodeURIComponent(q.trim());
  }
  function data_label(cat) {
    return { phone: 'phone', tablet: 'tablet', laptop: 'laptop', desktop: 'desktop computer', monitor: 'monitor' }[cat] || cat;
  }

  function round(n, d) { const m = Math.pow(10, d == null ? 1 : d); return Math.round(n * m) / m; }
  function fmtKg(kg) {
    if (kg == null || !isFinite(kg)) return '—';
    const a = Math.abs(kg);
    if (a < 1) return Math.round(kg * 1000) + ' g';
    if (a < 100) return round(kg, 1) + ' kg';
    return Math.round(kg).toLocaleString('en-US') + ' kg';
  }
  function fmtMoney(v, cur) {
    if (v == null || !isFinite(v)) return '—';
    return (v < 0 ? '−' : '') + (cur || '') + Math.round(Math.abs(v)).toLocaleString('en-US');
  }
  function fmtYears(y) { return round(y, 1) + (y === 1 ? ' year' : ' years'); }

  function summary(res, input, cur) {
    const p = res.profile;
    const v = { repair: 'Repair it', close: 'Repair is greener; replacing is cheaper per year', replace: 'Replace it', 'replace-cost': 'Repair costs as much as new' }[res.verdict];
    return [
      'Fixworthy check: ' + v,
      'Device: ' + p.label + (input.fault ? ', fault: ' + FAULTS[input.fault].label : ''),
      'Repairing and keeping it ' + fmtYears(res.E) + ' more avoids about ' + fmtKg(res.avoidedKg) + ' CO2e (estimate, confidence ' + res.confidence + ').',
      'A new one: ' + fmtKg(res.newNowKg) + ' CO2e to make, spread over ' + fmtYears(res.L) + '. Replacement part: about ' + fmtKg(res.partKg) + '.',
      res.moneySaved == null ? '' : 'Money: repair ' + fmtMoney(res.repairPerYear, cur) + '/yr vs new ' + fmtMoney(res.newPerYear, cur) + '/yr; ' + (res.moneySaved >= 0 ? 'saves ' : 'costs ') + fmtMoney(Math.abs(res.moneySaved), cur) + ' over ' + fmtYears(res.E) + '.',
      res.ewasteKg ? 'E-waste delayed: about ' + fmtKg(res.ewasteKg) + '.' : '',
      'Estimates from manufacturer footprint reports (Boavizta) and the Fairphone 3 LCA. Not a guarantee.',
    ].filter(Boolean).join('\n');
  }

  return { FAULTS, profile, partShare, fixOrReplace, perYear, keepLonger, refurb, repairLink, minConf, round, fmtKg, fmtMoney, fmtYears, summary };
});
