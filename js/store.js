/* Fixworthy — local-only storage. Nothing leaves the browser. */
(function (root) {
  'use strict';
  const KEY = 'fixworthy.v1';
  const blank = () => ({
    products: [],
    events: [],
    consumption: { entries: [], goal: null },
    journey: { productId: null },
    drafts: {},
  });

  let state;
  try {
    state = Object.assign(blank(), JSON.parse(localStorage.getItem(KEY)) || {});
  } catch (_) {
    state = blank();
  }

  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const save = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch (_) {
      /* storage full or blocked: keep running in memory */
    }
  };

  root.Store = {
    get: () => state,
    save,
    uid,

    ensureProduct(name, category) {
      const clean = (name || '').trim() || 'Unnamed product';
      let p = state.products.find((x) => x.name.toLowerCase() === clean.toLowerCase());
      if (!p) {
        p = { id: uid(), name: clean, category: category || 'otherElectronic', createdAt: new Date().toISOString() };
        state.products.push(p);
      } else if (category) {
        p.category = category;
      }
      state.journey.productId = p.id;
      save();
      return p;
    },
    product: (id) => state.products.find((p) => p.id === id) || null,
    currentProduct() {
      return state.journey.productId ? this.product(state.journey.productId) : null;
    },
    clearJourney() {
      state.journey.productId = null;
      save();
    },

    addEvent(ev) {
      const now = new Date().toISOString();
      const e = Object.assign({ id: uid(), status: 'initiated', createdAt: now, updatedAt: now }, ev);
      state.events.unshift(e);
      save();
      return e;
    },
    updateEvent(id, patch) {
      const e = state.events.find((x) => x.id === id);
      if (e) Object.assign(e, patch, { updatedAt: new Date().toISOString() });
      save();
      return e;
    },
    removeEvent(id) {
      state.events = state.events.filter((e) => e.id !== id);
      save();
    },

    setDraft(key, val) {
      state.drafts[key] = val;
      save();
    },

    saveEntry(entry) {
      const list = state.consumption.entries;
      const i = list.findIndex((e) => e.month === entry.month);
      if (i >= 0) list[i] = entry;
      else list.push(entry);
      list.sort((a, b) => a.month.localeCompare(b.month));
      save();
    },
    setGoal(goal) {
      state.consumption.goal = goal;
      save();
    },
    latestEntry() {
      const l = state.consumption.entries;
      return l.length ? l[l.length - 1] : null;
    },

    exportJson: () => JSON.stringify(state, null, 2),
    reset() {
      state = blank();
      save();
    },
  };
})(window);
