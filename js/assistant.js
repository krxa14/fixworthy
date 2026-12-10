/* Fixworthy — rule-based assistant. No network, no model, no key. Pure functions; browser: window.Assistant, Node: require().
 *
 * What this is: transparent keyword and pattern rules that (1) read a plain-language description of a product
 * problem and pre-fill the right module, and (2) flag persuasive techniques in pasted advertising text.
 * What it is not: an AI model. It can miss things and can flag harmless text. It never invents a product
 * specification, a price, a repair quote or an environmental figure: it only copies what the user wrote, or
 * lists dataset models the user must pick from.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Assistant = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MAX = 4000;
  const clean = (t) => String(t == null ? '' : t).slice(0, MAX);
  const norm = (s) => clean(s).normalize('NFKC').toLowerCase().replace(/[^a-z0-9$%.\s]/g, ' ').replace(/\s+/g, ' ').trim();
  const money = (s) => parseFloat(String(s).replace(/,/g, ''));
  const uniq = (a) => [...new Set(a)];

  /* ---------------------------------------------------------------- problem intake */

  const CATEGORY_RULES = [
    ['tablet', /\b(ipad|tablet|galaxy tab|kindle|surface go)\b/],
    ['laptop', /\b(laptop|macbook|notebook|thinkpad|chromebook|latitude|inspiron|xps|ideapad|pavilion|elitebook|spectre)\b/],
    ['phone', /\b(phone|iphone|pixel|galaxy s\d*|galaxy a\d*|smartphone|android|fairphone|handset)\b/],
    ['desktop', /\b(desktop|imac|mac mini|mac studio|tower pc|gaming pc|optiplex|thinkcentre)\b/],
    ['monitor', /\b(monitor|ultrawide|ultrasharp)\b/],
    ['audio', /\b(headphones?|earbuds?|airpods|speaker|soundbar|earphones?)\b/],
    ['clothing', /\b(jacket|coat|shirt|t-?shirt|jeans|dress|shoes|sneakers|sweater|boots|clothes|clothing|pants|hoodie|skirt|parka)\b/],
    ['otherElectronic', /\b(tv|television|camera|console|playstation|xbox|printer|router|drone|smartwatch|watch|e-?reader)\b/],
    ['household', /\b(couch|sofa|chair|table|desk|mattress|vacuum|fridge|washer|dryer|blender|toaster)\b/],
  ];

  const FAULT_RULES = [
    ['battery', /\b(battery|batteries|drain\w*|won'?t (?:hold|keep) (?:a )?charge|dies? (?:fast|quickly|within)|charging)\b/],
    ['screen', /\b(cracked|shattered|screen|display|touch ?screen|flicker\w*)\b/],
    ['part', /\b(keyboard|port|camera|fan|hinge|speaker|button|trackpad|microphone|charging port|connector)\b/],
    ['noparts', /\b(slow|software|virus|update|storage full|freez\w*|lag\w*|clean\w*)\b/],
  ];

  const UNSAFE = /\b(swollen|swelling|bulging|puffed|puffy|smok(?:e|ing)|burning smell|burnt smell|overheat\w*|(?:very )?hot to the touch|caught fire|on fire|leaking|leaks)\b/;

  const INTENT_WORDS = {
    fix: /\b(repair|fix|broken|cracked|dying|dies|dead|battery|slow|not working|stopped working|won'?t|drain\w*|quote|technician|service)\b/g,
    buy: /\b(thinking (?:of|about) buying|want to buy|should i buy|about to buy|going to buy|upgrade|on sale|discount|deal|advert\w*|checkout|cart|pre-?order|new release|tempted|ad for)\b/g,
    route: /\b(sell|resell|donate|give away|get rid|recycle|trade[- ]?in|in a drawer|unused|don'?t use|no longer use|declutter|throw (?:it )?away|old (?:phone|laptop|tablet))\b/g,
  };

  function amounts(text) {
    const out = [];
    const re = /(?:\$\s?(\d[\d,]*(?:\.\d+)?)|(\d[\d,]*(?:\.\d+)?)\s?(?:dollars|usd|bucks))/gi;
    let m;
    while ((m = re.exec(text))) {
      const v = money(m[1] || m[2]);
      if (!Number.isFinite(v)) continue;
      const before = text.slice(Math.max(0, m.index - 45), m.index).toLowerCase();
      const after = text.slice(m.index + m[0].length, m.index + m[0].length + 25).toLowerCase();
      const repairy = /(repair|fix|quote|quoted|service|technician|shop|battery replacement|screen replacement|replace the (?:battery|screen))[^$]*$/.test(before) || /^\s*(?:to|for) (?:repair|fix)/.test(after);
      const newy = /(new (?:one|phone|laptop|tablet|device|model)|brand new|buy(?:ing)? (?:a )?new|replacement (?:phone|laptop|device|price|cost)|a new)[^$]*$/.test(before) || /^\s*(?:for|to get) a new/.test(after);
      let kind = 'unlabelled';
      if (repairy && !newy) kind = 'repair';
      else if (newy && !repairy) kind = 'replace';
      out.push({ value: v, kind });
    }
    return out;
  }

  /** Finds a model of the given category in the text. Exact only; otherwise lists candidates for the user to pick. */
  function detectModel(data, cat, text) {
    if (!data || !data.models || !['phone', 'tablet', 'laptop', 'desktop', 'monitor'].includes(cat)) return { status: 'n/a', suggestions: [] };
    const q = norm(text);
    const models = data.models.filter((m) => m.cat === cat);
    let best = null;
    for (const m of models) {
      const full = norm(m.maker + ' ' + m.name);
      const short = norm(m.name);
      const hit = q.includes(full) ? full : q.includes(short) ? short : null;
      if (hit && (!best || hit.length > best.len)) best = { m, len: hit.length };
    }
    if (best) return { status: 'match', label: best.m.maker + ' ' + best.m.name, suggestions: [] };

    const stop = new Set(['my', 'the', 'a', 'an', 'is', 'it', 'and', 'with', 'for', 'to', 'of', 'new', 'old', 'phone', 'laptop', 'tablet', 'desktop', 'monitor', 'battery', 'screen', 'has', 'have', 'its', 'in', 'on', 'i', 'me']);
    const qt = uniq(q.split(' ').filter((t) => t.length >= 2 && !stop.has(t)));
    const scored = models
      .map((m) => {
        const mt = new Set(norm(m.maker + ' ' + m.name).split(' '));
        const hits = qt.filter((t) => mt.has(t));
        return { label: m.maker + ' ' + m.name, score: hits.length, len: mt.size };
      })
      .filter((x) => x.score >= 2)
      .sort((a, b) => b.score - a.score || a.len - b.len || a.label.localeCompare(b.label))
      .slice(0, 5);
    return scored.length ? { status: 'suggest', suggestions: scored.map((x) => x.label) } : { status: 'none', suggestions: [] };
  }

  /**
   * Reads a plain-language problem description. Returns what was understood, what is missing and where to go.
   * data (optional): the bundled footprint dataset, used only to look up model names.
   */
  function interpretProblem(text, data) {
    const raw = clean(text);
    const q = raw.toLowerCase();
    const result = { mode: 'rule-based', input: raw, intent: 'unknown', route: '#/fix', category: null, faultType: null, unsafe: false, amounts: { repairCost: null, replaceCost: null, unlabelled: [] }, model: { status: 'n/a', suggestions: [] }, understood: [], missing: [], draft: {} };
    if (!q.trim()) { result.missing.push('a description of the problem'); return result; }

    for (const [cat, re] of CATEGORY_RULES) if (re.test(q)) { result.category = cat; break; }
    result.unsafe = UNSAFE.test(q);
    for (const [f, re] of FAULT_RULES) if (re.test(q)) { result.faultType = f; break; }
    if (result.unsafe && !result.faultType) result.faultType = 'battery';

    const found = amounts(raw);
    const rep = found.find((a) => a.kind === 'repair');
    const rpl = found.find((a) => a.kind === 'replace');
    if (rep) result.amounts.repairCost = rep.value;
    if (rpl) result.amounts.replaceCost = rpl.value;
    result.amounts.unlabelled = found.filter((a) => a.kind === 'unlabelled').map((a) => a.value);

    const score = (re) => (q.match(re) || []).length;
    const s = { fix: score(INTENT_WORDS.fix), buy: score(INTENT_WORDS.buy), route: score(INTENT_WORDS.route) };
    if (result.unsafe) s.fix += 2;
    const top = Math.max(s.fix, s.buy, s.route);
    if (top === 0) result.intent = result.category ? 'fix' : 'unknown';
    else if (s.fix === top) result.intent = 'fix'; // Fix or Replace is the primary entry point and wins ties
    else if (s.route === top) result.intent = 'route';
    else result.intent = 'buy';
    result.route = { fix: '#/fix', buy: '#/buy', route: '#/route', unknown: '#/fix' }[result.intent];

    result.model = detectModel(data, result.category, raw);

    const catWord = { phone: 'phone', tablet: 'tablet', laptop: 'laptop', desktop: 'desktop', monitor: 'monitor', audio: 'audio device', clothing: 'clothing item', otherElectronic: 'device', household: 'household item' }[result.category] || 'product';
    if (result.category) result.understood.push('Product type: ' + catWord);
    if (result.model.status === 'match') result.understood.push('Model found in the dataset: ' + result.model.label);
    if (result.model.status === 'suggest') result.understood.push('Possible models (pick one): ' + result.model.suggestions.join('; '));
    if (result.faultType) result.understood.push('Problem area: ' + ({ battery: 'battery', screen: 'screen or display', part: 'another part', noparts: 'software or no part needed' }[result.faultType]));
    if (result.unsafe) result.understood.push('Safety words detected: a safety stop will apply');
    if (result.amounts.repairCost != null) result.understood.push('Repair quote: $' + result.amounts.repairCost);
    if (result.amounts.replaceCost != null) result.understood.push('Replacement price: $' + result.amounts.replaceCost);
    if (result.amounts.unlabelled.length) result.understood.push('Amounts I could not label (not used): ' + result.amounts.unlabelled.map((v) => '$' + v).join(', '));

    if (result.intent === 'fix' || result.intent === 'unknown') {
      if (!result.category) result.missing.push('what kind of product it is');
      if (result.amounts.repairCost == null) result.missing.push('the repair quote');
      if (result.amounts.replaceCost == null) result.missing.push('the price of a replacement');
      result.missing.push('how many extra years the repair should give (your estimate)');
      result.missing.push('how long a replacement should last (your estimate)');
      if (['phone', 'tablet', 'laptop', 'desktop', 'monitor'].includes(result.category) && result.model.status !== 'match') result.missing.push('the exact model (optional; improves the footprint figure)');
    } else if (result.intent === 'buy') {
      result.missing.push('the price', 'how many times you expect to use it', 'why you want it');
    } else {
      result.missing.push('its condition', 'whether you still use it');
    }

    // Draft values for the target form: only things the user wrote. Nothing is estimated.
    const d = result.draft;
    if (result.category) d.category = result.category;
    if (result.model.status === 'match') d.model = result.model.label;
    if (result.faultType) d.faultType = result.faultType;
    if (result.unsafe) d.unsafe = true;
    if (result.amounts.repairCost != null) d.repairCost = result.amounts.repairCost;
    if (result.amounts.replaceCost != null) d.replaceCost = result.amounts.replaceCost;
    d.name = result.model.status === 'match' ? result.model.label : 'My ' + catWord;
    if (result.intent === 'route') {
      d.condition = result.unsafe ? 'unsafe' : undefined;
      if (!result.unsafe) delete d.condition;
    }
    return result;
  }

  /* ---------------------------------------------------------------- advertisement analysis */

  const TECHNIQUES = [
    {
      id: 'urgency', label: 'Urgency',
      re: /(limited[- ]time|ends? (?:tonight|today|soon|at midnight|in \d+)|today only|hurry|last chance|act (?:now|fast)|don'?t (?:wait|miss)|flash sale|while it lasts|expires?|countdown|\d+\s*(?:hours?|hrs?|minutes?|mins?)\s*(?:left|remaining)|offer ends)/gi,
      says: 'The time limit pushes a decision before you can think it through.',
      ask: 'Would I still want this next week at the same price? Sales usually return.',
    },
    {
      id: 'scarcity', label: 'Scarcity',
      re: /(only \d+ (?:left|remaining|in stock)|(?:almost|nearly) (?:gone|sold out)|selling (?:out )?fast|low stock|limited (?:stock|edition|supply|quantity|run)|while supplies last|\d+ (?:people|others) (?:are )?(?:viewing|looking|watching)|in \d+ (?:carts?|baskets?)|last (?:one|few|\d+))/gi,
      says: 'Scarce items feel more valuable. A stock count on a web page is not something you can check.',
      ask: 'Does this item actually do anything for me that what I own does not?',
    },
    {
      id: 'anchoring', label: 'Discount anchoring',
      re: /(\d{1,3}\s?% off|save \$?\d+|up to \d{1,3}\s?%|\bwas \$?\d[\d,.]*|reg(?:ular|\.)? price|compare at|\bmsrp\b|list price|original price|clearance|mega sale|doorbuster|extra \d+% off|buy \d+ get \d+)/gi,
      says: 'A high "before" price makes the current price look like a gain. The reference price is the seller\'s claim.',
      ask: 'What is the price I would pay without the discount, and would I buy it at that price?',
    },
    {
      id: 'social', label: 'Social proof',
      re: /(best[- ]?sell(?:er|ing)|#\s?1\b|number one|most popular|everyone(?:'s| is)|(?:thousands|millions|\d[\d,]*\+?) (?:of )?(?:people|customers|buyers|users|sold|reviews)|trending|customer favou?rite|loved by|top[- ]rated|\d(?:\.\d)?\s?(?:\/5|stars?)|as seen on|\bviral\b)/gi,
      says: 'Popularity tells you what others bought, not whether it fits your needs.',
      ask: 'Would I want this if nobody else had it?',
    },
    {
      id: 'upgrade', label: 'Upgrade pressure',
      re: /(upgrade|latest (?:model|generation)|new(?:est)? (?:model|generation|release)|next[- ]gen(?:eration)?|trade[- ]in (?:your|and)|don'?t (?:fall behind|get left)|outdated|obsolete|time for (?:a|an) (?:new|upgrade)|the all[- ]new|why wait|you deserve)/gi,
      says: 'Suggests your current product is inadequate without saying what it fails to do.',
      ask: 'What can I not do today that the new one lets me do? Would a repair fix the real problem?',
    },
    {
      id: 'nudge', label: 'Spend-more nudge',
      re: /(spend \$?\d+ (?:more )?(?:for|to get|to unlock) (?:free shipping|a free|a gift)|free shipping (?:over|on orders)|members? only|exclusive (?:offer|deal|access))/gi,
      says: 'A threshold or exclusivity makes you add things you did not plan to buy.',
      ask: 'Is the extra item something I would buy on its own?',
    },
  ];

  const VAGUE = /(revolutionary|game[- ]chang\w+|best ever|the ultimate|\bultimate\b|unmatched|incredible|cutting[- ]edge|next level|must[- ]have|perfect for everyone|premium)/gi;
  const PERF = /(\d+(?:\.\d+)?\s?(?:x|×|%)\s?(?:faster|better|longer|brighter|more|less|thinner|lighter|smaller|bigger|stronger|quieter))/gi;

  function analyzeAd(text) {
    const raw = clean(text);
    const techniques = [];
    for (const t of TECHNIQUES) {
      const m = raw.match(t.re);
      if (m) techniques.push({ id: t.id, label: t.label, matches: uniq(m.map((x) => x.trim())).slice(0, 5), says: t.says, ask: t.ask });
    }
    const claims = [];
    for (const m of raw.matchAll(PERF)) {
      const after = raw.slice(m.index + m[0].length, m.index + m[0].length + 70).toLowerCase();
      const stated = /(than|vs\.?|versus|compared (?:to|with)|over (?:the )?(?:previous|last|old))/.test(after);
      claims.push({ phrase: m[0], issue: stated ? 'A comparison is named. Check it is the model you own.' : 'No comparison is stated. Faster or better than what?' });
    }
    for (const m of uniq(raw.match(VAGUE) || [])) claims.push({ phrase: m.trim(), issue: 'A general superlative. It says nothing you can check.' });

    let discount = null;
    const dm = raw.match(/was\s*\$?\s*(\d[\d,]*(?:\.\d+)?)(?![\d]|[,.]\d)[^\d$]{0,25}\$?\s*(\d[\d,]*(?:\.\d+)?)/i);
    if (dm) {
      const was = money(dm[1]); const now = money(dm[2]);
      if (was > 0 && now > 0 && now < was) discount = { was, now, savings: was - now, pct: (was - now) / was, note: 'The "was" price is the seller\'s claim. Fixworthy cannot check that the product was ever sold at it.' };
    }

    const questions = [
      'What specific need does this meet that I have today?',
      'What do I already own that does the same job?',
      'How many times will I use it, and what is that per use?',
      'Would I buy it at the normal price, a week from now?',
    ];
    return {
      mode: 'rule-based',
      techniques,
      claims,
      discount,
      questions,
      note: 'Promotional language describes how an offer is presented, not what the product does for you. These are text patterns, not proof of manipulation, and some flagged text may be harmless. Technique detection can also miss things.',
      empty: raw.trim().length === 0,
    };
  }

  return { interpretProblem, detectModel, analyzeAd, amounts };
});
