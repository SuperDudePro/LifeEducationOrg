'use strict';
// Applied to builds and tests, not dependency installation or npm audit.
// Denies non-loopback Node TCP connections. Browser requests are independently
// intercepted by the Playwright suite. This is not an OS network sandbox.
const net = require('node:net');
const original = net.Socket.prototype.connect;
function local(host) {
  return !host || ['localhost', '127.0.0.1', '::1', '[::1]'].includes(host);
}
net.Socket.prototype.connect = function (...args) {
  let a = args[0];
  if (Array.isArray(a)) a = a[0];
  if (typeof a === 'object' && a && a.path && !a.port) return original.apply(this, args);
  if (typeof a === 'string' && !/^\d+$/.test(a)) return original.apply(this, args);
  const host = typeof a === 'object' && a ? a.host || a.hostname : typeof args[1] === 'string' ? args[1] : undefined;
  if (!local(host)) throw new Error('External TCP denied: ' + host);
  return original.apply(this, args);
};
if (globalThis.fetch) {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async function (input, init) {
    const raw = typeof input === 'string' || input instanceof URL ? String(input) : input.url;
    if (/^https?:/i.test(raw) && !local(new URL(raw).hostname)) throw new Error('External fetch denied');
    return realFetch(input, init);
  };
}
