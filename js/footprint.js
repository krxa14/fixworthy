/* Fixworthy — footprint lookup from the bundled Boavizta-derived dataset (data/products.v1.json).
 * Pure functions. Depends on engine.js (FW). Browser: window.Footprint. Node: require().
 * Every result says where the figure came from, its unit, and how sure it is.
 * Nothing is invented: unmatched, uncovered or unloaded cases return an explicit status. */
(function (root, factory) {
  const FW = typeof module === 'object' && module.exports ? require('./engine.js') : root.FW;
  const api = factory(FW);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Footprint = api;
})(typeof self !== 'undefined' ? self : this, function (FW) {
  'use strict';

  /** Device types the dataset covers. Anything else gets status 'uncovered'. */
  const COVERED = ['phone', 'tablet', 'laptop', 'desktop', 'monitor'];
  const UNIT = 'kg CO2e';

  const norm = (s) => String(s == null ? '' : s).normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();

  /** Exact (case/space-insensitive) match on "Maker Name". Returns { status, model? } where status is empty | match | nomatch. */
  function findModel(data, cat, text) {
    const q = norm(text);
    if (!q) return { status: 'empty' };
    const m = data.models.find((x) => x.cat === cat && norm(x.maker + ' ' + x.name) === q);
    return m ? { status: 'match', model: m } : { status: 'nomatch' };
  }

  /** Models of one category, as display strings for a datalist. */
  function modelNames(data, cat) {
    return data.models.filter((m) => m.cat === cat).map((m) => m.maker + ' ' + m.name);
  }

  /**
   * Resolve the making footprint for a device.
   *   status: 'unavailable' (dataset not loaded) | 'uncovered' (type not in dataset)
   *         | 'model' (matched a manufacturer sheet) | 'category' (typed model not found or none typed: median of the type)
   * Results carry: label, embodiedKg, unit, range (category only), partKg, partShare, partConfidence,
   * confidence, lifeAssumed, year, url, weightKg, weightSource, sources, lookup.
   */
  function resolve(data, input) {
    if (!data) return { status: 'unavailable', unit: UNIT };
    const cat = input.cat;
    if (!COVERED.includes(cat)) return { status: 'uncovered', unit: UNIT, cat };

    const lookup = findModel(data, cat, input.model);
    const modelName = lookup.status === 'match' ? lookup.model.maker + ' ' + lookup.model.name : null;
    const p = FW.profile(data, cat, modelName);
    const share = FW.partShare(data, cat, input.fault);
    const catInfo = data.categories[cat];

    let weightKg = null;
    let weightSource = null;
    if (p.isModel && lookup.model.kg) { weightKg = lookup.model.kg; weightSource = 'manufacturer sheet'; }
    else if (catInfo.weight) { weightKg = catInfo.weight.value; weightSource = 'typical ' + catInfo.label.toLowerCase(); }

    return {
      status: p.isModel ? 'model' : 'category',
      lookup: lookup.status, // empty | match | nomatch
      cat,
      label: p.label,
      embodiedKg: p.embodied,
      unit: UNIT,
      range: p.range || null, // [p25, p75] of the category's manufacturer reports
      nReports: p.isModel ? null : catInfo.n,
      partShare: share.value,
      partKg: p.embodied * share.value,
      partConfidence: share.conf,
      confidence: FW.minConf(p.conf, share.value ? share.conf : 'high'),
      lifeAssumed: p.life,
      useShare: p.isModel && lookup.model.use_ratio != null ? lookup.model.use_ratio : null, // share of lifetime footprint from use, per the sheet
      year: p.year || null,
      url: p.url || null,
      weightKg,
      weightSource,
      sources: {
        footprint: data.sources.boavizta,
        part: share.value ? data.sources.fairphone3 : null,
      },
    };
  }

  /** Plain-language explanation of a resolve() result for the UI. Escaping is the caller's job. */
  function describe(fp) {
    switch (fp.status) {
      case 'unavailable': return 'The footprint dataset could not be loaded, so no automatic figure is shown. You can still enter your own figure below.';
      case 'uncovered': return 'The dataset does not cover this device type, so no automatic figure is shown. Enter a manufacturer figure below to get an environmental comparison.';
      case 'model': return 'Manufacturer sheet for ' + fp.label + (fp.year ? ' (' + fp.year + ')' : '') + '.';
      default:
        return fp.lookup === 'nomatch'
          ? 'That model is not in the dataset. Using the median of ' + fp.nReports + ' manufacturer reports for this device type.'
          : 'No model chosen. Using the median of ' + fp.nReports + ' manufacturer reports for this device type.';
    }
  }

  return { COVERED, UNIT, norm, findModel, modelNames, resolve, describe };
});
