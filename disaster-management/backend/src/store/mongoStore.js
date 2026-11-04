'use strict';
/** MongoDB Atlas implementation of the store interface (see memoryStore.js). */
const mongoose = require('mongoose');
const { SCHEMAS } = require('./models');

class MongoCollection {
  constructor(model) { this.model = model; }
  async insert(doc) {
    const now = new Date().toISOString();
    const created = await this.model.create({ createdAt: now, updatedAt: now, ...doc });
    return created.toObject();
  }
  async get(id) { return this.model.findById(id).lean(); }
  async update(id, patch) {
    return this.model.findByIdAndUpdate(
      id,
      { $set: { ...patch, updatedAt: new Date().toISOString() } },
      { returnDocument: 'after', lean: true },
    );
  }
  async find(filter = {}) { return this.model.find(filter).lean(); }
  async findOne(filter = {}) { return this.model.findOne(filter).lean(); }
  async count(filter = {}) { return this.model.countDocuments(filter); }
  async removeMany(filter = {}) { const r = await this.model.deleteMany(filter); return r.deletedCount; }
}

async function createMongoStore(uri) {
  const conn = await mongoose.createConnection(uri, { serverSelectionTimeoutMS: 10000 }).asPromise();
  const store = { kind: 'mongo' };
  for (const [name, [modelName, schema]] of Object.entries(SCHEMAS)) {
    store[name] = new MongoCollection(conn.model(modelName, schema));
  }
  store.close = () => conn.close();
  return store;
}

module.exports = { createMongoStore };
