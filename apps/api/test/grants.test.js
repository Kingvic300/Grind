const test = require('node:test');
const assert = require('node:assert/strict');
const { devpostListing, superteamGrant } = require('../dist/discover/sources');
const { BLOGS, blogListing, karmaListing, sameGrant } = require('../dist/discover/grants');
const { readProgram } = require('../dist/discover/programs');
const { postsOf, useXStore, xListing, xSearch, xTopicPosts } = require('../dist/discover/x-posts');
const { regionOf } = require('../dist/discover/region');

const NOW = Date.parse('2026-12-27T12:00:00Z');
const post = (title, content, rest = {}, site = 'opportunitydesk') =>
  blogListing(BLOGS[site], { id: 1, date: '2026-12-20T00:00:00', link: 'https://opportunitydesk.org/x/', title: { rendered: title }, content: { rendered: content }, categories: [30, 21738], ...rest }, NOW);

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

test('Other blogs: deadlines, places and study programs', () => {
  const h = post('Apply for ELEVATE Startup Grant Program (India)', '<p>Deadline Date: January 04, 2027</p>', {}, 'fundsforcompanies');
  assert.equal(h.endDate, '2027-01-04');
  assert.equal(h.location, 'India');
  assert.equal(post('Space Accelerator (Fast Track)', '<p>Deadline: Ongoing</p>', {}, 'fundsforcompanies').location, null);
  const africa = (title) => post(title, '<p>Application Deadline: 22 January 2027 Applications are open.</p>', {}, 'opportunitiesforafricans');
  assert.equal(africa('The Africa AiPreneur Prize 2027 (US$330,000 cash prize)').prize, 'US$330,000 cash prize');
  assert.equal(africa('The Postdoctoral Fellowship 2027 (USD 5,000 grant)'), null);
});

test('One grant on two blogs counts once', () => {
  const a = { kind: 'grant', source: 'opportunitydesk', endDate: '2027-01-25', name: 'AIJN Investigative Story Grants & Mentorship Programme 2027' };
  const b = { ...a, source: 'opportunitiesforafricans', name: 'The AIJN Investigative Story Grants and Mentorship Programme 2027 for independent media' };
  assert.equal(sameGrant(a, b), true);
  assert.equal(sameGrant(a, { ...b, endDate: '2027-02-01' }), false);
  assert.equal(sameGrant(a, { ...b, name: 'Women in Film Fund' }), false);
  assert.equal(sameGrant({ ...a, endDate: null, name: 'Zoom AI Launchpad Startup Grants 2027' }, { ...b, endDate: null, name: 'The Zoom AI Launchpad Startup Grants 2027 for startups worldwide.' }), true);
  assert.equal(sameGrant({ ...a, endDate: null, name: 'Stellar Grants' }, { ...b, endDate: null, name: 'Stellar Matching Fund' }), false);
});

test('Official programs leave when they close, and give their next deadline', () => {
  const p = { id: 'p', name: 'P', organizer: 'O', url: 'https://example.org', about: 'x', tags: [], dated: true };
  assert.equal(readProgram(p, '<p>Applications are currently closed!</p>'), null);
  assert.equal(readProgram(p, '<p>Next deadline: January 3<sup>rd</sup> 2027 12:00 CET</p>').endDate, '2027-01-03');
});

test('X keeps single open grants for builders', () => {
  // Posted 2026-12-06.
  const x = (body, url = 'https://x.com/16vchq/status/2129591703447433679') => xListing({ url, title: '16VC on X: "..."', content: `# 16VC on X: "..."\n${body}\n- Author: @16vchq (16VC)` }, NOW);
  const h = x('Introducing Founder Grants 2027. Up to $10,000 for early-stage founders. Applications are now open.');
  assert.equal(h.name, 'Introducing Founder Grants 2027.');
  assert.equal(h.prize, 'Up to $10,000 in funding');
  assert.match(h.inlineDescription, /Nobody at Grind has checked/);
  assert.equal(x('Founder grants for startups. Apply by Jan. 4.').endDate, '2027-01-04');
  assert.equal(x('Founder grants for startups. Applications close Dec 15.'), null);
  assert.equal(x('17 Creator and Builder Grants PT.8. Apply now.'), null);
  assert.equal(x('Our community grants for parks are now open.'), null);
  assert.equal(x('Founder grants for startups. Apply now.', 'https://x.com/a/status/2129591703447433679/photo/1').url, 'https://x.com/a/status/2129591703447433679');
});

