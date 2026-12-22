const test = require('node:test');
const assert = require('node:assert/strict');
const { enrich } = require('../dist/discover/enrich');

const listing = (n) => ({ id: `luma:${n}`, source: 'luma', name: `Hack ${n}`, organizer: null, url: `https://luma.com/${n}`, format: 'IN_PERSON', location: null, timeZone: 'Africa/Lagos', startDate: null, endDate: null, tags: [], imageUrl: null });

test('A Luma rate limit stops the page reads and is not remembered', async (t) => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    return calls === 1 ? new Response('<meta name="description" content="Build things.">') : new Response('', { status: 429 });
  });
  const known = new Map();
  const out = await enrich([1, 2, 3, 4, 5, 6, 7, 8].map(listing), known);
  assert.equal(calls, 2);
  assert.deepEqual([...known], [['luma:1', 'Build things.']]);
  assert.equal(out[0].description, 'Build things.');
  assert.equal(out[1].description, null);
  assert.equal(out[1].region, 'africa');
  assert.ok(!('timeZone' in out[1]));
});
