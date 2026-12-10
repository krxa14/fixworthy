/* Fixworthy — pure decision logic. No DOM, no storage. Tested in test/logic.test.js. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Logic = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const num = (v) => {
    if (v === '' || v == null) return NaN;
    const n = typeof v === 'number' ? v : parseFloat(v);
    return Number.isFinite(n) ? n : NaN;
  };

  /* ------------------------------------------------------------------ *
   * 01 — Fix or Replace
   * ------------------------------------------------------------------ */

  function assessRepair(input) {
    const repairCost = num(input.repairCost);
    const replaceCost = num(input.replaceCost);
    const extraYears = num(input.extraYears);
    const replaceYears = num(input.replaceYears);

    if (!(repairCost >= 0)) return { valid: false, error: 'Enter the repair quote (0 or more).' };
    if (!(replaceCost > 0)) return { valid: false, error: 'Enter the replacement price.' };
    if (!(extraYears > 0)) return { valid: false, error: 'Enter how many more years the repair should give you.' };
    if (!(replaceYears > 0)) return { valid: false, error: 'Enter how long a replacement should last.' };

    const options = [
      { id: 'repair', label: 'Repair', total: repairCost, years: extraYears, annual: repairCost / extraYears },
      { id: 'new', label: 'Buy new', total: replaceCost, years: replaceYears, annual: replaceCost / replaceYears },
    ];
    const refurbCost = num(input.refurbCost);
    const refurbYears = num(input.refurbYears);
    if (refurbCost > 0 && refurbYears > 0) {
      options.push({ id: 'refurb', label: 'Buy refurbished', total: refurbCost, years: refurbYears, annual: refurbCost / refurbYears });
    }

    const ranked = [...options].sort((a, b) => a.annual - b.annual);
    const best = ranked[0];
    const next = ranked[1];
    const margin = next.annual > 0 ? (next.annual - best.annual) / next.annual : 0;

    const repairAnnual = options[0].annual;
    const newAnnual = options[1].annual;
    const diffRepairVsNew = newAnnual - repairAnnual; // positive = repair cheaper per year
    const breakEvenYears = repairCost / newAnnual; // repair wins per year if it lasts at least this long

    const sensitivity = [0.25, 0.5, 1, 1.5].map((f) => {
      const years = extraYears * f;
      const annual = repairCost / years;
      return { factor: f, years, annual, diff: newAnnual - annual, favors: annual < newAnnual ? 'repair' : 'replace' };
    });

    const cautions = [];
    if (input.partsUncertain) cautions.push('Parts or the repair itself may not be available or reliable. If it fails, this comparison no longer holds.');
    if (input.softwareEnding) cautions.push('Software support is ending or has ended. Real useful life after repair may be shorter than you entered.');
    if (repairCost / replaceCost > 0.5) cautions.push('The repair quote is over half the replacement price. Get a second quote before committing.');
    if (extraYears > replaceYears) cautions.push('You expect the repaired device to outlast a new one. Check both lifespan inputs.');
    if (best.id === 'refurb') cautions.push('Refurbished warranty and battery condition vary by seller. Verify before buying.');

    let verdict = margin < 0.1 ? 'close' : best.id;
    if (input.unsafe) verdict = 'unsafe';

    const confidence = input.unsafe ? 'n/a' : cautions.length ? 'low' : 'moderate';

    return {
      valid: true,
      options,
      ranked,
      best,
      margin,
      verdict,
      confidence,
      cautions,
      repairAnnual,
      newAnnual,
      diffRepairVsNew,
      breakEvenYears,
      repairShareOfNew: repairCost / replaceCost,
      sensitivity,
      // Safety overrides everything: no environmental 'benefit of repair' is shown beside a safety stop.
      env: input.unsafe ? null : envCompare({ newKg: input.newKg, repairKg: input.repairKg, extraYears, replaceYears, operatingDeltaKgPerYear: input.operatingDeltaKgPerYear }),
    };
  }

  /**
   * Environmental comparison from manufacturer figures (dataset or user-entered). Never invents a value.
   *  - Equal service period: both paths are compared over the same extraYears of use. Repair costs the part;
   *    the new-device path uses the share of the new device's making footprint those years consume
   *    (newKg / replaceYears per year). The difference is DEFERRED manufacturing emissions, not permanently
   *    avoided ones: a replacement is still likely to be needed later.
   *  - Operating energy is excluded unless the user supplies operatingDeltaKgPerYear (kg CO2e per year the new
   *    device would save in use; positive favors replacing). It is never estimated here.
   */
  function envCompare({ newKg, repairKg, extraYears, replaceYears, operatingDeltaKgPerYear }) {
    const n = num(newKg);
    const E = num(extraYears);
    const L = num(replaceYears);
    if (!(n > 0) || !(E > 0) || !(L > 0)) return null;
    const r = num(repairKg);
    const repairIncluded = r >= 0;
    const rk = repairIncluded ? r : 0;
    const repairAnnualKg = rk / E;
    const newAnnualKg = n / L;
    const out = {
      repairAnnualKg,
      newAnnualKg,
      diffKg: newAnnualKg - repairAnnualKg,
      repairIncluded,
      periodYears: E,
      repairPeriodKg: rk,
      newSharePeriodKg: newAnnualKg * E,
      deferredKg: newAnnualKg * E - rk, // over the same E years
      operatingIncluded: false,
    };
    const od = num(operatingDeltaKgPerYear);
    if (Number.isFinite(od)) {
      out.operatingIncluded = true;
      out.operatingDeltaKgPerYear = od;
      out.adjustedDiffKg = out.diffKg - od;
      out.adjustedDeferredKg = out.deferredKg - od * E;
    }
    return out;
  }

  /* ------------------------------------------------------------------ *
   * 02 — BeforeYouBuy
   * ------------------------------------------------------------------ */

  const ELECTRONIC_CATEGORIES = ['phone', 'computer', 'audio', 'otherElectronic'];

  function suggestedWaitDays(price) {
    if (!(price > 0)) return 3;
    if (price < 25) return 1;
    if (price < 100) return 3;
    if (price < 300) return 7;
    return 14;
  }

  /**
   * Transparent rule-based assessment. Not a diagnosis. The user always keeps the final decision.
   * reason: need | replace | ad | trend | enjoy ; ownsAlt: yes | no | unsure
   */
  function assessPurchase(input) {
    const price = num(input.price);
    const uses = num(input.uses);
    if (!(price > 0)) return { valid: false, error: 'Enter the price.' };
    if (!(uses > 0)) return { valid: false, error: 'Enter how many times you expect to use it.' };

    const costPerUse = price / uses;
    const electronic = ELECTRONIC_CATEGORIES.includes(input.category);
    const triggerDriven = input.reason === 'ad' || input.reason === 'trend';
    const reasons = [];
    let level;

    if (input.reason === 'replace' && electronic) {
      level = 'repair-first';
      reasons.push('You are replacing something that stopped working. Check whether repairing it is cheaper per year first.');
    } else if (input.ownsAlt === 'yes') {
      level = 'pause';
      reasons.push('You already own something that meets this need.');
    } else if (triggerDriven) {
      level = 'pause';
      reasons.push(
        input.reason === 'ad'
          ? 'The main trigger is an advertisement or discount, not a need you had beforehand.'
          : 'The main trigger is a trend or upgrade cycle, not a need you had beforehand.'
      );
    } else if (input.ownsAlt === 'unsure') {
      level = 'check';
      reasons.push('You are not sure whether you already own something that works. Check before buying.');
    } else if (input.reason === 'enjoy') {
      level = 'proceed';
      reasons.push('Personal enjoyment is a legitimate reason. Make sure the price still feels right per use.');
    } else {
      level = 'proceed';
      reasons.push('You named a specific need and nothing you own covers it.');
    }

    if (triggerDriven && input.ownsAlt === 'yes') reasons.push('It was also prompted by marketing rather than need.');
    if (uses <= 5) reasons.push(`Expected uses are low (${uses}). Cost per use is $${costPerUse.toFixed(2)}.`);

    return {
      valid: true,
      costPerUse,
      level,
      reasons,
      electronic,
      expenditureAvoided: price,
      suggestedWaitDays: suggestedWaitDays(price),
    };
  }

  const LEVEL_COPY = {
    proceed: { title: 'Looks justified', text: 'The stated need is specific and unmet. Buying is reasonable.' },
    check: { title: 'Check first', text: 'Confirm you do not already own something suitable before buying.' },
    pause: { title: 'Consider postponing or an alternative', text: 'Reassess after the urgency has passed, or use what you own.' },
    'repair-first': { title: 'Check repair first', text: 'A fix may meet the same need for less.' },
  };

  /* ------------------------------------------------------------------ *
   * Consumption insights
   * ------------------------------------------------------------------ */

  function deriveConsumption(e) {
    const total = num(e.totalSpend);
    const clothing = num(e.clothingSpend);
    const n = num(e.purchases);
    const rarely = num(e.rarelyUsed);
    const regret = num(e.regretted);
    const ads = num(e.adDriven);

    if (!(clothing >= 0) || !(n >= 0)) return { valid: false, error: 'Enter clothing spend and number of purchases.' };
    for (const [v, name] of [[rarely, 'rarely used'], [regret, 'regretted'], [ads, 'advertisement-driven']]) {
      if (v > n) return { valid: false, error: `Purchases ${name} cannot exceed total purchases.` };
    }
    const avgPrice = n > 0 ? clothing / n : null;
    return {
      valid: true,
      annualProjection: clothing * 12,
      concentration: total > 0 ? clothing / total : null,
      avgPrice,
      underutilization: n > 0 && rarely >= 0 ? rarely / n : null,
      regretShare: n > 0 && regret >= 0 ? regret / n : null,
      regretSpendEstimate: avgPrice != null && regret >= 0 ? regret * avgPrice : null, // estimate: average price x count
      adShare: n > 0 && ads >= 0 ? ads / n : null,
    };
  }

  /** Goal set by the user: { metric: 'purchases' | 'spend', target }. Entries sorted oldest → newest. */
  function goalProgress(entries, goal) {
    if (!goal || !(num(goal.target) >= 0) || !entries.length) return null;
    const val = (e) => (goal.metric === 'spend' ? num(e.clothingSpend) : num(e.purchases));
    const sorted = [...entries].sort((a, b) => a.month.localeCompare(b.month));
    const latest = val(sorted[sorted.length - 1]);
    const first = val(sorted[0]);
    const target = num(goal.target);
    return {
      metric: goal.metric,
      target,
      latest,
      first,
      atOrUnderGoal: latest <= target,
      changeSinceFirst: sorted.length > 1 ? latest - first : null,
      gap: latest - target,
    };
  }

  /**
   * Behaviour analysis from the user's own logged data. Counts and shares only, with the sample size shown.
   * No benchmarks and no claims about what is typical. Events come from BeforeYouBuy (types purchase_avoided,
   * purchase_deferred, secondhand, purchase_made); entries are the optional monthly clothing check-ins.
   */
  function analyzeBehavior({ events = [], entries = [], goal = null, today = '' } = {}) {
    const BUY = ['purchase_avoided', 'purchase_deferred', 'secondhand', 'purchase_made'];
    const live = events.filter((e) => BUY.includes(e.type) && e.status !== 'declined');
    const open = live.filter((e) => e.status === 'initiated');
    const done = live.filter((e) => e.status === 'confirmed');
    const cnt = (t) => done.filter((e) => e.type === t).length;
    const decisions = { total: live.length, avoided: cnt('purchase_avoided'), secondhand: cnt('secondhand'), bought: cnt('purchase_made'), open: open.length };

    const withReason = live.filter((e) => e.reason);
    const trig = withReason.filter((e) => e.reason === 'ad' || e.reason === 'trend');
    const triggers = {
      withReason: withReason.length,
      triggerDriven: trig.length,
      triggerBought: trig.filter((e) => e.type === 'purchase_made' && e.status === 'confirmed').length,
      triggerNotBought: trig.filter((e) => e.type === 'purchase_avoided' && e.status === 'confirmed').length,
    };

    const viaWait = done.filter((e) => e.viaDeferral);
    const postponement = {
      resolved: viaWait.length,
      skipped: viaWait.filter((e) => e.type === 'purchase_avoided').length,
      bought: viaWait.filter((e) => e.type === 'purchase_made').length,
      dueNow: open.filter((e) => e.type === 'purchase_deferred' && e.due && today && e.due <= today).length,
    };

    const cpu = done.filter((e) => e.type === 'purchase_made' && num(e.costPerUse) > 0).map((e) => num(e.costPerUse));
    const costPerUse = { n: cpu.length, avg: cpu.length ? cpu.reduce((a, b) => a + b, 0) / cpu.length : null };

    const sorted = [...entries].sort((a, b) => a.month.localeCompare(b.month));
    const latest = sorted[sorted.length - 1] || null;
    const prev = sorted.length > 1 ? sorted[sorted.length - 2] : null;
    const dl = latest ? deriveConsumption(latest) : null;
    const trend = latest && prev
      ? { from: prev.month, to: latest.month, purchases: num(latest.purchases) - num(prev.purchases), spend: num(latest.clothingSpend) - num(prev.clothingSpend) }
      : null;
    let driver = null;
    if (dl && dl.valid) {
      const cands = [['prompted by an ad or sale', dl.adShare], ['rarely or never used', dl.underutilization], ['regretted', dl.regretShare]].filter(([, v]) => v != null && v > 0);
      cands.sort((a, b) => b[1] - a[1]);
      if (cands.length && (cands.length === 1 || cands[0][1] > cands[1][1])) driver = { month: latest.month, label: cands[0][0], share: cands[0][1] };
    }
    let goalMonths = null;
    if (goal && num(goal.target) >= 0 && sorted.length) {
      const recent = sorted.slice(-6);
      const val = (e) => (goal.metric === 'spend' ? num(e.clothingSpend) : num(e.purchases));
      goalMonths = { over: recent.filter((e) => val(e) > num(goal.target)).length, of: recent.length };
    }

    const notes = [];
    if (decisions.total > 0) {
      notes.push(`Of ${decisions.total} BeforeYouBuy decision${decisions.total === 1 ? '' : 's'} you logged, ${decisions.avoided} ended without a purchase, ${decisions.secondhand} went secondhand, ${decisions.bought} went ahead and ${decisions.open} ${decisions.open === 1 ? 'is' : 'are'} still open.`);
    }
    if (triggers.triggerDriven > 0) {
      notes.push(`${triggers.triggerDriven} of ${triggers.withReason} logged decisions were prompted by an ad, sale or trend. ${triggers.triggerBought} of those went ahead and ${triggers.triggerNotBought} were dropped.`);
    }
    if (postponement.resolved > 0) {
      notes.push(`After waiting, you skipped ${postponement.skipped} of ${postponement.resolved} postponed purchase${postponement.resolved === 1 ? '' : 's'}.`);
    }
    if (postponement.dueNow > 0) {
      notes.push(`${postponement.dueNow} postponed purchase${postponement.dueNow === 1 ? ' is' : 's are'} due for a decision now.`);
    }
    if (costPerUse.n > 0) {
      notes.push(`Purchases you went ahead with average $${costPerUse.avg.toFixed(2)} per expected use. The number of uses is your own estimate.`);
    }
    if (trend) {
      const dir = (d) => (d > 0 ? 'up' : d < 0 ? 'down' : 'unchanged');
      notes.push(`Clothing purchases ${dir(trend.purchases)}${trend.purchases ? ' by ' + Math.abs(trend.purchases) : ''} and clothing spend ${dir(trend.spend)}${trend.spend ? ' by $' + Math.abs(trend.spend).toFixed(0) : ''} from ${trend.from} to ${trend.to}.`);
    }
    if (driver) {
      notes.push(`In ${driver.month}, the largest self-reported pattern is purchases ${driver.label} (${Math.round(driver.share * 100)}%). A place to look, not a verdict.`);
    }
    if (goalMonths) {
      notes.push(`You were over your goal in ${goalMonths.over} of the last ${goalMonths.of} check-in month${goalMonths.of === 1 ? '' : 's'}.`);
    }
    return { decisions, triggers, postponement, costPerUse, trend, driver, goalMonths, notes };
  }

  /* ------------------------------------------------------------------ *
   * 03 — WasteRoute
   * ------------------------------------------------------------------ */

  const LINKS = {
    ebay: { label: 'eBay', url: 'https://www.ebay.com/' },
    swappa: { label: 'Swappa', url: 'https://swappa.com/' },
    backmarket: { label: 'Back Market (refurbished marketplace, trade-in)', url: 'https://www.backmarket.com/' },
    poshmark: { label: 'Poshmark', url: 'https://poshmark.com/' },
    thredup: { label: 'ThredUp', url: 'https://www.thredup.com/' },
    buynothing: { label: 'Buy Nothing', url: 'https://buynothingproject.org/' },
    earth911: { label: 'Earth911 search', url: 'https://search.earth911.com/' },
    epaRecyclers: { label: 'EPA: certified recyclers (R2, e-Stewards)', url: 'https://www.epa.gov/electronics-batteries-management/certified-electronics-recyclers' },
    call2recycle: { label: 'Call2Recycle (battery drop-off locator)', url: 'https://www.call2recycle.org/' },
  };

  const ROUTE_DEFS = {
    keep: { id: 'keep', tier: 'Keep', title: 'Keep and use it', why: 'You have a real use for it. Set a review date so it does not turn into storage.', links: [] },
    repair: { id: 'repair', tier: 'Repair', title: 'Check repair first', why: 'Compare repair against replacement before deciding it is waste.', links: [], internal: '#/fix' },
    gift: { id: 'gift', tier: 'Reuse', title: 'Give it away locally', why: 'Fastest route to a new owner. No listing, shipping or payment.', links: [LINKS.buynothing] },
    donate: { id: 'donate', tier: 'Reuse', title: 'Donate it', why: 'Check the organization accepts this item and its condition before dropping off. Unsuitable donations become their waste.', links: [LINKS.earth911] },
    tradein: { id: 'tradein', tier: 'Reuse', title: 'Trade it in', why: 'Check the manufacturer or carrier program for eligibility and payout. Eligibility depends on model and condition.', links: [LINKS.backmarket] },
    repurpose: { id: 'repurpose', tier: 'Reuse', title: 'Repurpose it', why: 'A different job can keep it in use: an old phone as an alarm clock, music player or camera; an old garment as cleaning cloths. Wipe or sign out of accounts first.', links: [] },
    recycleElectronics: { id: 'recycle', tier: 'Recycle', title: 'Recycle with a certified recycler', why: 'Use only if nobody can reuse it. Certified recyclers handle data and hazardous parts properly.', links: [LINKS.epaRecyclers, LINKS.earth911] },
    recycleTextile: { id: 'recycle', tier: 'Recycle', title: 'Textile recycling drop-off', why: 'Collection capacity is limited in many areas. Look up what is accepted near you.', links: [LINKS.earth911] },
    recycleGeneral: { id: 'recycle', tier: 'Recycle', title: 'Find the right disposal channel', why: 'Material-specific rules vary by location.', links: [LINKS.earth911] },
    hazard: { id: 'hazard', tier: 'Hazardous', title: 'Use specialized battery / hazardous handling', why: 'Damaged or swollen batteries can ignite. Do not bin, curbside recycle or mail them.', links: [LINKS.call2recycle, LINKS.earth911] },
  };

  function resaleRoute(category) {
    if (category === 'clothing') {
      return { id: 'resale', tier: 'Reuse', title: 'Resell it', why: 'Fashion resale platforms handle photos, payment and shipping. Disclose wear honestly.', links: [LINKS.poshmark, LINKS.thredup, LINKS.ebay] };
    }
    if (category === 'phone') {
      return { id: 'resale', tier: 'Reuse', title: 'Resell it', why: 'Compare sold prices first, then list with the battery condition disclosed.', links: [LINKS.swappa, LINKS.backmarket, LINKS.ebay] };
    }
    return { id: 'resale', tier: 'Reuse', title: 'Resell it', why: 'Compare sold prices first, then list with known issues disclosed.', links: [LINKS.ebay] };
  }

  /**
   * condition: working | minor | broken | unsafe ; hasUse: yes | no
   * category: phone | computer | audio | otherElectronic | clothing | household
   */
  function routeProduct(input) {
    const el = ELECTRONIC_CATEGORIES.includes(input.category);
    const cloth = input.category === 'clothing';
    const out = { headline: '', routes: [], warnings: [], dataWipe: false, listingEligible: false, electronic: el };

    if (input.condition === 'unsafe') {
      out.headline = 'Treat as hazardous. Do not resell, mail or bin it.';
      out.routes = [ROUTE_DEFS.hazard];
      out.warnings.push('Stop charging or using it. Store it away from flammable material until drop-off.');
      if (el) out.warnings.push('Ask the recycler how they handle stored data. Do not power on a swollen battery to wipe it.');
      return out;
    }

    const broken = input.condition === 'broken';
    if (input.hasUse === 'yes') {
      if (broken && el) {
        out.headline = 'You still need it, so fix it rather than dispose of it.';
        out.routes = [ROUTE_DEFS.repair];
      } else if (broken) {
        out.headline = 'You still need it. Consider mending or repairing it.';
        out.routes = [ROUTE_DEFS.keep];
      } else {
        out.headline = 'Keep it. A real use means it is not waste yet.';
        out.routes = [ROUTE_DEFS.keep];
      }
      return out;
    }

    out.dataWipe = el;
    if (broken && el) out.listingEligible = true; // "sell for parts" listing, condition stated as not working
    if (!broken) {
      out.listingEligible = true;
      out.headline = 'Still useful to someone else. Reuse beats recycling.';
      out.routes.push(resaleRoute(input.category), ROUTE_DEFS.gift);
      if (!el) out.routes.push(ROUTE_DEFS.donate);
      if (el) out.routes.push(ROUTE_DEFS.tradein);
      out.routes.push(ROUTE_DEFS.repurpose);
      out.routes.push(cloth ? ROUTE_DEFS.recycleTextile : el ? ROUTE_DEFS.recycleElectronics : ROUTE_DEFS.recycleGeneral);
      if (input.condition === 'minor') out.warnings.push('Disclose the defects in the listing. Buyers who know are less likely to return it.');
    } else {
      out.headline = 'Not working. Check repair, then parts resale, then recycling.';
      if (el) {
        out.routes.push(
          ROUTE_DEFS.repair,
          { id: 'resale', tier: 'Reuse', title: 'Sell for parts', why: 'List it as not working or for parts. Say exactly what fails.', links: [LINKS.ebay] },
          ROUTE_DEFS.recycleElectronics
        );
      } else if (cloth) {
        out.routes.push(
          { id: 'mend', tier: 'Repair', title: 'Mend or repurpose', why: 'Simple repairs or cutting into rags keep the material in use.', links: [] },
          ROUTE_DEFS.recycleTextile
        );
      } else {
        out.routes.push(ROUTE_DEFS.repair, ROUTE_DEFS.recycleGeneral);
      }
    }
    return out;
  }

  function dataWipeChecklist(category) {
    const common = [
      'Back up anything you want to keep.',
      'Sign out of all accounts (cloud, app stores, streaming, messaging).',
      'Remove SIM cards and memory cards.',
    ];
    const byCat = {
      phone: [
        'Turn off device-locator / activation lock (Find My, Find My Device) before resetting.',
        'Unpair watches, earbuds and other accessories.',
        'Factory reset from settings and confirm it restarts at the setup screen.',
      ],
      computer: [
        'Deauthorize licensed software and turn off device-locator features.',
        'Use the built-in secure erase / reset-and-erase option. If unsure, use a certified recycler that wipes drives.',
        'Confirm it boots to a fresh setup screen.',
      ],
      audio: ['Unpair from all phones and computers.', 'Reset the device to factory settings using its manual.'],
      otherElectronic: ['Check the manual for a factory reset and run it.', 'Remove saved Wi-Fi networks and linked accounts.'],
    };
    return [...common, ...(byCat[category] || [])];
  }

  /** Builds a plain-text listing from user-provided facts only. Never invents price, condition or repairs. */
  function buildListing(i) {
    const condLabel = { working: 'Used, fully functional', minor: 'Used, works with minor defects', broken: 'Not working / for parts' }[i.condition] || 'Used';
    const name = (i.name || '').trim() || 'Item';
    const issue = (i.issue || '').trim();
    const shortIssue = issue ? issue.split(/[.\n]/)[0].slice(0, 60) : '';
    const title = `${name}${shortIssue ? ' — ' + shortIssue : ''}`;
    const lines = [`Condition: ${condLabel}.`];
    if (issue) lines.push(`Known issue: ${issue.replace(/\.$/, '')}. Not professionally tested.`);
    if ((i.includes || '').trim()) lines.push(`Includes: ${i.includes.trim().replace(/\.$/, '')}.`);
    if ((i.repairs || '').trim()) lines.push(`Repair history: ${i.repairs.trim().replace(/\.$/, '')}.`);
    if (i.wiped) lines.push('Personal data removed and device reset to factory settings.');
    const price = num(i.price);
    lines.push(price > 0 ? `Asking price: $${price.toFixed(2)}.` : 'Asking price: to be determined using comparable listings.');
    lines.push('Buyer should review the condition before purchase.');
    const comparablesUrl = `https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(name)}&LH_Sold=1&LH_Complete=1`;
    return { title, body: lines.join('\n'), comparablesUrl };
  }

  /** Smartphone-market-specific displacement scenario. Factor must not be applied to other categories. */
  function smartphoneScenario({ transactions, grams, displacement }) {
    const t = num(transactions);
    const g = num(grams);
    const d = Number.isFinite(num(displacement)) ? num(displacement) : 0.4;
    if (!(t >= 0) || !(g >= 0)) return null;
    return { displaced: t * d, massKg: (t * g) / 1000, displacement: d };
  }

  function pilotScenario({ assessments, cancelRate, avgValue }) {
    const a = num(assessments);
    const r = num(cancelRate);
    const v = num(avgValue);
    if (!(a >= 0) || !(r >= 0) || !(v >= 0)) return null;
    const avoided = a * (r / 100);
    return { avoided, spendAvoided: avoided * v };
  }

  /* ------------------------------------------------------------------ *
   * Impact ledger — confirmed outcomes only, deduplicated per product.
   * ------------------------------------------------------------------ */

  const IMPACT_TYPES = ['repair', 'purchase_avoided', 'recovery', 'recycle'];

  /**
   * Ledger extras. Three separate groups, never mixed:
   *  - self-reported completed (status confirmed), - intended or pending (status initiated),
   *  - modeled potential (kg CO2e deferred, from the figures stored when a repair was chosen).
   * Modeled kg is counted once per product: a repair and a cancelled replacement of the same product are one
   * manufacturing-displacement event. No carbon is ever derived from money.
   */
  function ledgerExtras(events) {
    const confirmed = events.filter((e) => e.status === 'confirmed');
    const open = events.filter((e) => e.status === 'initiated');
    const key = (e) => e.productId || e.id;
    const perProduct = (list, f) => {
      const m = new Map();
      list.forEach((e) => { const v = f(e); if (Number.isFinite(v)) m.set(key(e), Math.max(m.has(key(e)) ? m.get(key(e)) : -Infinity, v)); });
      return m;
    };
    const retainedSet = new Set(confirmed.filter((e) => e.type === 'repair' || e.type === 'purchase_avoided').map(key));
    const yearsMap = perProduct(confirmed.filter((e) => e.type === 'repair'), (e) => num(e.extraYears));
    const doneModel = perProduct(confirmed.filter((e) => e.type === 'repair' && e.model), (e) => num(e.model.deferredKg));
    const pendModel = perProduct(open.filter((e) => e.type === 'repair' && e.model), (e) => num(e.model.deferredKg));
    for (const k of doneModel.keys()) pendModel.delete(k);
    const total = (m) => [...m.values()].reduce((a, b) => a + b, 0);
    return {
      retained: retainedSet.size,
      extraYearsReported: total(yearsMap),
      postponed: open.filter((e) => e.type === 'purchase_deferred').length,
      cancelled: confirmed.filter((e) => e.type === 'purchase_avoided').length,
      listedOrScheduled: open.filter((e) => e.type === 'recovery' || e.type === 'recycle').length,
      modeledDeferredKgConfirmed: total(doneModel),
      modeledDeferredKgPending: total(pendModel),
      modeledProducts: doneModel.size,
      modeledProductsPending: pendModel.size,
    };
  }

  function summarizeEvents(events) {
    const confirmed = events.filter((e) => e.status === 'confirmed');
    const count = (t) => confirmed.filter((e) => e.type === t).length;
    const impact = confirmed.filter((e) => IMPACT_TYPES.includes(e.type));
    const distinct = new Set(impact.map((e) => e.productId || e.id));
    const sum = (arr, f) => arr.reduce((s, e) => s + (num(f(e)) || 0), 0);
    return {
      repairs: count('repair'),
      avoided: count('purchase_avoided'),
      transferred: count('recovery'),
      recycled: count('recycle'),
      confirmedOutcomes: impact.length,
      distinctProducts: distinct.size,
      overlap: impact.length - distinct.size, // outcomes on a product already counted — one underlying manufacturing event
      pending: events.filter((e) => e.status === 'initiated').length,
      ...ledgerExtras(events),
      expenditureAvoided: sum(confirmed.filter((e) => e.type === 'purchase_avoided'), (e) => e.valueUsd),
      resaleProceeds: sum(confirmed.filter((e) => e.type === 'recovery'), (e) => e.proceedsUsd),
    };
  }

  return {
    num,
    assessRepair,
    envCompare,
    assessPurchase,
    suggestedWaitDays,
    LEVEL_COPY,
    ELECTRONIC_CATEGORIES,
    deriveConsumption,
    goalProgress,
    analyzeBehavior,
    routeProduct,
    dataWipeChecklist,
    buildListing,
    smartphoneScenario,
    pilotScenario,
    summarizeEvents,
    LINKS,
  };
});
