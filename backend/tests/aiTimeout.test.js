// AI network timeout regression: fetch that never responds must be aborted,
// otherwise the per-contact inbound queue can remain occupied indefinitely.
const test = require('node:test');
const assert = require('node:assert/strict');

global.fetch = (_url, options = {}) => new Promise((_resolve, reject) => {
  const signal = options.signal;
  if (!signal) return reject(new Error('AbortSignal missing'));
  if (signal.aborted) return reject(new Error('aborted'));
  signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
});

const { fetchJsonWithTimeout } = require('../services/ai');

test('AI fetch aborts when provider does not respond before deadline', async () => {
  await assert.rejects(
    fetchJsonWithTimeout('https://provider.invalid/test', { method: 'POST' }, 25),
    /aborted/
  );
});
