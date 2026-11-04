'use strict';
const { createMemoryStore } = require('./memoryStore');

async function createStore(config) {
  if (!config.mongoUri) {
    console.warn('[store] MONGODB_URI not set: using the in-memory store (data resets on restart)');
    return createMemoryStore();
  }
  const { createMongoStore } = require('./mongoStore');
  const store = await createMongoStore(config.mongoUri);
  console.log('[store] connected to MongoDB');
  return store;
}

module.exports = { createStore };