test('X posts tab keeps roundups, joins repeats and drops passed deadlines', () => {
  const r = (id, body, tail = '') => ({ url: `https://x.com/a/status/${id}${tail}`, title: 'A on X: "Short"', content: `# A on X: "Short"\n${body}\n- Author: @a (A)\n- Likes: 12` });
  const results = [r('2129591703447433679', '17 Creator Grants PT.8. Up to $5k each.'), r('2129591703447433679', '', '/photo/1'), r('2129591703447433680', 'Startup grant. Applications close Dec 15.'), r('2129591703447433681', 'Nice weather.')];
  const posts = postsOf([{ topic: 'Web3 grants', results }, { topic: 'AI grants', results: results.slice(0, 1) }], NOW);
  assert.equal(posts.length, 1);
  assert.deepEqual([posts[0].roundup, posts[0].topics, posts[0].likes, posts[0].money], [true, ['Web3 grants', 'AI grants'], 12, 'Up to $5k']);
  assert.equal(postsOf([{ topic: null, results }], NOW).length, 2);
});

test('Typed X searches stop at the daily limit, and repeats, restarts and failures are free', async (t) => {
  process.env.TAVILY_API_KEY = 'test';
  process.env.X_SEARCHES_PER_DAY = '2';
  let saved = null;
  const store = { load: async () => saved && JSON.parse(saved), save: async (s) => { saved = JSON.stringify(s); } };
  useXStore(store);
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json({ results: [] }));
  assert.equal((await xSearch('Rust grants')).searchesLeft, 1);
  await Promise.all([xSearch('  rust   GRANTS '), xSearch('rust grants')]);
  assert.equal(mock.mock.callCount(), 1);
  mock.mock.mockImplementation(async () => new Response('', { status: 500 }));
  await assert.rejects(xSearch('broken'));
  mock.mock.mockImplementation(async () => Response.json({ results: [] }));
  useXStore(store);
  assert.equal((await xSearch('go grants')).searchesLeft, 0);
  await assert.rejects(xSearch('one more'), /used up/);
  const bold = { url: 'https://x.com/a/status/2129591703447433679', title: 'A on X: "x"', content: '𝗡𝗶𝗴𝗲𝗿𝗶𝗮 grants of ₦55 million' };
  assert.equal(postsOf([{ topic: null, results: [bold] }], NOW)[0].money, '₦55 million');
  const before = mock.mock.callCount();
  await Promise.all([xTopicPosts(), xTopicPosts()]);
  useXStore(store);
  await xTopicPosts();
  assert.equal(mock.mock.callCount(), before + 16);
  useXStore(null);
});

test('X topics keep only posts about them, without spam or quoted posts', () => {
  const x = (n, content) => ({ url: `https://x.com/dev/status/20${String(n).padStart(17, '0')}`, title: 'Dev on X', content });
  const of = (topic, content) => postsOf([{ topic, results: [x(1, content)] }], NOW);
  assert.equal(of('Hackathons', 'Lagos hackathon, ₹30 lakh prize pool. Register now')[0].money, '₹30 lakh');
  assert.equal(of('Hackathons', 'Our grants are open').length, 0);
  assert.equal(of('Bounties', 'Claim 8$ USDC FREE with this bounty').length, 0);
  assert.equal(of('Hackathons', 'build an agent. 15 hackathons. all online. closes Dec 1')[0].roundup, true);
  assert.equal(of('Hackathons', 'Join our hackathon > Quoting @other (Other): old news')[0].text, 'Join our hackathon');
});
