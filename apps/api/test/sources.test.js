const test = require('node:test');
const assert = require('node:assert/strict');
const { fetchLuma, lumaListing } = require('../dist/discover/luma');
const { zindiListing } = require('../dist/discover/sources');
const { regionOf } = require('../dist/discover/region');

const luma = (event, rest = {}) =>
  lumaListing({ event: { api_id: 'evt-1', name: 'Hack Lagos', url: 'abc', start_at: '2027-01-09T23:30:00Z', end_at: '2027-01-10T18:00:00Z', timezone: 'Africa/Lagos', location_type: 'offline', visibility: 'public', ...event }, ...rest });

test('Luma dates use the day at the event', () => {
  const h = luma({});
  assert.equal(h.startDate, '2027-01-10');
  assert.equal(h.url, 'https://luma.com/abc');
});

test('Luma keeps hackathons and skips lookalikes', () => {
  for (const name of ['HackStorm 3.0', 'Hackatón Quito', 'Lagos Buildathon', 'Global Game Jam']) assert.ok(luma({ name }), name);
  for (const name of ['HackerX hiring night', 'Growth hacking 101', 'Chennai Build Day', '[MENTORS/JURY] Hackathon Metz', 'Volunteering: AI Hackathon']) assert.equal(luma({ name }), null, name);
});

test('Luma skips sold-out and private events', () => {
  assert.equal(luma({}, { registration_availability: 'sold-out' }), null);
  assert.equal(luma({ visibility: 'private' }), null);
});

test('Time zone tells the region only when the place does not', () => {
  assert.equal(regionOf(null, null, 'Africa/Lagos'), 'africa');
  assert.equal(regionOf(null, null, 'Europe/London'), 'uk');
  assert.equal(regionOf(null, null, 'America/Sao_Paulo'), 'latam');
  assert.equal(regionOf(null, null, 'America/Nuuk'), null);
  assert.equal(regionOf('CH', 'Davos', 'America/New_York'), 'eu');
});

test('Zindi prizes read normally', () => {
  const h = zindiListing({ id: 'x', title: 'X', reward: '$10 000 USD', end_time: '2027-02-14T23:59:00.000Z' });
  assert.equal(h.prize, '$10,000 USD in prizes');
  assert.equal(h.endDate, '2027-02-14');
});

test('A refused Luma search keeps the events it found last time', async (t) => {
  const entry = { event: { api_id: 'evt-9', name: 'Hack Quito', url: 'q', start_at: '2027-01-09T12:00:00Z', location_type: 'offline' } };
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json({ entries: [entry] }));
  assert.equal((await fetchLuma(0)).length, 1);
  mock.mock.mockImplementation(async () => new Response('', { status: 429 }));
  assert.equal((await fetchLuma(0)).length, 1);
});
