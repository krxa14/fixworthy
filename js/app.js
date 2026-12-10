/* Fixworthy — UI. Hash router, no framework, no build step. */
(function () {
  'use strict';
  const L = window.Logic;
  const S = window.Store;
  const FP = window.Footprint;
  const FWE = window.FW;
  const view = document.getElementById('view');

  /* Footprint dataset: loaded lazily, once. If it fails, every footprint feature degrades to manual entry. */
  let DATA = null;
  let dataPromise = null;
  let dataError = null;
  function loadData() {
    if (!dataPromise) {
      dataPromise = fetch('data/products.v1.json')
        .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then((d) => { DATA = d; return d; })
        .catch((e) => { DATA = null; dataError = e.message; return null; });
    }
    return dataPromise;
  }

  /* ---------------------------------------------------------------- helpers */
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const usd = (n, d = 2) => (Number.isFinite(n) ? n.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: d, maximumFractionDigits: d }) : '—');
  const pct = (n) => (n == null || !Number.isFinite(n) ? '—' : Math.round(n * 100) + '%');
  const yrs = (n) => (Math.round(n * 10) / 10).toString();
  const months = (y) => Math.round(y * 12);
  const today = () => new Date().toISOString().slice(0, 10);
  const addDays = (d) => { const x = new Date(); x.setDate(x.getDate() + d); return x.toISOString().slice(0, 10); };
  const val = (v) => (v == null ? '' : v);

  const CATS = [
    ['phone', 'Smartphone'],
    ['computer', 'Laptop / tablet / computer'],
    ['audio', 'Headphones / audio'],
    ['otherElectronic', 'Other electronics'],
    ['clothing', 'Clothing / footwear'],
    ['household', 'Other household item'],
  ];
  const catLabel = (id) => (CATS.find((c) => c[0] === id) || [0, 'Item'])[1];

  // Device types for Fix or Replace / Keep It Longer. The first five are covered by the footprint dataset.
  const DEVICE_CATS = [
    ['phone', 'Smartphone'], ['tablet', 'Tablet'], ['laptop', 'Laptop'], ['desktop', 'Desktop computer'], ['monitor', 'Monitor'],
    ['audio', 'Headphones / audio (no dataset)'], ['otherElectronic', 'Other electronics (no dataset)'],
  ];
  const fixCat = (c) => (DEVICE_CATS.some((d) => d[0] === c) ? c : c === 'computer' ? 'laptop' : 'phone');
  // WasteRoute and BeforeYouBuy use broader categories.
  const generalCat = (c) => ({ tablet: 'computer', laptop: 'computer', desktop: 'computer', monitor: 'otherElectronic' }[c] || c);
  const FAULT_OPTIONS = Object.entries(FWE.FAULTS).map(([k, f]) => [k, f.label]);
  const AS = window.Assistant;
  const kg = (n) => (Number.isFinite(n) ? FWE.fmtKg(n) : '—');
  const fillModels = (el, cat) => {
    if (!el) return;
    el.innerHTML = DATA && FP.COVERED.includes(cat) ? FP.modelNames(DATA, cat).map((n) => `<option value="${esc(n)}"></option>`).join('') : '';
  };

  const field = (label, name, o = {}) => {
    const { type = 'text', value = '', hint = '', attrs = '' } = o;
    return `<label class="field"><span>${label}</span><input type="${type}" name="${name}" value="${esc(value)}" ${attrs}>${hint ? `<small>${hint}</small>` : ''}</label>`;
  };
  const select = (label, name, options, value) =>
    `<label class="field"><span>${label}</span><select name="${name}">${options
      .map(([v, t]) => `<option value="${v}" ${v === value ? 'selected' : ''}>${esc(t)}</option>`)
      .join('')}</select></label>`;
  const radios = (legend, name, options, value, inline = false) =>
    `<fieldset><legend>${legend}</legend><div class="${inline ? 'choices-inline' : ''}">${options
      .map(([v, t, hint]) => `<label class="choice"><input type="radio" name="${name}" value="${v}" ${v === value ? 'checked' : ''} required><span>${t}${hint ? `<br><small>${hint}</small>` : ''}</span></label>`)
      .join('')}</div></fieldset>`;
  const check = (label, name, checked) => `<label class="choice"><input type="checkbox" name="${name}" ${checked ? 'checked' : ''}><span>${label}</span></label>`;

  const readForm = (form) => {
    const o = {};
    new FormData(form).forEach((v, k) => { o[k] = v; });
    form.querySelectorAll('input[type=checkbox]').forEach((c) => { o[c.name] = c.checked; });
    return o;
  };

  let toastTimer;
  function toast(msg) {
    document.querySelectorAll('.toast').forEach((t) => t.remove());
    const t = document.createElement('div');
    t.className = 'toast';
    t.setAttribute('role', 'status');
    t.textContent = msg;
    document.body.appendChild(t);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.remove(), 2600);
  }

  const linkBtns = (links) => links.map((l) => `<a class="btn secondary sm" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${esc(l.label)} ↗</a>`).join('');

  function journeyBar(extra = '') {
    const p = S.currentProduct();
    if (!p) return '';
    return `<div class="journeybar"><span>Current product: <b>${esc(p.name)}</b></span><span class="small">${extra || 'Linked across Fix, Buy and Route so its outcomes are counted once.'}</span><button class="btn secondary sm" data-act="clear-journey">Clear</button></div>`;
  }

  /* ---------------------------------------------------------------- router */
  let handlers = {};
  let timer = null;
  const routes = { '': viewHome, fix: viewFix, keep: viewKeep, buy: viewBuy, route: viewRoute, insights: viewInsights, research: viewResearch };

  function parseHash() {
    const raw = location.hash.replace(/^#\/?/, '');
    const [path, query = ''] = raw.split('?');
    return { path, params: new URLSearchParams(query) };
  }

  function render() {
    clearInterval(timer);
    handlers = {
      'clear-journey': () => { S.clearJourney(); render(); },
    };
    const { path, params } = parseHash();
    const fn = routes[path] || viewHome;
    view.innerHTML = fn(params) || '';
    document.querySelectorAll('#nav a').forEach((a) => {
      if (a.dataset.route === path) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    window.scrollTo(0, 0);
    document.title = ({ fix: 'Fix or Replace', keep: 'Keep It Longer', buy: 'BeforeYouBuy', route: 'WasteRoute', insights: 'My Insights', research: 'Research' }[path] || 'Fix it, skip it, pass it on') + ' — Fixworthy';
  }

  view.addEventListener('click', (e) => {
    const t = e.target.closest('[data-act]');
    if (!t) return;
    const h = handlers[t.dataset.act];
    if (h) { e.preventDefault(); h(t, e); }
  });
  window.addEventListener('hashchange', render);
  // clicking the current section's link restarts it
  document.addEventListener('click', (e) => {
    const a = e.target.closest('#nav a, a.brand');
    if (a && a.getAttribute('href') === location.hash) render();
  });

  /* ---------------------------------------------------------------- HOME */
  function viewHome() {
    queueMicrotask(wireIntake);
    return `
    <section class="hero">
      <div class="eyebrow">Your personal consumer advocate</div>
      <h1>Your phone battery is dying. Do you really need a new phone?</h1>
      <p>Maybe. Check the numbers first. Fixworthy helps you decide whether to fix something, whether to buy something, and what to do with the old one, so you spend on what matters and keep using what still works.</p>
      <p class="promise"><b>Keep what works.</b> <b>Buy what matters.</b> <b>Give products another life.</b></p>
    </section>

    <form id="intake" class="card" style="margin-top:20px">
      <h2 style="margin-top:0">Tell us what's going on</h2>
      <label class="field"><span>In your own words</span>
        <textarea id="intake-text" rows="3" maxlength="1000" placeholder="e.g. My iPhone 13 battery dies by noon. Apple quoted $89 to replace it and a new one is $699."></textarea></label>
      <div class="actions" style="margin-top:12px"><button class="btn" type="submit">Work out what I need</button>
        <a class="btn secondary" href="#/fix?example=1">Or try an example</a></div>
      <p class="small">Read with simple rules on your device. It is not an AI model, it can miss details, and nothing is sent anywhere. You confirm everything before any comparison runs.</p>
      <div id="intake-out" aria-live="polite"></div>
    </form>

    <h2>Pick the moment you're in</h2>
    <div class="grid g3">
      <a class="card entry" href="#/fix"><span class="badge tag">It's broken or dying</span><h3>Fix or Replace</h3><p>A $90 repair quote against a $700 phone. See what each option costs per year, when repairing stops paying off, and what could change the answer.</p></a>
      <a class="card entry" href="#/buy"><span class="badge blue tag">The sale ends tonight</span><h3>BeforeYouBuy</h3><p>Paste the ad. See the pressure tactics, work out the cost per use, then buy it, wait, or walk away. You keep the final say.</p></a>
      <a class="card entry" href="#/route"><span class="badge amber tag">A drawer of old devices</span><h3>WasteRoute</h3><p>Still has value? Sell, give, donate, trade in or recycle, with a ready listing, honest condition notes and a data-wipe checklist.</p></a>
    </div>
    <div class="grid g2" style="margin-top:16px">
      <a class="card entry" href="#/keep"><span class="badge tag">It still works</span><h3>Keep it longer</h3><p>See how each extra year of use lowers a device's yearly footprint.</p></a>
      <a class="card entry" href="#/insights"><span class="badge grey tag">Track what you did</span><h3>My Insights</h3><p>A private record of repairs, purchases you skipped and things you passed on. Only what you confirm is counted.</p></a>
    </div>

    <h2>What you get</h2>
    <div class="grid g3 prose">
      <div class="card"><h3>A clear answer in a minute</h3><p>Cost per year for repair, refurbished and new, with the break-even point in months, not a vague "it depends".</p></div>
      <div class="card"><h3>Pressure made visible</h3><p>Countdown clocks, "only 3 left" and inflated "was" prices flagged in plain language, plus the questions the ad hopes you skip.</p></div>
      <div class="card"><h3>Value you'd have thrown away</h3><p>Old devices routed to the best next owner first. Recycling comes after reuse, with a safe route for damaged batteries.</p></div>
    </div>

    <h2>How it stays honest</h2>
    <div class="grid g3 prose">
      <div class="card"><h3>Money first</h3><p>Saving money is what brings most people here. The environmental effect follows from better decisions.</p></div>
      <div class="card"><h3>Sourced, not scored</h3><p>No made-up green score. Footprint figures come from manufacturer reports or numbers you enter, shown with source and units. Repair delays manufacturing; it does not erase it, and the app says so.</p></div>
      <div class="card"><h3>Your call, your data</h3><p>It never blocks a purchase or judges your spending. No signup. Everything stays in your browser.</p></div>
    </div>

    <p class="small" style="margin-top:20px">Built on published research. <a href="#/research">Read the evidence and its limits</a>.</p>`;
  }

  async function wireIntake() {
    const form = document.getElementById('intake');
    if (!form) return;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const text = document.getElementById('intake-text').value;
      const out = document.getElementById('intake-out');
      if (!text.trim()) { out.innerHTML = '<p class="small">Write a sentence or two first.</p>'; return; }
      await loadData();
      const r = AS.interpretProblem(text, DATA);
      const label = { fix: 'Fix or Replace', buy: 'BeforeYouBuy', route: 'WasteRoute', unknown: 'Fix or Replace' }[r.intent];
      out.innerHTML = `<div class="card" style="margin-top:12px">
        <h3>What I understood <span class="badge grey">rule-based</span></h3>
        ${r.unsafe ? '<div class="verdict bad"><p>Safety words found. Stop using the device and read the safety guidance in the next step before anything else.</p></div>' : ''}
        ${r.understood.length ? `<ul class="cautions">${r.understood.map((u) => `<li>${esc(u)}</li>`).join('')}</ul>` : '<p class="small">Nothing specific yet. The next step will ask for the basics.</p>'}
        <p class="small"><b>Still needed from you:</b> ${esc(r.missing.join(', '))}.</p>
        <div class="actions" style="margin-top:0"><button class="btn" type="button" id="intake-go">Open ${label} with these details</button></div>
        <p class="small">Nothing is estimated for you. Only what you wrote is carried over.</p></div>`;
      document.getElementById('intake-go').addEventListener('click', () => {
        const d = r.draft;
        if (r.intent === 'buy') {
          S.setDraft('buy', { item: d.name && d.name !== 'My product' ? d.name : '', category: generalCat(d.category || 'phone'), price: d.replaceCost || '', reason: '' });
        } else if (r.intent === 'route') {
          S.setDraft('route', { name: d.name, category: generalCat(d.category || 'phone'), ...(d.condition ? { condition: d.condition } : {}) });
        } else {
          S.setDraft('fix', { name: d.name, category: fixCat(d.category), faultType: d.faultType || 'battery', model: d.model || '', unsafe: !!d.unsafe, repairCost: d.repairCost != null ? d.repairCost : '', replaceCost: d.replaceCost != null ? d.replaceCost : '', fault: text.slice(0, 120), extraYears: '', replaceYears: '' });
        }
        location.hash = r.route;
      });
    });
  }

  /* ---------------------------------------------------------------- FIX OR REPLACE */
  const FIX_EXAMPLE = { name: 'My phone', category: 'phone', faultType: 'battery', fault: 'Battery drains within hours', repairCost: 90, extraYears: 2, replaceCost: 700, replaceYears: 4 };

  function modelHint(cat, text) {
    if (!FP.COVERED.includes(cat)) return 'No footprint dataset for this device type. Enter your own figure under "Use my own footprint figures".';
    if (!text.trim()) return 'Optional. Leave empty to use the typical device of this type.';
    if (!DATA) return '';
    return FP.findModel(DATA, cat, text).status === 'match' ? 'Matched a manufacturer footprint sheet.' : 'Not in the list. The typical device of this type will be used instead.';
  }

  function viewFix(params) {
    const example = params.get('example') === '1';
    const d = example ? FIX_EXAMPLE : S.get().drafts.fix || { extraYears: 2, replaceYears: 4 };
    const cur = S.currentProduct();
    const cat = fixCat(d.category || (cur && cur.category));
    queueMicrotask(async () => {
      const form = document.getElementById('fix-form');
      if (!form) return;
      const hint = () => { const h = document.getElementById('fx-mhint'); if (h) h.textContent = modelHint(form.elements.category.value, form.elements.model.value); };
      form.addEventListener('submit', (e) => { e.preventDefault(); runFix(readForm(form)); });
      form.elements.category.addEventListener('change', () => { form.elements.model.value = ''; fillModels(document.getElementById('fx-models'), form.elements.category.value); hint(); });
      form.elements.model.addEventListener('input', hint);
      hint();
      await loadData();
      if (!document.getElementById('fix-form')) return; // navigated away while loading
      fillModels(document.getElementById('fx-models'), form.elements.category.value);
      hint();
      if (!DATA) document.getElementById('fx-mhint').textContent = 'The footprint dataset could not be loaded. Cost comparison still works; enter your own footprint figure if you have one.';
      if (example || params.get('run') === '1') runFix(readForm(form));
    });
    return `
    <div class="page-head">
      <div class="eyebrow">01 · Extend product life</div>
      <h1>Fix or Replace</h1>
      <p>Enter the quote and the price. You get cost per year for each option, the point where repair stops paying off, and what could change the answer. For phones, tablets, laptops, desktops and monitors it also compares manufacturing footprint from manufacturer reports.</p>
    </div>
    ${journeyBar()}
    <form id="fix-form" class="card">
      <div class="row">
        ${field('Product', 'name', { value: d.name || (cur && cur.name) || '', attrs: 'required placeholder="e.g. My phone"' })}
        ${select('Type', 'category', DEVICE_CATS, cat)}
        <label class="field"><span>Model (optional)</span><input type="text" name="model" value="${esc(d.model || '')}" list="fx-models" autocomplete="off" placeholder="Start typing, e.g. Pixel 5"><datalist id="fx-models"></datalist><small id="fx-mhint"></small></label>
      </div>
      <div class="row">
        ${select('What needs repair?', 'faultType', FAULT_OPTIONS, d.faultType || 'battery')}
        ${field('Describe the problem (optional)', 'fault', { value: d.fault || '', attrs: 'placeholder="e.g. battery drains fast"' })}
      </div>
      <div class="row">
        ${field('Repair quote ($)', 'repairCost', { type: 'number', value: val(d.repairCost), attrs: 'min="0" step="any" required' })}
        ${field('Extra years the repair should give', 'extraYears', { type: 'number', value: val(d.extraYears), attrs: 'min="0.1" step="any" required', hint: 'Be conservative.' })}
      </div>
      <div class="row">
        ${field('Replacement price ($)', 'replaceCost', { type: 'number', value: val(d.replaceCost), attrs: 'min="0" step="any" required' })}
        ${field('Expected life of a replacement (years)', 'replaceYears', { type: 'number', value: val(d.replaceYears), attrs: 'min="0.1" step="any" required' })}
      </div>
      <details class="optional" ${d.refurbCost ? 'open' : ''}>
        <summary>Add a refurbished option</summary>
        <div class="row">
          ${field('Refurbished price ($)', 'refurbCost', { type: 'number', value: val(d.refurbCost), attrs: 'min="0" step="any"' })}
          ${field('Expected life (years)', 'refurbYears', { type: 'number', value: val(d.refurbYears), attrs: 'min="0.1" step="any"' })}
        </div>
      </details>
      <fieldset>
        <legend>Anything that could change the answer?</legend>
        ${check('Parts or repair reliability are uncertain', 'partsUncertain', d.partsUncertain)}
        ${check('Software updates have ended or are ending', 'softwareEnding', d.softwareEnding)}
        ${check('Safety concern (swollen battery, overheating, burning smell)', 'unsafe', d.unsafe)}
      </fieldset>
      <details class="optional" ${d.newKg ? 'open' : ''}>
        <summary>Use my own footprint figures instead (optional)</summary>
        <p class="small">By default Fixworthy uses manufacturer reports from its bundled dataset (see Research, "Footprint data"). If you have a figure from the manufacturer's product environmental report, enter it here. It overrides the dataset. Unit: kg CO₂e, making + shipping + end of life, excluding use.</p>
        <div class="row">
          ${field('New device: manufacturing footprint (kg CO₂e)', 'newKg', { type: 'number', value: val(d.newKg), attrs: 'min="0" step="any"' })}
          ${field('Repair part footprint (kg CO₂e)', 'repairKg', { type: 'number', value: val(d.repairKg), attrs: 'min="0" step="any"', hint: 'Leave blank if unknown. The result is then flagged.' })}
        </div>
      </details>
      <details class="optional" ${d.operatingDeltaKgPerYear ? 'open' : ''}>
        <summary>Operating energy (optional)</summary>
        <p class="small">If a replacement would use noticeably less (or more) electricity, enter the yearly difference from the maker's product report. Fixworthy never estimates it. Unit: kg CO₂e per year; positive means the new device saves energy.</p>
        <div class="row">
          ${field('New device saves per year (kg CO₂e)', 'operatingDeltaKgPerYear', { type: 'number', value: val(d.operatingDeltaKgPerYear), attrs: 'step="any"' })}
        </div>
      </details>
      <div class="actions"><button class="btn" type="submit">Compare options</button>
        <button class="btn secondary" type="button" data-act="fix-example">Fill with example</button></div>
    </form>
    <div id="fix-result" aria-live="polite"></div>`;
  }

  // Range of deferred manufacturing emissions when only a category-level range is available (middle half of reports).
  function deferredRange(fp, E, L) {
    if (!fp || fp.status !== 'category' || !fp.range) return null;
    const f = (nk) => nk * E / L - (fp.partShare ? nk * fp.partShare : 0);
    return [f(fp.range[0]), f(fp.range[1])];
  }

  // What gets stored with a repair event so the ledger can show where a modeled figure came from.
  function modelRecord(r, fp, source, data) {
    const e = r.env;
    if (!e) return null;
    const E = Number(data.extraYears);
    const L = Number(data.replaceYears);
    const rng = source === 'dataset' ? deferredRange(fp, E, L) : null;
    return {
      kind: 'manufacturing-emissions-deferred',
      deferredKg: e.deferredKg,
      periodYears: e.periodYears,
      unit: 'kg CO2e',
      source,
      basis: source === 'manual' ? 'values entered by the user' : fp.status === 'model' ? `manufacturer sheet: ${fp.label}` : `${fp.cat || data.category} category median of manufacturer sheets`,
      confidence: source === 'manual' ? 'user-supplied' : fp.confidence,
      rangeKg: rng,
      repairPartIncluded: e.repairIncluded,
      operatingIncluded: e.operatingIncluded,
      assumptions: [
        `new-device making footprint spread evenly over ${yrs(L)} yr`,
        `repair gives ${yrs(E)} more years (user estimate)`,
        e.repairIncluded ? 'repair part footprint included' : 'repair part footprint unknown, counted as zero',
        e.operatingIncluded ? 'operating-energy difference supplied by the user' : 'operating energy not included',
      ],
    };
  }

  function envBlock(r, fp, source, data) {
    const E = Number(data.extraYears);
    const L = Number(data.replaceYears);
    if (source === 'none' || !r.env) {
      if (r.verdict === 'unsafe') return '';
      return `<div class="card"><h3>Environmental estimate</h3><p>${esc(FP.describe(fp))}</p>${dataError && fp.status === 'unavailable' ? `<p class="small">Load error: ${esc(dataError)}</p>` : ''}</div>`;
    }
    const e = r.env;
    const rng = source === 'dataset' ? deferredRange(fp, E, L) : null;
    const shown = e.operatingIncluded ? e.adjustedDeferredKg : e.deferredKg;
    const lead = shown >= 0
      ? `Repairing defers about ${kg(Math.abs(shown))} of manufacturing emissions over the next ${yrs(E)} yr.`
      : `Over the next ${yrs(E)} yr this comparison favours the new device by about ${kg(Math.abs(shown))}.`;
    const stats = `
      <div class="grid g3">
        <div class="stat"><div class="label">Repair · part made, over ${yrs(E)} yr (kg CO₂e)</div><div class="value">${e.repairIncluded ? kg(e.repairPeriodKg) : 'not included'}</div></div>
        <div class="stat"><div class="label">New · share of its making footprint, same ${yrs(E)} yr (kg CO₂e)</div><div class="value">${kg(e.newSharePeriodKg)}</div></div>
        <div class="stat"><div class="label">Manufacturing emissions deferred (kg CO₂e)</div><div class="value">${kg(Math.abs(e.deferredKg))}</div><div class="sub">${e.deferredKg >= 0 ? 'deferred by repairing' : 'lower with new'}${rng ? ` · plausible range ${kg(rng[0])} to ${kg(rng[1])}` : ''}</div></div>
      </div>
      <p>${esc(lead)} <b>Deferred, not avoided:</b> a replacement is still likely to be needed after the repaired device is retired, so this is a delay in manufacturing, not a permanent saving.</p>`;
    let op = '';
    if (e.operatingIncluded) {
      op = `<tr><th>Operating energy</th><td>You entered ${kg(Math.abs(e.operatingDeltaKgPerYear))} per year ${e.operatingDeltaKgPerYear >= 0 ? 'saved by the new device' : 'extra used by the new device'}. Result adjusted: ${kg(Math.abs(e.adjustedDeferredKg))} ${e.adjustedDeferredKg >= 0 ? 'deferred by repairing' : 'lower with new'} over ${yrs(E)} yr. Fixworthy does not estimate this figure.</td></tr>`;
    } else {
      const ctx = source === 'dataset' && fp.useShare != null ? ` The sheet reports use-phase energy at about ${Math.round(fp.useShare * 100)}% of its lifetime footprint.` : '';
      op = `<tr><th>Operating energy</th><td>Not included. A markedly more efficient new device could change the result.${ctx} You can enter a yearly difference under "Operating energy" above if you have one.</td></tr>`;
    }
    let src;
    if (source === 'manual') {
      src = `<table><tbody>
        <tr><th>Figures used</th><td>The ones you entered: new device ${esc(data.newKg)} kg CO₂e${Number(data.repairKg) >= 0 && data.repairKg !== '' ? `, repair part ${esc(data.repairKg)} kg CO₂e` : ', no repair part figure'}.</td></tr>
        <tr><th>Source</th><td>Your own. Fixworthy has not checked them.</td></tr>${op}</tbody></table>`;
    } else {
      const basis = fp.status === 'model'
        ? `Manufacturer sheet for <b>${esc(fp.label)}</b>${fp.year ? ' (' + fp.year + ')' : ''}${fp.url ? ` · <a href="${esc(fp.url)}" target="_blank" rel="noopener noreferrer">open the report ↗</a>` : ''}. A single sheet has no range; manufacturer sheets carry large margins of error.`
        : `${esc(FP.describe(fp))} Middle half of reports: ${kg(fp.range[0])} to ${kg(fp.range[1])}.`;
      src = `<table><tbody>
        <tr><th>New device making footprint</th><td><b>${kg(fp.embodiedKg)}</b> (${esc(fp.unit)}; making, shipping and end of life, excluding use)</td></tr>
        <tr><th>Basis</th><td>${basis}</td></tr>
        <tr><th>Equal service period</th><td>Both paths are compared over the same ${yrs(E)} yr: the repair path makes one part; the new path uses ${yrs(E)}/${yrs(L)} of a device's making footprint.</td></tr>
        <tr><th>Replacement part</th><td>${fp.partShare ? `${Math.round(fp.partShare * 100)}% of the making footprint = ${kg(fp.partKg)}. Share from the Fairphone 3 life cycle assessment, a single phone model; confidence ${esc(fp.partConfidence)}.` : 'None assumed for a fault with no replacement part.'}</td></tr>
        <tr><th>Lifetime in the sheet</th><td>${yrs(fp.lifeAssumed)} yr assumed by the manufacturer. Your expected replacement life of ${yrs(L)} yr is what this comparison uses.</td></tr>
        ${op}
        <tr><th>Source</th><td>${esc(fp.sources.footprint.name)}. License: ${esc(fp.sources.footprint.license)}. <a href="${esc(fp.sources.footprint.url)}" target="_blank" rel="noopener noreferrer">Dataset ↗</a></td></tr>
        <tr><th>Confidence</th><td><span class="badge ${fp.confidence === 'high' ? '' : fp.confidence === 'low' ? 'red' : 'amber'}">${esc(fp.confidence)}</span></td></tr></tbody></table>`;
    }
    const ew = source === 'dataset' && fp.weightKg ? `<div class="stat" style="margin-top:12px"><div class="label">Device mass kept in use (not waste prevented)</div><div class="value">${kg(fp.weightKg)}</div><div class="sub">${esc(fp.weightSource)}. Repairing delays this device's disposal by about ${yrs(E)} yr. The mass is discarded later, so this is retained product mass, not permanent waste prevention.</div></div>` : '';
    return `<div class="card"><h3>Environmental comparison</h3>${stats}${ew}
      <div class="table-wrap" style="margin-top:12px">${src}</div>
      <p class="note">Manufacturing footprint only${e.operatingIncluded ? ', plus the operating-energy figure you entered' : ''}. Manufacturer footprint sheets have large margins of error and are not comparable between brands. Use these as orders of magnitude, not precise values.${e.repairIncluded ? '' : ' Repair part footprint was left blank and counted as zero, so the repair advantage is an upper bound.'}</p></div>`;
  }

  async function runFix(data) {
    S.setDraft('fix', data);
    const out = document.getElementById('fix-result');
    if (FP.COVERED.includes(data.category)) await loadData();
    const fp = FP.resolve(DATA, { cat: data.category, model: data.model, fault: data.faultType });
    const input = { ...data, partsUncertain: !!data.partsUncertain, softwareEnding: !!data.softwareEnding, unsafe: !!data.unsafe };
    let source = 'none';
    if (Number(data.newKg) > 0) source = 'manual';
    else if (fp.status === 'model' || fp.status === 'category') { source = 'dataset'; input.newKg = fp.embodiedKg; input.repairKg = fp.partKg; }
    const r = L.assessRepair(input);
    if (!r.valid) { out.innerHTML = `<div class="verdict bad"><p>${esc(r.error)}</p></div>`; return; }
    const prod = S.ensureProduct(data.name, generalCat(data.category));

    let vClass, vTitle, vText;
    const diffTxt = usd(Math.abs(r.diffRepairVsNew));
    if (r.verdict === 'unsafe') {
      vClass = 'bad'; vTitle = 'Safety first';
      vText = 'Stop using the device until a qualified technician inspects it. A cost comparison does not apply to equipment that may be dangerous. Damaged batteries need specialized disposal.';
    } else if (r.verdict === 'repair') {
      vClass = r.confidence === 'low' ? 'warn' : 'good'; vTitle = 'Repair costs less per year';
      vText = r.diffRepairVsNew > 0 ? `${diffTxt} per year less than buying new, if the repair gives you ${yrs(data.extraYears)} more years.` : 'Repair is the cheapest option per year of use.';
    } else if (r.verdict === 'new') {
      vClass = 'info'; vTitle = 'Replacing costs less per year';
      vText = `${diffTxt} per year ${r.diffRepairVsNew < 0 ? 'less than repairing' : 'in the numbers entered'}. Check the lifespan inputs before deciding.`;
    } else if (r.verdict === 'refurb') {
      vClass = 'info'; vTitle = 'Refurbished costs least per year';
      vText = 'Buying refurbished beats both repair and new on cost per year with these inputs.';
    } else {
      vClass = 'warn'; vTitle = 'Too close to call on cost';
      vText = 'The cheapest two options are within 10% per year. Decide on convenience, risk and what you need the device to do.';
    }

    const stats = r.options.map((o) => `
      <div class="stat ${o.id === r.best.id && r.verdict !== 'unsafe' ? 'best' : ''}">
        <div class="label">${o.label} · per year</div>
        <div class="value">${usd(o.annual)}</div>
        <div class="sub">${usd(o.total)} over ${yrs(o.years)} yr</div>
      </div>`).join('');

    const sens = r.sensitivity.map((s) => `
      <tr><td>${yrs(s.years)} yr (${Math.round(s.factor * 100)}% of expected)</td><td>${usd(s.annual)}</td>
      <td>${s.favors === 'repair' ? `<span class="badge">Repair cheaper by ${usd(s.diff)}/yr</span>` : `<span class="badge blue">New cheaper by ${usd(-s.diff)}/yr</span>`}</td></tr>`).join('');

    const refurbTips = r.options.some((o) => o.id === 'refurb')
      ? `<div class="card"><h3>Before you buy refurbished</h3><ul class="cautions">
          <li>Get the warranty and return window in writing.</li>
          <li>Ask for the battery health, or a new battery.</li>
          <li>Check the maker's software-support end date for that exact model.</li>
          <li>Learn what the seller's condition grades mean before paying.</li>
          <li>Skip accessories you don't need.</li></ul></div>` : '';

    const modelText = fp.status === 'model' ? fp.label : data.name;
    const q = `${modelText} ${FWE.FAULTS[data.faultType] && data.faultType !== 'noparts' ? FWE.FAULTS[data.faultType].label.split(' ')[0].toLowerCase() + ' replacement' : 'repair'}`.trim();
    const help = r.verdict === 'unsafe' ? '' : `<div class="card"><h3>Get it repaired</h3>
        <p class="small">Guides list tools, time and difficulty. A swollen or damaged battery can catch fire: if unsure, use a professional.</p>
        <div class="linkrow"><a class="btn secondary sm" href="https://www.ifixit.com/Search?query=${encodeURIComponent(q)}" target="_blank" rel="noopener noreferrer">iFixit guides ↗</a>
        <a class="btn secondary sm" href="https://www.repaircafe.org/en/visit/" target="_blank" rel="noopener noreferrer">Find a Repair Café ↗</a></div></div>`;

    out.innerHTML = `<div class="result">
      <div class="verdict ${vClass}"><h3>${vTitle}</h3><p>${esc(vText)}</p></div>
      ${r.verdict === 'unsafe' ? '' : `<div class="grid g3">${stats}</div>`}
      ${r.verdict === 'unsafe' ? '' : `
      <div class="card" style="margin-top:16px">
        <h3>Break-even</h3>
        <p>Repair stays cheaper per year than buying new if it lasts at least <b>${months(r.breakEvenYears)} months</b>. You expect <b>${months(Number(data.extraYears))} months</b>. The repair quote is ${pct(r.repairShareOfNew)} of the new price.</p>
        <div class="table-wrap"><table><thead><tr><th>If the repair lasts…</th><th>Repair per year</th><th>Compared with new</th></tr></thead><tbody>${sens}</tbody></table></div>
        <p class="note">Excludes maintenance, financing, resale value and performance differences. Future lifespan is uncertain.</p>
      </div>`}
      ${r.cautions.length ? `<div class="card"><h3>Cautions <span class="badge amber">Confidence: ${r.confidence}</span></h3><ul class="cautions">${r.cautions.map((c) => `<li>${esc(c)}</li>`).join('')}</ul></div>` : ''}
      ${envBlock(r, fp, source, data)}
      ${refurbTips}
      ${help}
      <div class="card">
        <h3>Next step</h3>
        <div class="actions" style="margin-top:0">
          ${r.verdict === 'unsafe' ? '' : '<button class="btn" data-act="fix-repair">I will repair it</button>'}
          <button class="btn secondary" data-act="fix-replace">I'm leaning towards replacing</button>
          <button class="btn secondary" data-act="fix-dispose">${r.verdict === 'unsafe' ? 'Handle it safely' : 'I want to get rid of it'}</button>
        </div>
        <p class="note">Choosing a next step logs it as <i>in progress</i>. It counts only after you confirm it in My Insights.</p>
        <div id="fix-logged" aria-live="polite"></div>
      </div></div>`;

    handlers['fix-repair'] = (btn) => {
      S.addEvent({ productId: prod.id, type: 'repair', status: 'initiated', label: `Repair: ${data.name}${data.fault ? ' (' + data.fault + ')' : ''}`, valueUsd: Number(data.repairCost), extraYears: Number(data.extraYears), model: modelRecord(r, fp, source, data) });
      btn.disabled = true;
      document.getElementById('fix-logged').innerHTML = '<p class="small">Logged as in progress. Confirm once it is done in <a href="#/insights">My Insights</a>.</p>';
    };
    handlers['fix-replace'] = () => {
      S.setDraft('buy', { item: `Replacement for ${data.name}`, category: generalCat(data.category), price: data.replaceCost, reason: 'replace', ownsAlt: 'no', uses: '' });
      location.hash = '#/buy';
    };
    handlers['fix-dispose'] = () => {
      S.setDraft('routeIssue', { name: data.name, text: data.fault || '' });
      S.setDraft('route', { name: data.name, category: generalCat(data.category), condition: data.unsafe ? 'unsafe' : 'broken', hasUse: 'no', fromFix: true });
      location.hash = '#/route';
    };
  }
  // example button (delegated here so it works before first result)
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act="fix-example"]');
    if (!b) return;
    const f = document.getElementById('fix-form');
    Object.entries(FIX_EXAMPLE).forEach(([k, v]) => { if (f.elements[k]) f.elements[k].value = v; });
    f.elements.category.dispatchEvent(new Event('change'));
    f.elements.category.value = FIX_EXAMPLE.category;
  });

  /* ---------------------------------------------------------------- KEEP IT LONGER */
  function viewKeep() {
    const d = S.get().drafts.keep || {};
    const covered = DEVICE_CATS.filter((c) => FP.COVERED.includes(c[0]));
    const cat = covered.some((c) => c[0] === d.category) ? d.category : 'phone';
    queueMicrotask(async () => {
      const form = document.getElementById('keep-form');
      if (!form) return;
      form.addEventListener('submit', (e) => e.preventDefault());
      form.elements.category.addEventListener('change', () => { form.elements.model.value = ''; fillModels(document.getElementById('kp-models'), form.elements.category.value); renderKeep(); });
      ['model', 'years'].forEach((n) => form.elements[n].addEventListener('input', renderKeep));
      await loadData();
      if (!document.getElementById('keep-form')) return;
      fillModels(document.getElementById('kp-models'), form.elements.category.value);
      renderKeep();
    });
    return `
    <div class="page-head">
      <div class="eyebrow">01 · Extend product life</div>
      <h1>Keep It Longer</h1>
      <p>A device's yearly footprint is its making footprint spread over the years you use it, plus the electricity it uses. Each extra year lowers the yearly figure. Based on manufacturer footprint reports; see the limits below.</p>
    </div>
    <form id="keep-form" class="card">
      <div class="row">
        ${select('Device', 'category', covered, cat)}
        <label class="field"><span>Model (optional)</span><input type="text" name="model" value="${esc(d.model || '')}" list="kp-models" autocomplete="off" placeholder="Start typing"><datalist id="kp-models"></datalist><small>Leave empty for the typical device of this type.</small></label>
        ${field('Years you usually keep it', 'years', { type: 'number', value: val(d.years) || 3, attrs: 'min="1" max="8" step="1"' })}
      </div>
    </form>
    <div id="keep-result" aria-live="polite"></div>`;
  }

  function renderKeep() {
    const form = document.getElementById('keep-form');
    const out = document.getElementById('keep-result');
    if (!form || !out) return;
    const f = readForm(form);
    S.setDraft('keep', f);
    if (!DATA) {
      out.innerHTML = `<div class="verdict warn"><h3>Footprint dataset not available</h3><p>It could not be loaded${dataError ? ' (' + esc(dataError) + ')' : ''}. This tool needs it. Reload the page, or serve the site over http(s).</p></div>`;
      return;
    }
    const years = Math.max(1, Math.min(8, Math.round(L.num(f.years)) || 3));
    const lookup = FP.findModel(DATA, f.category, f.model);
    const modelName = lookup.status === 'match' ? lookup.model.maker + ' ' + lookup.model.name : null;
    const k = FWE.keepLonger(DATA, f.category, modelName, years, [1, 2, 3, 4, 5, 6, 7, 8]);
    const p = k.profile;
    const max = k.rows[0].kgPerYear;
    const basis = p.isModel
      ? `Manufacturer sheet for <b>${esc(p.label)}</b>${p.year ? ' (' + p.year + ')' : ''}${p.url ? ` · <a href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">open the report ↗</a>` : ''}. Confidence: high.`
      : `${lookup.status === 'nomatch' ? 'That model is not in the dataset. ' : ''}Using the median of ${DATA.categories[f.category].n} manufacturer reports for this device type (middle half ${kg(p.range[0])} to ${kg(p.range[1])}). Confidence: medium.`;
    out.innerHTML = `<div class="result">
      <div class="verdict good"><h3>${FWE.fmtKg(k.now)} CO₂e a year</h3>
        <p>Keeping it ${years + 1} years instead of ${years} lowers the yearly footprint by about ${FWE.fmtKg(k.savedNextKg)} (${Math.round(k.cutNextPct)}%).</p></div>
      <div class="card"><h3>Yearly footprint by years of use</h3>
        ${k.rows.map((r) => `<div class="hist"><span>${r.years} yr</span><div class="bar ${r.years === years ? '' : 'over'}"><i style="width:${(r.kgPerYear / max * 100).toFixed(1)}%"></i></div><span>${FWE.fmtKg(r.kgPerYear)}</span></div>`).join('')}
        <p class="note">Yearly footprint = making footprint (${kg(p.embodied)}) ÷ years + use-phase electricity (${kg(p.usePerYear)} a year). Unit: kg CO₂e. ${basis}</p>
        <p class="note">Source: ${esc(DATA.sources.boavizta.name)}. Estimates only: manufacturer sheets have large margins of error and are not comparable between brands, and a device that no longer gets security updates is a risk to your data however long it lasts.</p></div>
      <div class="card"><h3>What helps it last</h3><ul class="cautions">
        <li>Check repair before replacing: <a href="#/fix">Fix or Replace</a>.</li>
        <li>A case and screen protector reduce the chance of a damaged screen.</li>
        <li>Free up storage and update the software before deciding the hardware is worn out.</li></ul></div></div>`;
  }

  /* ---------------------------------------------------------------- BEFORE YOU BUY */
  let buyCtx = null;

  function viewBuy() {
    const d = S.get().drafts.buy || {};
    buyCtx = null;
    handlers['ad-analyze'] = () => {
      const r = AS.analyzeAd(document.getElementById('ad-text').value);
      const out = document.getElementById('ad-out');
      if (r.empty) { out.innerHTML = '<p class="small">Paste some text first.</p>'; return; }
      out.innerHTML = `<div class="card" style="margin-top:12px"><h3>How the offer is framed <span class="badge grey">rule-based</span></h3>
        ${r.techniques.length ? `<ul class="cautions">${r.techniques.map((t) => `<li><b>${esc(t.label)}</b>: "${esc(t.matches.join('", "'))}". ${esc(t.says)} <i>Ask: ${esc(t.ask)}</i></li>`).join('')}</ul>` : '<p class="small">No pressure patterns matched. That does not mean there are none.</p>'}
        ${r.discount ? `<p><b>Stated discount:</b> $${r.discount.was} to $${r.discount.now}, ${Math.round(r.discount.pct * 100)}% off ($${r.discount.savings.toFixed(2)}). ${esc(r.discount.note)}</p>` : ''}
        ${r.claims.length ? `<p><b>Claims to check:</b></p><ul class="cautions">${r.claims.map((c) => `<li>"${esc(c.phrase)}": ${esc(c.issue)}</li>`).join('')}</ul>` : ''}
        <p><b>Questions worth answering:</b></p><ul class="cautions">${r.questions.map((q) => `<li>${esc(q)}</li>`).join('')}</ul>
        <p class="note">${esc(r.note)}</p>
        ${r.techniques.length ? '<div class="actions" style="margin-top:0"><button class="btn secondary sm" type="button" data-act="ad-reason">This ad is why I am looking: mark reason as advertisement</button></div>' : ''}</div>`;
    };
    handlers['ad-reason'] = () => {
      const f = document.getElementById('buy-form');
      const r = f && f.querySelector('input[name=reason][value=ad]');
      if (r) { r.checked = true; toast('Reason set to advertisement. Change it any time.'); }
    };
    queueMicrotask(() => {
      const form = document.getElementById('buy-form');
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const data = readForm(form);
        S.setDraft('buy', data);
        const r = L.assessPurchase(data);
        if (!r.valid) { toast(r.error); return; }
        buyCtx = { data, r };
        form.classList.add('hidden');
        showReflect();
      });
    });
    return `
    <div class="page-head">
      <div class="eyebrow">02 · Prevent unnecessary purchases</div>
      <h1>BeforeYouBuy</h1>
      <p>Describe what you're considering, not what you own. Reflection and a short wait reduce impulse buying in controlled experiments, so the tool asks you to do both. It never blocks a purchase.</p>
    </div>
    ${d.reason === 'replace' ? journeyBar() : ''}
    <details class="card optional" id="ad-card">
      <summary><b>Paste an ad or product description (optional)</b></summary>
      <p class="small">See how an offer is framed before you decide. Text is analyzed on this device with simple pattern rules, not an AI model. It can miss techniques and can flag harmless wording.</p>
      <label class="field"><span>Ad or product text</span><textarea id="ad-text" rows="4" maxlength="3000" placeholder="Paste the ad copy, a product page excerpt or a promo email"></textarea></label>
      <div class="actions" style="margin-top:0"><button class="btn secondary" type="button" data-act="ad-analyze">Analyze the text</button></div>
      <div id="ad-out" aria-live="polite"></div>
    </details>
    <form id="buy-form" class="card">
      <div class="row">
        ${field('What are you considering?', 'item', { value: d.item || '', attrs: 'required placeholder="e.g. Winter jacket"' })}
        ${select('Type', 'category', CATS, d.category || 'clothing')}
      </div>
      <div class="row">
        ${field('Price ($)', 'price', { type: 'number', value: val(d.price), attrs: 'min="0.01" step="any" required' })}
        ${field('Expected uses over its life', 'uses', { type: 'number', value: val(d.uses), attrs: 'min="1" step="any" required', hint: 'Wears, if clothing.' })}
      </div>
      ${radios('Main reason for buying', 'reason', [
        ['need', 'A specific unmet need'],
        ['replace', 'Replacing a broken product'],
        ['ad', 'Advertisement or discount'],
        ['trend', 'Trend or upgrade'],
        ['enjoy', 'Personal enjoyment'],
      ], d.reason)}
      ${radios('Do you already own something that meets this need?', 'ownsAlt', [['yes', 'Yes'], ['no', 'No'], ['unsure', 'Unsure']], d.ownsAlt, true)}
      ${field('What is it? (optional)', 'altDesc', { value: d.altDesc || '', attrs: 'placeholder="e.g. grey parka, bought 2022"' })}
      <div class="actions"><button class="btn" type="submit">Continue</button></div>
    </form>
    <div id="buy-stage" aria-live="polite"></div>`;
  }

  function showReflect() {
    const stage = document.getElementById('buy-stage');
    stage.innerHTML = `
    <div class="card">
      <h3>Before the assessment: reflect</h3>
      <p>Writing reasons for and against is one of the interventions shown to reduce impulsive buying. It takes a minute and stays on this device.</p>
      <div class="row">
        <label class="field"><span>Reasons to buy</span><textarea id="r-for"></textarea></label>
        <label class="field"><span>Reasons not to buy</span><textarea id="r-against"></textarea></label>
      </div>
      <div id="pause-box"></div>
      <div class="actions">
        <button class="btn" data-act="buy-go">See assessment</button>
        <button class="btn secondary" data-act="buy-pause">Take a 2-minute pause first</button>
        <button class="btn secondary" data-act="buy-edit">Edit answers</button>
      </div>
    </div>`;
    const go = () => showBuyResult();
    handlers['buy-go'] = go;
    handlers['buy-edit'] = () => { stage.innerHTML = ''; document.getElementById('buy-form').classList.remove('hidden'); };
    handlers['buy-pause'] = (btn) => {
      btn.disabled = true;
      let left = 120;
      const box = document.getElementById('pause-box');
      const tick = () => {
        box.innerHTML = `<p class="small">Step away from the checkout. The assessment opens when the timer ends.</p><div class="timer">${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}</div>`;
        if (left-- <= 0) { clearInterval(timer); go(); }
      };
      tick();
      timer = setInterval(tick, 1000);
    };
  }

  function showBuyResult() {
    clearInterval(timer);
    const { data, r } = buyCtx;
    const stage = document.getElementById('buy-stage');
    const copy = L.LEVEL_COPY[r.level];
    const cls = { proceed: 'good', check: 'warn', pause: 'warn', 'repair-first': 'info' }[r.level];
    const isCloth = data.category === 'clothing';
    const latest = S.latestEntry();
    const monthly = latest ? L.num(latest.clothingSpend) : NaN;
    const linkProd = data.reason === 'replace' ? S.currentProduct() : null;

    const contextCard = isCloth && Number.isFinite(monthly)
      ? `<div class="card"><h3>Your recorded clothing spend</h3><p>${usd(monthly, 0)} in ${esc(latest.month)}, about ${usd(monthly * 12, 0)} per year at that rate. This purchase is ${pct(Number(data.price) / (monthly || Infinity))} of that month.</p></div>`
      : '';

    // Personal goal context (clothing check-ins only). Uses this month's check-in if one exists; never blocks.
    const goal = S.get().consumption.goal;
    const thisMonthKey = new Date().toISOString().slice(0, 7);
    const curEntry = S.get().consumption.entries.find((x) => x.month === thisMonthKey);
    let goalCard = '';
    if (isCloth && goal) {
      const unit = goal.metric === 'spend' ? usd(Number(goal.target), 0) + ' of clothing spend' : goal.target + ' clothing purchase' + (Number(goal.target) === 1 ? '' : 's');
      let where = 'Log this month\'s check-in in My Insights to see where you stand.';
      if (curEntry) {
        const have = goal.metric === 'spend' ? L.num(curEntry.clothingSpend) : L.num(curEntry.purchases);
        const add = goal.metric === 'spend' ? Number(data.price) : 1;
        const after = have + add;
        where = `This month's check-in shows ${goal.metric === 'spend' ? usd(have, 0) : have}. With this purchase it would be ${goal.metric === 'spend' ? usd(after, 0) : after}, which is ${after > Number(goal.target) ? 'over' : 'within'} your goal.`;
      }
      goalCard = `<div class="card"><h3>Your goal</h3><p>You set a goal of at most ${unit} per month. ${where}</p></div>`;
    }

    stage.innerHTML = `
    <div class="result">
      <div class="verdict ${cls}"><h3>${copy.title}</h3><p>${copy.text}</p>
        <ul class="cautions">${r.reasons.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>
      <div class="grid g3">
        <div class="stat"><div class="label">Cost per ${isCloth ? 'wear' : 'use'}</div><div class="value">${usd(r.costPerUse)}</div><div class="sub">${usd(Number(data.price))} ÷ ${data.uses}</div></div>
        <div class="stat"><div class="label">Expenditure avoided if cancelled</div><div class="value">${usd(r.expenditureAvoided)}</div></div>
        <div class="stat"><div class="label">Existing alternative</div><div class="value" style="font-size:1.2rem">${data.ownsAlt === 'yes' ? esc(data.altDesc || 'Yes') : data.ownsAlt === 'unsure' ? 'Unsure' : 'None'}</div></div>
      </div>
      ${contextCard}${goalCard}
      ${r.level === 'repair-first' ? `<div class="card"><h3>Check repair first</h3><p>Replacing a broken device? Compare repair cost per year before buying.</p><a class="btn" href="#/fix">Open Fix or Replace</a></div>` : ''}
      <h2 style="margin-top:24px">Pick a next step</h2>
      <div class="grid g4">
        <div class="card commit"><h4>Reconsider later</h4><p>Saved locally. Reassess after urgency fades.</p>
          <label class="field"><span class="small">Wait</span><select id="wait-days">${[1, 3, 7, 14, 30].map((n) => `<option value="${n}" ${n === r.suggestedWaitDays ? 'selected' : ''}>${n} day${n > 1 ? 's' : ''}${n === r.suggestedWaitDays ? ' (suggested)' : ''}</option>`).join('')}</select></label>
          <div class="spacer"></div><button class="btn" data-act="buy-defer">Save reminder</button><div class="done"></div></div>
        <div class="card commit"><h4>Use what I already own</h4><p>Record the alternative you will use.</p>
          <label class="field"><span class="small">Alternative</span><input type="text" id="alt-text" value="${esc(data.altDesc || '')}"></label>
          <div class="spacer"></div><button class="btn" data-act="buy-own">I'll use it</button><div class="done"></div></div>
        <div class="card commit"><h4>Buy secondhand</h4><p>Same need, existing product. Compare:</p>
          <div class="linkrow">${linkBtns(isCloth ? [L.LINKS.poshmark, L.LINKS.thredup, L.LINKS.ebay] : data.category === 'phone' ? [L.LINKS.swappa, L.LINKS.ebay] : [L.LINKS.ebay, L.LINKS.buynothing])}</div>
          <div class="spacer"></div><button class="btn secondary" data-act="buy-second">I'm going secondhand</button><div class="done"></div></div>
        <div class="card commit"><h4>Proceed with purchase</h4><p>Your decision. Logged for your records.</p>
          <div class="spacer"></div><button class="btn secondary" data-act="buy-proceed">I'm buying it</button><div class="done"></div></div>
      </div>
      <p class="note">Prototype decision logic based on your answers. It does not diagnose compulsive buying or judge whether a personal purchase is justified. ${isCloth ? 'No environmental savings are assumed for clothing.' : ''}</p>
    </div>`;

    const label = `${data.item}`;
    const base = () => ({ productId: linkProd ? linkProd.id : null, label, valueUsd: Number(data.price), category: data.category, reason: data.reason, costPerUse: r.costPerUse, level: r.level });
    const done = (btn, msg) => { btn.disabled = true; btn.parentElement.querySelector('.done').innerHTML = `<p class="small">${msg}</p>`; };

    handlers['buy-defer'] = (btn) => {
      const days = Number(document.getElementById('wait-days').value);
      const due = addDays(days);
      S.addEvent({ ...base(), type: 'purchase_deferred', status: 'initiated', due });
      done(btn, `Saved. Reassess on ${due} in <a href="#/insights">My Insights</a>.`);
    };
    handlers['buy-own'] = (btn) => {
      const alt = document.getElementById('alt-text').value.trim();
      S.addEvent({ ...base(), type: 'purchase_avoided', status: 'initiated', label: `${label}${alt ? ' → using ' + alt : ''}` });
      done(btn, 'Logged. Confirm you did not buy it in <a href="#/insights">My Insights</a>.');
    };
    handlers['buy-second'] = (btn) => {
      S.addEvent({ ...base(), type: 'secondhand', status: 'initiated', valueUsd: 0 });
      done(btn, 'Logged as in progress.');
    };
    handlers['buy-proceed'] = (btn) => {
      S.addEvent({ ...base(), type: 'purchase_made', status: 'confirmed' });
      let extra = '';
      if (linkProd) extra = ` Next: <a href="#/route">route your old ${esc(linkProd.name)}</a>. Selling it does not offset this purchase.`;
      done(btn, 'Logged.' + extra);
    };
  }

  /* ---------------------------------------------------------------- WASTEROUTE */
  function viewRoute() {
    const cur = S.currentProduct();
    const d = S.get().drafts.route || {};
    const pre = { name: d.name || (cur && cur.name) || '', category: d.category || (cur && cur.category) || 'phone', condition: d.condition, hasUse: d.hasUse };
    queueMicrotask(() => {
      const form = document.getElementById('route-form');
      form.addEventListener('submit', (e) => { e.preventDefault(); runRoute(readForm(form)); });
      if (pre.condition && pre.hasUse && S.get().drafts.route && S.get().drafts.route.fromFix) runRoute(readForm(form));
    });
    return `
    <div class="page-head">
      <div class="eyebrow">03 · Recover remaining value</div>
      <h1>WasteRoute</h1>
      <p>A product isn't waste until nobody can use it. Tell us its condition. You get the right route in the right order: reuse first, recycling last.</p>
    </div>
    ${journeyBar()}
    <form id="route-form" class="card">
      <div class="row">
        ${field('Product', 'name', { value: pre.name, attrs: 'required placeholder="e.g. Old phone"' })}
        ${select('Type', 'category', CATS, pre.category)}
      </div>
      ${radios('Condition', 'condition', [
        ['working', 'Fully functional'],
        ['minor', 'Functional with minor defects'],
        ['broken', 'Broken or nonfunctional'],
        ['unsafe', 'Damaged battery or other safety concern'],
      ], pre.condition)}
      ${radios('Do you still have a meaningful use for it?', 'hasUse', [['yes', 'Yes'], ['no', 'No']], pre.hasUse, true)}
      <div class="actions"><button class="btn" type="submit">Find its next life</button></div>
    </form>
    <div id="route-result" aria-live="polite"></div>`;
  }

  function runRoute(data) {
    S.setDraft('route', data);
    const out = document.getElementById('route-result');
    const r = L.routeProduct(data);
    const prod = S.ensureProduct(data.name, data.category);
    const tierBadge = { Keep: '', Repair: 'blue', Reuse: '', Recycle: 'amber', Hazardous: 'red' };

    const routesHtml = r.routes.map((x, i) => `
      <div class="route"><div class="n">${i + 1}</div><div>
        <h4>${esc(x.title)} <span class="badge ${tierBadge[x.tier] || ''}">${x.tier}</span></h4>
        <p>${esc(x.why)}</p>
        <div class="linkrow">${x.internal ? `<a class="btn secondary sm" href="${x.internal}">Open Fix or Replace</a>` : ''}${linkBtns(x.links)}</div>
      </div></div>`).join('');

    const ri = S.get().drafts.routeIssue;
    const carriedIssue = ri && ri.name && ri.name.toLowerCase() === (data.name || '').trim().toLowerCase() ? ri.text : '';

    const wipe = r.dataWipe
      ? `<div class="card"><h3>Before it leaves your hands: remove your data</h3>
         <p class="small">Concern about personal data is a common reason people keep old devices in a drawer. Tick through this list.</p>
         ${L.dataWipeChecklist(data.category).map((t) => `<label class="choice"><input type="checkbox"><span>${esc(t)}</span></label>`).join('')}</div>`
      : '';

    const listing = r.listingEligible
      ? `<div class="card"><h3>Listing draft</h3>
         <p class="small">Built only from what you type. No price, repair or condition is invented.</p>
         <form id="listing-form" class="row" style="margin-top:10px">
           ${field('Known issue (optional)', 'issue', { value: carriedIssue, hint: carriedIssue ? 'Carried over from the problem you described in Fix or Replace. Edit or clear it.' : '', attrs: 'placeholder="e.g. Reduced battery runtime"' })}
           ${field('Includes (optional)', 'includes', { attrs: 'placeholder="e.g. charging cable, case"' })}
           ${field('Repair history (optional)', 'repairs', { attrs: 'placeholder="Only if a repair was actually done"' })}
           ${field('Asking price ($, optional)', 'price', { type: 'number', attrs: 'min="0" step="any"' })}
           ${r.electronic ? check('Data removed and factory reset completed', 'wiped', false) : ''}
         </form>
         <div class="listing" id="listing-out"></div>
         <div class="actions"><button class="btn" data-act="copy-listing">Copy listing</button>
           <a class="btn secondary" id="comparables" target="_blank" rel="noopener noreferrer" href="#">Compare sold prices on eBay ↗</a></div>
       </div>`
      : '';

    out.innerHTML = `<div class="result">
      <div class="verdict ${data.condition === 'unsafe' ? 'bad' : data.hasUse === 'yes' ? 'info' : 'good'}"><h3>${esc(r.headline)}</h3></div>
      ${r.warnings.length ? `<div class="card"><ul class="cautions">${r.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul></div>` : ''}
      <div class="card"><h3>Recommended order</h3>${routesHtml}
        <p class="note">Local acceptance rules and product safety must be verified. A listing does not guarantee a sale, and donation does not guarantee reuse.</p></div>
      ${wipe}${listing}
      ${data.condition !== 'unsafe' && data.hasUse !== 'yes' ? `
      <div class="card"><h3>Log what you did</h3>
        <form id="outcome-form" class="row">
          ${select('Route taken', 'route', [['resale', 'Resold'], ['gift', 'Gave away'], ['donate', 'Donated'], ['tradein', 'Traded in'], ['recycle', 'Recycled']], 'resale')}
          ${select('Status', 'status', [['initiated', 'In progress (listed, scheduled…)'], ['confirmed', 'Completed']], 'initiated')}
          ${field('Proceeds ($, optional)', 'proceeds', { type: 'number', attrs: 'min="0" step="any"' })}
        </form>
        <button class="btn" data-act="log-outcome">Save</button><span id="outcome-msg" class="small" style="margin-left:10px"></span>
        <p class="note">Selling an old product does not justify buying another. Proceeds are logged as financial recovery, not environmental savings. A listing is not counted until the transfer is confirmed.</p>
      </div>` : ''}
    </div>`;

    if (r.listingEligible) {
      const form = document.getElementById('listing-form');
      const upd = () => {
        const f = readForm(form);
        const l = L.buildListing({ ...f, name: data.name, condition: data.condition });
        document.getElementById('listing-out').innerHTML = `<span class="t">${esc(l.title)}</span>${esc(l.body)}`;
        document.getElementById('comparables').href = l.comparablesUrl;
        out.dataset.listing = `${l.title}\n\n${l.body}`;
      };
      form.addEventListener('input', upd);
      form.addEventListener('submit', (e) => e.preventDefault());
      upd();
    }
    handlers['copy-listing'] = async () => {
      const text = out.dataset.listing || '';
      try { await navigator.clipboard.writeText(text); toast('Listing copied'); } catch (_) {
        const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); toast('Listing copied');
      }
    };
    handlers['log-outcome'] = (btn) => {
      const f = readForm(document.getElementById('outcome-form'));
      const proceeds = L.num(f.proceeds);
      S.addEvent({
        productId: prod.id,
        type: f.route === 'recycle' ? 'recycle' : 'recovery',
        status: f.status,
        label: `${{ resale: 'Resold', gift: 'Gave away', donate: 'Donated', tradein: 'Traded in', recycle: 'Recycled' }[f.route]}: ${data.name}`,
        proceedsUsd: Number.isFinite(proceeds) ? proceeds : 0,
        category: data.category,
      });
      btn.disabled = true;
      document.getElementById('outcome-msg').innerHTML = f.status === 'confirmed' ? 'Saved as completed.' : 'Saved as in progress. Confirm it in <a href="#/insights">My Insights</a>.';
    };
  }

  /* ---------------------------------------------------------------- INSIGHTS */
  const TYPE_LABEL = {
    repair: 'Repair', purchase_avoided: 'Purchase avoided', purchase_deferred: 'Purchase deferred', secondhand: 'Secondhand instead',
    purchase_made: 'Purchase made', recovery: 'Product transferred', recycle: 'Recycled',
  };
  const STATUS_BADGE = { initiated: ['In progress', 'amber'], confirmed: ['Confirmed', ''], declined: ['Did not happen', 'grey'] };

  function viewInsights() {
    const st = S.get();
    const sum = L.summarizeEvents(st.events);
    const entries = st.consumption.entries;
    const goal = st.consumption.goal;
    const gp = L.goalProgress(entries, goal);
    const latest = S.latestEntry();
    const thisMonth = new Date().toISOString().slice(0, 7);
    const cur = entries.find((e) => e.month === thisMonth) || {};
    const der = latest ? L.deriveConsumption(latest) : null;
    const beh = L.analyzeBehavior({ events: st.events, entries, goal, today: today() });

    const rows = st.events.map((e) => {
      const [bt, bc] = STATUS_BADGE[e.status] || ['', 'grey'];
      let act = '';
      if (e.status === 'initiated') {
        if (e.type === 'purchase_deferred') {
          const due = e.due && e.due <= today();
          act = `<span class="small">${due ? '<b>Due now</b>' : 'Reassess on ' + esc(e.due)} · Did you buy it?</span>
            <button class="btn sm" data-act="ev-notbought" data-id="${e.id}">No, skipped it</button>
            <button class="btn secondary sm" data-act="ev-bought" data-id="${e.id}">Yes, bought it</button>`;
        } else {
          act = `${e.type === 'recovery' ? `<input type="number" min="0" step="any" placeholder="Proceeds $" aria-label="Proceeds" id="pr-${e.id}" style="width:110px;padding:5px 8px" value="${e.proceedsUsd || ''}">` : ''}
            <button class="btn sm" data-act="ev-confirm" data-id="${e.id}">Confirm done</button>
            <button class="btn secondary sm" data-act="ev-void" data-id="${e.id}">Didn't happen</button>`;
        }
      }
      act += ` <button class="btn danger sm" data-act="ev-del" data-id="${e.id}" aria-label="Delete entry">Delete</button>`;
      return `<tr><td>${esc(e.createdAt.slice(0, 10))}</td><td><b>${TYPE_LABEL[e.type] || e.type}</b><br>${esc(e.label)}${e.model ? `<details class="small"><summary>Modeled figure</summary>${kg(e.model.deferredKg)} manufacturing emissions deferred over ${yrs(e.model.periodYears)} yr (${esc(e.model.unit)}). Basis: ${esc(e.model.basis)}. Confidence: ${esc(e.model.confidence)}. ${e.model.rangeKg ? 'Plausible range ' + kg(e.model.rangeKg[0]) + ' to ' + kg(e.model.rangeKg[1]) + '. ' : ''}Assumptions: ${esc(e.model.assumptions.join('; '))}.</details>` : ''}</td><td><span class="badge ${bc}">${bt}</span></td><td>${act}</td></tr>`;
    }).join('');

    const hist = entries.slice(-6).map((e) => {
      const max = Math.max(...entries.slice(-6).map((x) => L.num(x.purchases) || 0), goal && goal.metric === 'purchases' ? L.num(goal.target) : 0, 1);
      const v = L.num(e.purchases) || 0;
      const over = goal && goal.metric === 'purchases' && v > L.num(goal.target);
      return `<div class="hist"><span>${esc(e.month)}</span><div class="bar ${over ? 'over' : ''}"><i style="width:${(v / max) * 100}%"></i></div><span>${v} bought</span></div>`;
    }).join('');

    queueMicrotask(wireInsights);

    return `
    <div class="page-head">
      <div class="eyebrow">Outcomes and habits</div>
      <h1>My Insights</h1>
      <p>Only actions you confirm are counted. Recommendations and plans are shown separately so nothing is claimed that did not happen.</p>
    </div>

    <h2 style="margin-top:0">Impact ledger</h2>
    <p class="small">Three separate columns, never added together: what a model says could happen, what you plan or have started, and what you report as done. Everything here is self-reported or modeled from your own inputs. Nothing is verified by Fixworthy.</p>

    <h3>1 · Completed (you confirmed these)</h3>
    <div class="grid g4">
      <div class="stat"><div class="label">Repairs completed</div><div class="value">${sum.repairs}</div></div>
      <div class="stat"><div class="label">Purchases avoided</div><div class="value">${sum.avoided}</div><div class="sub">cancelled, not just postponed</div></div>
      <div class="stat"><div class="label">Products transferred</div><div class="value">${sum.transferred}</div><div class="sub">sold, given or traded</div></div>
      <div class="stat"><div class="label">Collected for recycling</div><div class="value">${sum.recycled}</div><div class="sub">material recovery not measured</div></div>
    </div>
    <div class="grid g4" style="margin-top:16px">
      <div class="stat"><div class="label">Products kept in use</div><div class="value">${sum.retained}</div><div class="sub">by repair or cancelled replacement</div></div>
      <div class="stat"><div class="label">Extra service life reported</div><div class="value">${yrs(sum.extraYearsReported)} yr</div><div class="sub">your own estimates</div></div>
      <div class="stat"><div class="label">Spend avoided (confirmed)</div><div class="value">${usd(sum.expenditureAvoided, 0)}</div></div>
      <div class="stat"><div class="label">Resale proceeds (financial only)</div><div class="value">${usd(sum.resaleProceeds, 0)}</div></div>
    </div>
    <p class="note">${sum.confirmedOutcomes} confirmed outcome${sum.confirmedOutcomes === 1 ? '' : 's'} cover ${sum.distinctProducts} distinct product${sum.distinctProducts === 1 ? '' : 's'}.
      ${sum.overlap > 0 ? `${sum.overlap} outcome${sum.overlap === 1 ? ' touches' : 's touch'} a product already counted, such as a repair that also cancelled a replacement. That is one avoided manufacturing event, not two.` : 'Overlapping outcomes on one product are counted once as an underlying event.'}
      Resale proceeds are money, not an environmental saving. Collected for recycling means handed to a collection route, not that materials were recovered. No carbon figure is derived here from money.</p>

    <h3>2 · Planned or in progress</h3>
    <div class="grid g4">
      <div class="stat"><div class="label">Still in progress</div><div class="value">${sum.pending}</div><div class="sub">started, not yet confirmed</div></div>
      <div class="stat"><div class="label">Purchases postponed</div><div class="value">${sum.postponed}</div><div class="sub">waiting, may still be bought</div></div>
      <div class="stat"><div class="label">Listed or scheduled</div><div class="value">${sum.listedOrScheduled}</div><div class="sub">a listing is not a completed transfer</div></div>
    </div>

    <h3>3 · Modeled potential (an estimate, not a measurement)</h3>
    <div class="card">
      ${sum.modeledProducts + sum.modeledProductsPending > 0 ? `
      <div class="grid g3">
        <div class="stat"><div class="label">Manufacturing emissions deferred · confirmed repairs (kg CO₂e)</div><div class="value">${sum.modeledProducts ? kg(sum.modeledDeferredKgConfirmed) : '—'}</div><div class="sub">${sum.modeledProducts} product${sum.modeledProducts === 1 ? '' : 's'}, counted once each</div></div>
        <div class="stat"><div class="label">If pending repairs are completed (kg CO₂e)</div><div class="value">${sum.modeledProductsPending ? kg(sum.modeledDeferredKgPending) : '—'}</div><div class="sub">${sum.modeledProductsPending} product${sum.modeledProductsPending === 1 ? '' : 's'}</div></div>
      </div>
      <p class="note"><b>Deferred, not avoided.</b> Each figure is the Fix or Replace comparison saved with the repair: the new device's making footprint spread over its expected life, for the extra years you expected, minus the repair part. A replacement will probably still be needed later. A cancelled purchase on the same product is not added again. Unit: kg CO₂e. Assumptions, basis and confidence are stored with each repair in Activity below and in the export. Self-reported repairs only count after you confirm them.</p>`
      : '<p class="small">No modeled figures yet. They appear when you choose "I will repair it" in Fix or Replace for a product with a footprint figure, and appear as confirmed once you confirm the repair.</p>'}
    </div>

    <div class="card" style="margin-top:16px">
      <h3>Activity</h3>
      ${st.events.length ? `<div class="table-wrap"><table><thead><tr><th>Date</th><th>Item</th><th>Status</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p class="small">Nothing yet. Actions you choose in Fix or Replace, BeforeYouBuy and WasteRoute appear here.</p>'}
    </div>

    <h2>What your data shows</h2>
    <div class="card" id="behavior-card">
      ${beh.notes.length
        ? `<ul class="cautions">${beh.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>
           <p class="note">Computed only from what you logged here, with the counts shown. Small numbers say little, and there is no benchmark or comparison with other people. Decisions you did not log are not counted.</p>`
        : '<p class="small">Nothing to analyze yet. Log decisions in BeforeYouBuy and save a monthly check-in, and patterns from your own entries appear here: how many decisions ended without a purchase, how many were prompted by an ad or trend, what happens after you wait, and how your clothing purchases change from month to month.</p>'}
    </div>

    <h2>Consumption insights <span class="badge grey">optional</span></h2>
    <div class="card">
      <p class="small">A short monthly check-in about clothing purchases. You set your own target. No bank connection.</p>
      <form id="cons-form">
        <div class="row">
          ${field('Month', 'month', { type: 'month', value: thisMonth, attrs: 'required' })}
          ${field('Total discretionary spend ($)', 'totalSpend', { type: 'number', value: val(cur.totalSpend), attrs: 'min="0" step="any"', hint: 'Optional. Used for spending concentration.' })}
          ${field('Clothing spend ($)', 'clothingSpend', { type: 'number', value: val(cur.clothingSpend), attrs: 'min="0" step="any" required' })}
          ${field('Clothing purchases (count)', 'purchases', { type: 'number', value: val(cur.purchases), attrs: 'min="0" step="1" required' })}
        </div>
        <div class="row">
          ${field('…rarely or never used', 'rarelyUsed', { type: 'number', value: val(cur.rarelyUsed), attrs: 'min="0" step="1"' })}
          ${field('…you regret', 'regretted', { type: 'number', value: val(cur.regretted), attrs: 'min="0" step="1"' })}
          ${field('…prompted by an ad or sale', 'adDriven', { type: 'number', value: val(cur.adDriven), attrs: 'min="0" step="1"' })}
        </div>
        <div class="actions" style="margin-top:0"><button class="btn" type="submit">Save month</button></div>
      </form>
    </div>

    ${der && der.valid ? `
    <div class="card">
      <h3>Latest: ${esc(latest.month)}</h3>
      <div class="grid g4">
        <div class="stat"><div class="label">Projected clothing spend / year</div><div class="value">${usd(der.annualProjection, 0)}</div><div class="sub">this month × 12</div></div>
        <div class="stat"><div class="label">Share of discretionary spend</div><div class="value">${pct(der.concentration)}</div></div>
        <div class="stat"><div class="label">Average price per item</div><div class="value">${usd(der.avgPrice)}</div></div>
        <div class="stat"><div class="label">Purchases rarely used</div><div class="value">${pct(der.underutilization)}</div></div>
        <div class="stat"><div class="label">Purchases regretted</div><div class="value">${pct(der.regretShare)}</div><div class="sub">est. ${usd(der.regretSpendEstimate, 0)} (avg price × count)</div></div>
        <div class="stat"><div class="label">Ad or sale driven</div><div class="value">${pct(der.adShare)}</div></div>
      </div>
      <p class="note">Self-reported figures. The regret amount is an estimate using your average price. No environmental impact is assumed for clothing.</p>
    </div>` : ''}

    <div class="card">
      <h3>Your goal</h3>
      <form id="goal-form" class="row" style="align-items:end">
        ${select('Track', 'metric', [['purchases', 'Purchases per month'], ['spend', 'Clothing spend per month ($)']], goal ? goal.metric : 'purchases')}
        ${field('Target (at or under)', 'target', { type: 'number', value: goal ? goal.target : '', attrs: 'min="0" step="any" required' })}
        <div><button class="btn" type="submit">Set goal</button></div>
      </form>
      ${gp ? `<div class="verdict ${gp.atOrUnderGoal ? 'good' : 'warn'}" style="margin-top:14px"><h3>${gp.atOrUnderGoal ? 'At or under your goal' : 'Over your goal'}</h3>
        <p>Latest ${gp.metric === 'spend' ? usd(gp.latest, 0) : gp.latest} vs target ${gp.metric === 'spend' ? usd(gp.target, 0) : gp.target}${gp.changeSinceFirst != null ? `. Change since first entry: ${gp.changeSinceFirst > 0 ? '+' : ''}${gp.metric === 'spend' ? usd(gp.changeSinceFirst, 0) : gp.changeSinceFirst}.` : '.'}</p></div>` : ''}
      ${hist ? `<div style="margin-top:12px">${hist}</div>` : ''}
    </div>

    <h2>Your data</h2>
    <div class="card">
      <p class="small">Stored only in this browser. Export before clearing site data or switching devices.</p>
      <div class="actions" style="margin-top:0"><button class="btn secondary" data-act="export">Export JSON</button><button class="btn danger" data-act="wipe">Delete all my data</button></div>
    </div>`;
  }

  function wireInsights() {
    const rerender = () => { const y = window.scrollY; render(); window.scrollTo(0, y); };
    const idOf = (t) => t.dataset.id;
    handlers['ev-confirm'] = (t) => {
      const id = idOf(t);
      const inp = document.getElementById('pr-' + id);
      const patch = { status: 'confirmed' };
      if (inp) patch.proceedsUsd = L.num(inp.value) || 0;
      S.updateEvent(id, patch); rerender();
    };
    handlers['ev-void'] = (t) => { S.updateEvent(idOf(t), { status: 'declined' }); rerender(); };
    // A postponed purchase is resolved either way: skipped (counts as avoided) or bought (logged as a purchase, not "did not happen").
    handlers['ev-notbought'] = (t) => { S.updateEvent(idOf(t), { status: 'confirmed', type: 'purchase_avoided', viaDeferral: true }); rerender(); };
    handlers['ev-bought'] = (t) => { S.updateEvent(idOf(t), { status: 'confirmed', type: 'purchase_made', viaDeferral: true }); rerender(); };
    handlers['ev-del'] = (t) => { S.removeEvent(idOf(t)); rerender(); };
    handlers.export = () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([S.exportJson()], { type: 'application/json' }));
      a.download = 'fixworthy-data.json'; a.click(); URL.revokeObjectURL(a.href);
    };
    handlers.wipe = (t) => {
      if (t.dataset.armed) { S.reset(); rerender(); toast('All data deleted'); return; }
      t.dataset.armed = '1'; t.textContent = 'Click again to confirm delete';
      setTimeout(() => { if (t.isConnected) { delete t.dataset.armed; t.textContent = 'Delete all my data'; } }, 4000);
    };
    const cf = document.getElementById('cons-form');
    cf.addEventListener('submit', (e) => {
      e.preventDefault();
      const f = readForm(cf);
      const d = L.deriveConsumption(f);
      if (!d.valid) { toast(d.error); return; }
      S.saveEntry(f); toast('Month saved'); rerender();
    });
    const gf = document.getElementById('goal-form');
    gf.addEventListener('submit', (e) => {
      e.preventDefault();
      const f = readForm(gf);
      S.setGoal({ metric: f.metric, target: Number(f.target) }); toast('Goal set'); rerender();
    });
  }

  /* ---------------------------------------------------------------- RESEARCH */
  function viewResearch() {
    queueMicrotask(async () => {
      const calc = () => {
        const g = (id) => { const el = document.getElementById(id); return el ? el.value : ''; };
        const p = L.pilotScenario({ assessments: g('p-a'), cancelRate: g('p-r'), avgValue: g('p-v') });
        const po = document.getElementById('p-out');
        if (po) po.innerHTML = p ? `<b>${Math.round(p.avoided)}</b> purchases avoided · <b>${usd(p.spendAvoided, 0)}</b> potential spend avoided` : 'Enter valid numbers.';
        const s = L.smartphoneScenario({ transactions: g('s-t'), grams: g('s-g'), displacement: g('s-d') });
        const so = document.getElementById('s-out');
        if (so) so.innerHTML = s ? `<b>${Math.round(s.displaced)}</b> new devices potentially displaced · <b>${Math.round(s.massKg)} kg</b> of product mass transferred (not necessarily waste prevented)` : 'Enter valid numbers.';
      };
      const v = document.getElementById('view');
      v.addEventListener('input', (e) => { if (/^[ps]-/.test(e.target.id || '')) calc(); });
      calc();
      await loadData();
      const box = document.getElementById('data-summary');
      if (!box) return;
      if (!DATA) { box.innerHTML = `<p class="verdict warn">The footprint dataset could not be loaded${dataError ? ' (' + esc(dataError) + ')' : ''}. Its summary is unavailable here; the app falls back to manual footprint entry.</p>`; return; }
      const byCat = {}; const byMaker = {};
      DATA.models.forEach((m) => { byCat[m.cat] = (byCat[m.cat] || 0) + 1; byMaker[m.maker] = (byMaker[m.maker] || 0) + 1; });
      const list = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${esc(k)} ${n}`).join(' · ');
      box.innerHTML = `<p><b>${DATA.models.length.toLocaleString('en-US')} manufacturer records</b> (dataset v${esc(DATA.version)}, built ${esc(DATA.built)}).</p>
        <p class="small">By type: ${list(byCat)}.<br>By maker: ${list(byMaker)}.</p>`;
    });
    return `
    <div class="page-head">
      <div class="eyebrow">Evidence base</div>
      <h1>Research behind Fixworthy</h1>
      <p>Three problems, three interventions at different points in a product's life, each with its own research section: <a href="#r-fix">Fix or Replace</a>, <a href="#r-buy">BeforeYouBuy</a> and <a href="#r-route">WasteRoute</a>. Every claim is labeled as a published finding, excerpt-checked, a design choice, illustrative or untested.</p>
    </div>

    <div class="verdict warn"><p><b>Status.</b> No participant study of Fixworthy has been run, so its effect on behavior or the environment is not measured. The unit tests and browser tests check that the software behaves as specified. They are not evidence of impact.</p>
      <p style="margin-top:8px"><b>How the figures were checked (2026-12-10).</b> The publisher pages were not reachable from the build environment. Each published figure below was cross-checked against abstract-level and press excerpts found through web search, not the full text. A second attempt to open four primary pages also failed. Where an excerpt did not confirm a number from the project brief (for example a 34% lower annual footprint), the number was removed.</p></div>

    <h2 id="r-method">How to read this page</h2>
    <div class="card prose">
      <p>Each of the three tools has its own section with the same seven parts: the problem, the evidence, existing solutions, their limits, why we chose this intervention, how the app implements it, and how real impact could be measured. Sections do not depend on each other.</p>
      <ul>
        <li><span class="badge">Published finding</span> A figure or conclusion reported by a source. It describes that study's population and scenario, not Fixworthy.</li>
        <li><span class="badge blue">Excerpt-checked</span> Seen in a search-result excerpt or secondary copy of the source. The primary text could not be opened from the build environment, so treat the exact number with care.</li>
        <li><span class="badge amber">Design choice</span> Our decision. It is not a research result.</li>
        <li><span class="badge red">Untested</span> A hypothesis about this app that no one has measured.</li>
      </ul>
    </div>

    <h2 id="r-fix">1 · Fix or Replace: repair behavior and product lifespan</h2>
    <div class="card prose"><dl class="rs">
      <dt>Problem</dt>
      <dd>Working or repairable products are often replaced, and electronics are the fastest-growing waste stream. People deciding on a repair quote usually have only the quote and the price of a new device to go on.</dd>
      <dt>Evidence</dt>
      <dd><ul>
        <li><span class="badge">Published finding</span> 62 Mt of e-waste were generated in 2022, up 82% from 2010, and 82 Mt are projected for 2030. 22.3% was documented as collected and recycled. (ITU/UNITAR, Global E-waste Monitor 2024; global figures.)</li>
        <li><span class="badge blue">Excerpt-checked</span> The German Environment Agency (UBA) reports that the first useful service life of most product groups it studied has shortened in recent years (TEXTE 09/2020, Prakash et al.). Its 2015 interim report on large household appliances is reported to give a defect as the main reason for replacement (55.6% of replacement purchases in 2012) and to find that almost a third of such appliances were replaced while still working. Germany, large appliances; not phones or laptops.</li>
        <li><span class="badge blue">Excerpt-checked</span> In the 2020 special Eurobarometer, as quoted in a secondary copy of an EU Parliament research briefing, cost was the most important reason for avoiding repair of electric and electronic products, and 31% of EU respondents had repaired a product in the previous six months. A separate Euroconsumers study also reports repair cost as the main reason for not repairing.</li>
        <li><span class="badge">Published finding</span> Survey of 922 repair-experienced volunteers in 14 countries: personal values, beliefs and attitudes were the main drivers of intention to repair; access to repair, economic benefit and ease of repair were key enablers. (Parajuly et al., <i>J. Industrial Ecology</i> 28(1), online 2023.) Volunteers at repair events are not typical consumers.</li>
        <li><span class="badge blue">Excerpt-checked</span> The US Federal Trade Commission's 2021 report to Congress, <i>Nixing the Fix</i>, concluded that most manufacturer justifications for repair restrictions were not supported by the record, and that restrictions (design that complicates repair, parts and tools availability, software locks, warranty terms) limit consumer choice and steer people toward manufacturer repair or replacement. It also noted the burden may fall harder on lower-income communities. Read from search-result summaries only; the report itself was not loaded.</li>
      </ul></dd>
      <dt>Existing solutions</dt>
      <dd>Repair guides and parts (iFixit), community repair events (Repair Café), manufacturer and third-party repair, trade-in programs. <span class="badge grey">Not independently audited</span></dd>
      <dt>Limits of those solutions</dt>
      <dd>They help once you have decided to repair. As far as we can tell from their public descriptions, they do not put a repair quote and a replacement price side by side as cost per year, or show what the repair would avoid. That is our reading, not a tested comparison.</dd>
      <dt>Why this intervention</dt>
      <dd>Cost is the most-cited barrier in the surveys above, and the repair-intention study found values and attitudes matter most among people who already repair. So Fix or Replace leads with money per year and a concrete next step, and puts the environmental comparison second. <span class="badge amber">Design choice</span></dd>
      <dt>How the app implements it</dt>
      <dd>Cost per year for repair, refurbished and new options; break-even and a sensitivity table; an unsafe-product flag that overrides the cost verdict and hides the environmental comparison; a manufacturing-footprint comparison from the bundled manufacturer-report dataset (or your own figures) with its source, units and confidence; Keep It Longer for the per-year footprint of keeping a device; a next step that is logged as in progress and counted only when you confirm it in My Insights.</dd>
      <dt>How actual impact could be measured</dt>
      <dd><span class="badge red">Untested</span> Randomize people facing a real repair decision to generic information or to Fix or Replace. Primary outcome: confirmed repair versus replacement at 7 and 30 days. Secondary: how many extra years of use the person reports at 6 and 12 months. Limits: outcomes are self-reported, people may drop out, and the footprint figures are calculated, never measured. No such study has been run.</dd>
    </dl></div>

    <h2 id="r-buy">2 · BeforeYouBuy: impulse buying, advertising, fast fashion and behavioral interventions</h2>
    <div class="card prose"><dl class="rs">
      <dt>Problem</dt>
      <dd>Purchases made because of an advertisement, a sale, a trend or an upgrade cycle, rather than a need, and clothing that is bought in volume and worn little.</dd>
      <dt>Evidence</dt>
      <dd><ul>
        <li><span class="badge">Published finding</span> Worldwide, clothing utilisation (the average number of times a garment is worn) fell 36% compared with 15 years earlier, and clothing production roughly doubled over the same period. (Ellen MacArthur Foundation, <i>A New Textiles Economy</i>, 2017.) Global; a report, not a peer-reviewed study.</li>
        <li><span class="badge">Published finding</span> US textiles in 2018: 17 million tons generated, about 11.3 million tons landfilled, 14.7% recycled. Reuse is not counted. (US EPA.)</li>
        <li><span class="badge blue">Excerpt-checked</span> A 2019 meta-analysis of impulse buying in the <i>Journal of the Academy of Marketing Science</i> (231 samples, more than 75,000 consumers) treats marketing stimuli as one group of triggers and tests advertising intensity as a moderator. Another meta-analysis reports correlations of about 0.46 between impulsiveness and impulse buying and about 0.34 between materialism and impulse buying. These are correlations. We did not find, in what we could check, direct causal evidence that advertising exposure raises purchasing.</li>
        <li><span class="badge">Published finding</span> In hypothetical online-shopping scenarios, dark patterns raised purchase impulsivity, and three behavioral interventions reduced it by different amounts depending on the pattern. (Sin, Harris, Nilsson, Beck, <i>Behavioural Public Policy</i>.) Impulsivity in a scenario is not real buying.</li>
        <li><span class="badge blue">Excerpt-checked</span> A University of Michigan dissertation on impulse buying and e-commerce reports that a delay of about 25 hours lowered the urge to buy and purchase intent online, that a 10-minute delay in a lab study did not reduce impulse purchases (all participants kept shopping during the delay), and that spending about 3.5 minutes listing reasons for and against buying lowered the urge. A dissertation, not a peer-reviewed paper, and not replicated in what we found.</li>
        <li><span class="badge">Published finding</span> "Think Twice" (Joanes, Geiger, Gwozdz, <i>Environment and Behavior</i> 2025, N=415): only the combined intervention (information, goal setting, feedback, commitment, self-regulation) cut clothing purchases significantly versus control and information-only after one month, by about 58.59% with individual goals and 46.82% with collective goals relative to the month before. At three months purchases fell in every group including control. These percentages are not a forecast for this app.</li>
        <li><span class="badge blue">Excerpt-checked</span> The OECD working paper <i>Dark commercial patterns</i> (Digital Economy Papers No. 336, 2022) defines such practices and reviews evidence on how common and effective they are and how they harm consumers. Read from its summary only; figures from it are not restated here.</li>
        <li><span class="badge blue">Excerpt-checked</span> The US Government Accountability Office (GAO-25-107165, December 2024) reports that federal efforts on textile waste are fragmented, that textile recycling technology is at an early stage, and that EPA aims to develop a national textile recycling strategy. Summary only; the report was not loaded.</li>
      </ul></dd>
      <dt>Existing solutions</dt>
      <dd>Shopping-delay and interruption apps (for example Second Thought), budgeting apps (YNAB, Rocket Money), fashion ratings (Good On You), wardrobe apps (Whering). <span class="badge grey">Not independently audited</span> Competitors were not tested and may overlap with what is described here.</dd>
      <dt>Limits of those solutions</dt>
      <dd>From their public descriptions: a delay alone does not ask whether you already own something that meets the need, budgeting tools see spending after the fact, and brand ratings address the producer rather than whether you need the item. The dissertation above suggests a plain short wait can fail if the person keeps shopping. This is our reading of the sources, not a head-to-head test.</dd>
      <dt>Why this intervention</dt>
      <dd>The better-supported parts of the evidence are reflection (listing reasons for and against), a longer wait, and the combination of goals, feedback and commitment. So BeforeYouBuy asks for the main trigger, existing alternatives and expected uses, offers optional reflection, offers a wait of one to thirty days with a reminder, and ties into a personal goal you set. The 2-minute pause is a convenience with weaker support than the reflection or a longer wait. <span class="badge amber">Design choice</span></dd>
      <dt>How the app implements it</dt>
      <dd><ul>
        <li><b>Advertisement-driven purchases:</b> the main reason can be "advertisement or discount" or "trend or upgrade", which leads to "consider postponing or an alternative". The monthly check-in records how many clothing purchases were prompted by an ad or sale.</li>
        <li><b>Unnecessary upgrades:</b> "trend or upgrade" and "you already own something that works" both lead to pause. Replacing broken electronics points to Fix or Replace first.</li>
        <li><b>Fast fashion:</b> the app does not detect fast fashion by brand or price. It applies the general checks to clothing: cost per wear, the trigger, what you already own, secondhand links, a monthly purchase count and your own goal. No carbon figure is shown for clothing.</li>
        <li><b>Expected utility and cost per use:</b> price divided by the uses you expect. The number of uses is your own estimate.</li>
        <li><b>Existing alternatives without mandatory inventory:</b> one yes, no or unsure question and an optional description. Nothing has to be catalogued.</li>
        <li><b>Postponement and goals:</b> a saved reminder that you resolve later in My Insights as skipped or bought, and a monthly goal that BeforeYouBuy shows when you consider a clothing purchase. Nothing blocks a purchase.</li>
      </ul></dd>
      <dt>How actual impact could be measured</dt>
      <dd><span class="badge red">Untested</span> A randomized pilot with a control group: primary outcome is the share of assessed purchases not made after 7 and 30 days, confirmed by the person. Also track monthly clothing purchases against the person's own goal, the share of purchases they regret or rarely use, and total discretionary spending so that avoided purchases are not simply moved elsewhere. Because every group in Think Twice reduced purchases by month three, a control arm is essential. Without a bank connection all outcomes are self-reported.</dd>
    </dl></div>

    <h2 id="r-route">3 · WasteRoute: product recovery, reuse barriers and rebound effects</h2>
    <div class="card prose"><dl class="rs">
      <dt>Problem</dt>
      <dd>Unwanted products sit in storage or are discarded while still useful, people are unsure how to remove their data or where to send things, and reuse may not displace new production one for one.</dd>
      <dt>Evidence</dt>
      <dd><ul>
        <li><span class="badge">Published finding</span> In a survey of roughly 3,700 US consumers, about 39% of unwanted electronics were in storage, about 1 in 10 were recycled and a similar share resold. Data-security worries were associated with storing. (Saeedi et al., <i>Sustainability</i> 2026.) One survey, not a national count.</li>
        <li><span class="badge">Published finding</span> Only 22.3% of global e-waste in 2022 was documented as collected and recycled (ITU/UNITAR 2024). 14.7% of US textiles were recycled in 2018, with reuse not counted (US EPA).</li>
        <li><span class="badge">Published finding</span> A US smartphone model found an average rebound of 29% (27% to 46% depending on the model), from imperfect substitution of reused for new phones and from re-spending of savings. About a third of the emission savings from reuse, and in some scenarios all of it, could be lost. (Makov and Font Vivanco, <i>Frontiers in Energy Research</i> 2018, abstract.)</li>
        <li><span class="badge">Published finding</span> A stock-and-flow model of the US smartphone market found second-hand trade raises total use time by 17%, cuts demand for new phones by 15% and avoids about 14% of production emissions, while shorter ownership offsets nearly half of the potential gain. (Amatuni et al., <i>Communications Earth &amp; Environment</i> 7:148, 2026.) <span class="badge blue">Excerpt-checked</span> Search-result summaries of the abstract state that each second-hand transaction extends use time by 40% and displaces 0.40 new devices. The full text was not read. US smartphones only.</li>
        <li><span class="badge">Published finding</span> The general concept of circular-economy rebound: reuse and recycling can raise total production when secondary products do not fully substitute for primary ones, and through price effects. (Zink and Geyer, <i>J. Industrial Ecology</i> 21(3), 2017.)</li>
      </ul></dd>
      <dt>Existing solutions</dt>
      <dd>Resale marketplaces (eBay, Swappa, Poshmark, ThredUp), local gifting (Buy Nothing), trade-in programs, and recycling and drop-off directories (Earth911, EPA, Call2Recycle). <span class="badge grey">Not independently audited</span></dd>
      <dt>Limits of those solutions</dt>
      <dd>Marketplaces help you sell but do not ask whether a gift, donation or repair would be better, and directories start from recycling. None of these addresses the data-security worry that the survey links to storing. Rebound evidence says that getting an item resold is not, by itself, an environmental gain. Our reading of public descriptions.</dd>
      <dt>Why this intervention</dt>
      <dd>Order the options by what keeps a product in use longest, so reuse comes before recycling. Put data removal in front of any electronics hand-off. Treat a damaged battery as a hazard before anything else. Count resale money only as money, because the rebound studies show reuse can be offset by what happens next. <span class="badge amber">Design choice</span></dd>
      <dt>How the app implements it</dt>
      <dd><ul>
        <li><b>Condition-based routing:</b> from the item's condition and whether you still use it, the app recommends keep, repair check, resale, gifting, donation, trade-in or recycling, in that order of preference.</li>
        <li><b>Generated listing:</b> built only from the product name, condition and the optional details you type (known issue, what is included, repair history, asking price). An issue you described in Fix or Replace is carried over and can be edited. Price, condition and repairs are never invented. Broken electronics get a "not working, for parts" listing.</li>
        <li><b>Links:</b> marketplace, gifting, certified-recycler and battery drop-off links, plus a sold-price search. Link destinations have not been verified by loading them.</li>
        <li><b>Personal data removal:</b> a checklist for phones, computers and other electronics: back up, sign out, remove cards, turn off locator, unpair, reset and confirm.</li>
        <li><b>Safety override:</b> a swollen or damaged battery routes to hazardous handling only. There is no listing, no resale and no advice to bin or mail it.</li>
        <li><b>No assumption that selling justifies buying:</b> the app says so, logs proceeds as financial recovery only, and in My Insights counts a transfer only after you confirm it.</li>
      </ul></dd>
      <dt>How actual impact could be measured</dt>
      <dd><span class="badge red">Untested</span> Compare generic recycling links with condition-based routing plus a prepared listing: primary outcome is the share of unwanted items confirmed as transferred, repaired or recycled within 30 days. For rebound, ask whether a replacement of the same kind was bought within 90 days of a sale and what the proceeds were used for. The app cannot observe market-level displacement, so the 0.40 factor stays an outside assumption and is not measured here.</dd>
    </dl></div>

    <h2>Footprint data behind Fix or Replace and Keep It Longer</h2>
    <div class="card prose">
      <div id="data-summary"><p class="small">Loading dataset summary…</p></div>
      <ul>
        <li><b>Source.</b> Manufacturer Product Carbon Footprint sheets collected by <a href="https://github.com/Boavizta/environmental-footprint-data" target="_blank" rel="noopener noreferrer">Boavizta's environmental-footprint-data</a>. License: Open Database License 1.0 for the database, Database Contents License 1.0 for contents. Fixworthy's file is a derived subset, also offered under ODbL 1.0 with this attribution (see <code>DATA_LICENSE.md</code>).</li>
        <li><b>Check against upstream.</b> Every record in the bundled file was compared with the current upstream CSV. All 1,004 were found upstream: 997 are identical on name, total footprint, use-phase share, lifetime and source URL; 7 differ from upstream only in whitespace in the name, with the same values. Our file omits the weight for 5 large monitors where upstream lists one, so weight-based figures are not shown for those. Model coverage ends at reports from 2023.</li>
        <li><b>What a figure means.</b> Unit kg CO₂e. Making footprint = total lifecycle footprint × (1 − use-phase share): making, shipping and end of life. A named model uses its own sheet; otherwise the median of that device type's reports from 2019 on. Lifetimes are what manufacturers assumed.</li>
        <li><b>Repair defers manufacturing, it does not avoid it.</b> Both paths are compared over the same service period (your expected extra years). The new-device path is charged the share of its making footprint those years use (making footprint divided by its expected life, times the years). The repair path is charged the replacement part. The difference is manufacturing emissions <i>deferred</i>: a replacement is still likely to be needed later. Operating energy is excluded unless you enter a yearly difference yourself. Device mass is shown as mass kept in use, not waste prevented.</li>
        <li><b>Replacement part.</b> 7% of the making footprint, the upper end of "5–7% each for battery, camera and display" from Fairphone's summary of its Fairphone 3 life cycle assessment (the full report was not read). It is one phone model. Applied to other parts and device types it is low confidence, and the app says so.</li>
        <li><b>Confidence.</b> High: a sheet for your exact model. Medium: a device-type median. Low: the phone-based part share applied to other device types.</li>
        <li><b>Boavizta's own warning.</b> Its README says manufacturer methods are not transparent and have very large margins of error, and recommends against using the data for accurate impact evaluations or for comparing devices from different manufacturers. Treat results as orders of magnitude.</li>
        <li><b>Not used.</b> A refurbished-product impact range (attributed to ADEME 2022) was in the original dataset but is not shown: it could not be verified, and a desktop range appeared to be copied from laptops. Cost per year is compared instead.</li>
      </ul></div>

    <h2>Illustrative scenarios <span class="badge amber">Illustrative</span></h2>
    <p class="small">Made-up inputs. These show arithmetic, not results from this application.</p>
    <div class="grid g2">
      <div class="card"><h3>BeforeYouBuy pilot</h3>
        <div class="row">${field('Completed assessments', 'p-a', { type: 'number', value: 1000, attrs: 'id="p-a"' })}${field('Assumed cancellation rate (%)', 'p-r', { type: 'number', value: 15, attrs: 'id="p-r"' })}${field('Avg cancelled value ($)', 'p-v', { type: 'number', value: 60, attrs: 'id="p-v"' })}</div>
        <p id="p-out"></p><p class="note">The cancellation rate is an assumption. It would need a controlled evaluation.</p></div>
      <div class="card"><h3>Smartphone reuse</h3>
        <div class="row">${field('Secondhand transactions', 's-t', { type: 'number', value: 1000, attrs: 'id="s-t"' })}${field('Avg device weight (g)', 's-g', { type: 'number', value: 180, attrs: 'id="s-g"' })}${field('New devices displaced per transaction', 's-d', { type: 'number', value: 0.4, attrs: 'id="s-d" min="0" max="1" step="0.05"' })}</div>
        <p id="s-out"></p><p class="note">0.40 is the value that search-result summaries of the Amatuni et al. abstract report for US smartphones today (full text not read). Treat it as an editable assumption for that market only: Makov and Font Vivanco found rebound of 27% to 46% by model, and other scenarios can differ.</p></div>
    </div>

    <h2>Untested hypotheses <span class="badge red">Untested</span></h2>
    <div class="card prose"><p>No study of Fixworthy has been run. Proposed design: <b>control</b> (generic sustainability information), <b>treatment A</b> (personalized financial and environmental assessment), <b>treatment B</b> (A plus commitments and actionable recovery pathways). Measure decisions, then confirmed behavior at 7 and 30 days.</p>
      <ul><li>Fix or Replace: a personalized assessment with a repair pathway raises repair rates versus generic information.</li><li>BeforeYouBuy: necessity check, financial feedback and commitment reduce unnecessary purchasing more than environmental information alone.</li><li>WasteRoute: condition-based routing with prepared listings raises completed recovery versus generic recycling links.</li></ul>
      <p class="small">How each would be measured is described in the three sections above.</p>
      <p class="small">No usability sessions have been run.</p></div>

    <h2>Scope</h2>
    <div class="card table-wrap"><table><thead><tr><th>Included</th><th>Excluded</th><th>Future</th></tr></thead><tbody><tr>
      <td>Fix or Replace with sourced footprint lookup and manual fallback · Keep It Longer · BeforeYouBuy · WasteRoute · Confirmed-outcome ledger · Consumption check-in and analysis of your own entries</td>
      <td>Bank integration · Marketplace automation · Carbon figures for clothing or other goods without a dataset · Refurbished-impact percentages</td>
      <td>Browser extension at checkout · Verified refurbished-impact ranges · Refreshing the dataset from upstream · Participant studies</td></tr></tbody></table></div>

    <h2>Limitations</h2>
    <div class="card prose"><ul>
      <li>Repair is not always best: unsafe equipment, unavailable parts, unsupported software and large efficiency differences can reverse the result. Safety concerns override the cost verdict.</li>
      <li>The app cannot remove structural repair barriers or create recycling infrastructure.</li>
      <li>A cancelled purchase may be replaced by another purchase. People may misjudge future use.</li>
      <li>Money compares cost per year only: no resale value, insurance or performance differences.</li>
      <li>Standalone distribution is hard: people must open it before buying.</li>
    </ul></div>

    <h2>References</h2>
    <div class="card prose"><p class="small">Links were not opened from the build environment. Listed as cited by the sources.</p><ul>
      <li><a href="https://www.itu.int/en/ITU-D/Environment/Pages/Publications/The-Global-E-Waste-Monitor-2024.aspx" target="_blank" rel="noopener noreferrer">ITU/UNITAR, Global E-waste Monitor 2024</a></li>
      <li><a href="https://doi.org/10.1111/jiec.13451" target="_blank" rel="noopener noreferrer">Parajuly et al., Product repair in a circular economy (J. Industrial Ecology)</a></li>
      <li><a href="https://doi.org/10.1017/bpp.2022.11" target="_blank" rel="noopener noreferrer">Sin et al., Dark patterns in online shopping (Behavioural Public Policy)</a></li>
      <li><a href="https://doi.org/10.1177/00139165251315563" target="_blank" rel="noopener noreferrer">Joanes et al., Think Twice (Environment and Behavior, 2025)</a></li>
      <li><a href="https://www.nature.com/articles/s43247-025-03170-8" target="_blank" rel="noopener noreferrer">Amatuni et al., Second-hand smartphones (Communications Earth &amp; Environment, 2026)</a></li>
      <li><a href="https://www.mdpi.com/2071-1050/18/11/5239" target="_blank" rel="noopener noreferrer">Saeedi et al., electronics disposition (Sustainability, 2026)</a></li>
      <li><a href="https://www.epa.gov/facts-and-figures-about-materials-waste-and-recycling/textiles-material-specific-data" target="_blank" rel="noopener noreferrer">US EPA, Textiles: material-specific data</a></li>
      <li><a href="https://doi.org/10.3389/fenrg.2018.00039" target="_blank" rel="noopener noreferrer">Makov and Font Vivanco, Does the Circular Economy Grow the Pie? Rebound effects from smartphone reuse (Frontiers in Energy Research, 2018)</a></li>
      <li><a href="https://doi.org/10.1111/jiec.12545" target="_blank" rel="noopener noreferrer">Zink and Geyer, Circular Economy Rebound (J. Industrial Ecology, 2017)</a></li>
      <li><a href="https://www.umweltbundesamt.de/en/publikationen/influence-of-the-service-life-of-products-in-terms" target="_blank" rel="noopener noreferrer">German Environment Agency, Influence of the service life of products on their environmental impact (TEXTE 09/2020)</a></li>
      <li><a href="https://ellenmacarthurfoundation.org/publications/a-new-textiles-economy-redesigning-fashions-future" target="_blank" rel="noopener noreferrer">Ellen MacArthur Foundation, A New Textiles Economy (2017)</a></li>
      <li><a href="https://doi.org/10.1007/s11747-019-00670-w" target="_blank" rel="noopener noreferrer">Impulse buying meta-analysis, J. Academy of Marketing Science (2019)</a></li>
      <li><a href="https://deepblue.lib.umich.edu/items/b4da4889-a5bd-4fd5-a8c6-5b940df3b972" target="_blank" rel="noopener noreferrer">Impulse Buying: Designing for Self-Control with E-commerce (University of Michigan dissertation)</a></li>
      <li><a href="https://github.com/Boavizta/environmental-footprint-data" target="_blank" rel="noopener noreferrer">Boavizta, environmental-footprint-data</a></li>
      <li><a href="https://www.fairphone.com/wp-content/uploads/2020/07/Fairphone_3_LCA.pdf" target="_blank" rel="noopener noreferrer">Fraunhofer IZM, Life Cycle Assessment of the Fairphone 3</a></li>
      <li><a href="https://www.ftc.gov/reports/nixing-fix-ftc-report-congress-repair-restrictions" target="_blank" rel="noopener noreferrer">US FTC, Nixing the Fix (2021)</a> (not loaded)</li>
      <li><a href="https://doi.org/10.1787/44f5e846-en" target="_blank" rel="noopener noreferrer">OECD, Dark commercial patterns (Digital Economy Papers No. 336, 2022)</a> (not loaded)</li>
      <li><a href="https://www.gao.gov/products/gao-25-107165" target="_blank" rel="noopener noreferrer">US GAO, Textile Waste (GAO-25-107165, 2024)</a> (not loaded)</li>
      <li><a href="https://www.epa.gov/electronics-batteries-management/electronics-basic-information-research-and-initiatives" target="_blank" rel="noopener noreferrer">US EPA, Sustainable electronics management</a></li>
    </ul></div>`;
  }

  render();
})();
