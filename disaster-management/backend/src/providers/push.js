'use strict';
/**
 * Push provider interface: { name, send(tokens, {title, body, data}) -> {sent, failed} }.
 * FCM (firebase-admin) when FIREBASE_SERVICE_ACCOUNT_JSON is set; otherwise a
 * log provider so the demo still runs (alerts also arrive over Socket.IO).
 */
function createLogPush() {
  return {
    name: 'log',
    sent: [],
    async send(tokens, message) {
      this.sent.push({ tokens, message });
      console.log(`[push:log] -> ${tokens.length} device(s): ${message.title}`);
      return { sent: tokens.length, failed: 0 };
    },
  };
}

function createFcmPush(serviceAccount) {
  const { initializeApp, cert, getApps } = require('firebase-admin/app');
  const { getMessaging } = require('firebase-admin/messaging');
  const app = getApps()[0] || initializeApp({ credential: cert(serviceAccount) });
  const messaging = getMessaging(app);
  return {
    name: 'fcm',
    async send(tokens, { title, body, data = {} }) {
      const strData = Object.fromEntries(Object.entries(data).map(([k, v]) => [k, String(v ?? '')]));
      let sent = 0; let failed = 0;
      for (let i = 0; i < tokens.length; i += 500) {
        const res = await messaging.sendEachForMulticast({
          tokens: tokens.slice(i, i + 500),
          notification: { title, body },
          data: strData,
          android: { priority: 'high', notification: { channelId: 'alerts', sound: 'default' } },
          apns: { payload: { aps: { sound: 'default' } } },
        });
        sent += res.successCount; failed += res.failureCount;
      }
      return { sent, failed };
    },
  };
}

function createPush(config) {
  if (config.firebaseServiceAccount) {
    try { return createFcmPush(config.firebaseServiceAccount); } catch (err) {
      console.error('[push] FCM init failed, using log provider:', err.message);
    }
  }
  return createLogPush();
}

module.exports = { createPush, createLogPush };
