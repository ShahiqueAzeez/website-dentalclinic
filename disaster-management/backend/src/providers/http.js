'use strict';
/** fetch with a timeout; throws on non-2xx. */
async function fetchJson(url, { timeoutMs = 6000, ...init } = {}) {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).host}: ${text.slice(0, 200)}`);
  return init.raw ? text : JSON.parse(text);
}
module.exports = { fetchJson };
