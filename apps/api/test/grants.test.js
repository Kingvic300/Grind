const test = require('node:test');
const assert = require('node:assert/strict');
const { devpostListing, superteamGrant } = require('../dist/discover/sources');
const { karmaListing, opportunityListing } = require('../dist/discover/grants');
const { regionOf } = require('../dist/discover/region');

const NOW = Date.parse('2026-12-27T12:00:00Z');
const post = (title, content, rest = {}) =>
  opportunityListing({ id: 1, date: '2026-12-20T00:00:00', link: 'https://opportunitydesk.org/x/', title: { rendered: title }, content: { rendered: content }, categories: [30, 21738], ...rest }, NOW);

test('Opportunity Desk posts give the amount, deadline and region', () => {
  const h = post('GSMA Fund &#8211; Health 2027 (up to £250,000)', '<p><strong>Deadline: January 17, 2027</strong></p><p>Apply.</p>');
  assert.equal(h.kind, 'grant');
  assert.equal(h.name, 'GSMA Fund – Health 2027');
  assert.equal(h.prize, 'Up to £250,000 grant');
  assert.equal(h.endDate, '2027-01-17');
  assert.equal(h.location, 'Africa');
  assert.equal(post('Startup Grant (DKK 25,000 prize)', '<p>Deadline: January 17, 2027</p>').prize, 'DKK 25,000 prize');
});

test('Opportunity Desk roundups, closed grants and old rolling grants are left out', () => {
  assert.equal(post('10 Grants Open', '<p>1. A grant. Deadline: January 17, 2027</p>'), null);
  assert.equal(post('Old Grant', '<p>Deadline: December 11, 2026</p>'), null);
  assert.equal(post('Rolling', '<p>Deadline: On Rolling Basis</p>').endDate, null);
  assert.equal(post('Rolling', '<p>Deadline: On Rolling Basis</p>', { date: '2026-01-01T00:00:00' }), null);
});

test('A post for several regions has no single region', () => {
  assert.equal(post('Fund', '<p>Deadline: January 17, 2027</p>', { categories: [30, 21738, 21739] }).location, null);
});

test('Karma amounts need a currency, and programs need a link', () => {
  const karma = (metadata, rest = {}) => karmaListing({ id: 'k', name: 'Dev Grants', metadata, ...rest });
  const website = 'https://example.org/grants';
  assert.equal(karma({ website, maxGrantSize: 50000 }).prize, null);
  assert.equal(karma({ website, maxGrantSize: 50000, currency: 'USD' }).prize, 'Up to 50,000 USD grant');
  assert.equal(karma({ website, programBudget: '$40M pool' }).prize, '$40M budget');
  assert.equal(karma({ website: 'javascript:alert(1)' }), null);
  assert.equal(karma({ website: 'https://superteam.fun/earn/grants/x' }), null);
});

test('Superteam grants give the amount and country', () => {
  const h = superteamGrant({ slug: 'ng', title: 'Solana Foundation Nigeria Grants', minReward: 0, maxReward: 10000, token: 'USDG' });
  assert.equal(h.prize, 'Up to 10,000 USDG grant');
  assert.equal(regionOf(h.country, h.location), 'africa');
  assert.equal(superteamGrant({ slug: 'a', title: 'Agentic Grants', minReward: 200, maxReward: 200, token: 'USDG' }).prize, '200 USDG grant');
});

test('Devpost prizes of zero are left out', () => {
  assert.equal(devpostListing({ id: 1, title: 'X', url: 'https://x.devpost.com', prize_amount: '₹ <span data-currency-value>0</span>' }).prize, null);
});
