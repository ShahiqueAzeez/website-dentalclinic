'use strict';
/**
 * In-memory implementation of the store interface. Used for tests and as a
 * zero-setup fallback when MONGODB_URI is not configured (data is lost on
 * restart). Same interface as mongoStore.js:
 *   insert(doc) get(id) update(id, patch) find(filter) findOne(filter)
 *   removeMany(filter) count(filter)
 * Filters support shallow equality and { field: { $in: [...] } } / { $ne: v }.
 */
const { randomUUID } = require('node:crypto');

const clone = (v) => (v === undefined ? v : structuredClone(v));

function getPath(obj, path) {
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}
function matches(doc, filter = {}) {
  return Object.entries(filter).every(([key, cond]) => {
    const val = getPath(doc, key);
    if (cond && typeof cond === 'object' && !Array.isArray(cond)) {
      if ('$in' in cond) return cond.$in.includes(val);
      if ('$ne' in cond) return val !== cond.$ne;
    }
    return val === cond;
  });
}

class MemoryCollection {
  constructor() { this.docs = new Map(); }
  async insert(doc) {
    const now = new Date().toISOString();
    const d = { createdAt: now, updatedAt: now, ...clone(doc) };
    d._id = d._id || randomUUID();
    this.docs.set(d._id, d);
    return clone(d);
  }
  async get(id) { return clone(this.docs.get(id)) || null; }
  async update(id, patch) {
    const cur = this.docs.get(id);
    if (!cur) return null;
    Object.assign(cur, clone(patch), { updatedAt: new Date().toISOString() });
    return clone(cur);
  }
  async find(filter) { return [...this.docs.values()].filter((d) => matches(d, filter)).map(clone); }
  async findOne(filter) { return (await this.find(filter))[0] || null; }
  async count(filter) { return (await this.find(filter)).length; }
  async removeMany(filter) {
    let n = 0;
    for (const [id, d] of this.docs) if (matches(d, filter)) { this.docs.delete(id); n += 1; }
    return n;
  }
}

const COLLECTIONS = ['users', 'people', 'locationPings', 'requests', 'zones', 'disasters', 'alerts', 'reports'];

function createMemoryStore() {
  const store = { kind: 'memory' };
  for (const c of COLLECTIONS) store[c] = new MemoryCollection();
  store.close = async () => {};
  return store;
}

module.exports = { createMemoryStore, COLLECTIONS, matches };
