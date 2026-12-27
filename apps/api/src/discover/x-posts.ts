/**
 * Posts about hackathons, grants and other programs on X, found through the Tavily search API. X needs a login to search and does
 * not allow scraping, so Grind never fetches x.com: it reads only what the search engine returns.
 * The X posts tab shows all of them; single open grants also join the grant listings.
 * Anyone can post, so both say that nobody checked them.
 *
 * Off until TAVILY_API_KEY is set. The 16 fixed topics cost 1 credit each a day, about 480 a
 * month next to LinkedIn's 360. Searches people type cost 1 each, up to a daily limit.
 */
import { decodeEntities } from './enrich';
import { search, type SearchResult } from './linkedin';
import type { RawListing } from './sources';

const DAY_MS = 24 * 60 * 60 * 1000;
const TOPIC_CACHE_MS = DAY_MS;
const TYPED_CACHE_MS = DAY_MS / 2;
/** After a failed refresh, wait this long before trying again. */
const RETRY_MS = 10 * 60 * 1000;
/** A post with no closing date is listed as a grant this long. */
const FRESH_MS = 45 * DAY_MS;
/** Typed searches kept, so asking for the same thing again is free. */
const MAX_TYPED = 40;

const FUNDING = /\bgrants?\b|equity[- ]free|non-dilutive/i;
const HACKATHON = /hackathon|buildathon|hack ?fest|game jam/i;

/** Each topic's search, and what a post must say to belong. A search also brings in other news. */
const TOPICS: Record<string, { query: string; about: RegExp }> = {
  Hackathons: { query: 'hackathon registration open, prize pool, register now', about: HACKATHON },
  'Web3 hackathons': { query: 'web3 crypto blockchain hackathon, prize pool, builders register now', about: HACKATHON },
  'AI hackathons': { query: 'AI agents hackathon, prizes, register now', about: HACKATHON },
  'Africa hackathons': { query: 'hackathon in Africa, Nigeria, Lagos, Kenya, Ghana, South Africa, register', about: HACKATHON },
  Bounties: { query: 'bounty for developers and creators, submit your entry, rewards in USDC', about: /\bbount(?:y|ies)\b/i },
  Accelerators: { query: 'startup accelerator or incubator cohort applications open, apply now', about: /accelerator|incubator|\bcohort\b/i },
  Fellowships: { query: 'fellowship for builders, developers and founders applications open', about: /\bfellowships?\b/i },
  'Pitch competitions': { query: 'startup pitch competition applications open, prize for founders', about: /\bpitch\b|demo day|startup (?:competition|challenge)/i },
  'Builder grants': { query: 'developer or builder grants program, applications are open, apply now', about: FUNDING },
  'Founder grants': { query: 'startup founder grants now open, equity-free funding, apply by', about: FUNDING },
  'Open source grants': { query: 'open source software grants program applications open', about: FUNDING },
  'Web3 grants': { query: 'web3 crypto ecosystem grants for builders applications open', about: FUNDING },
  'AI grants': { query: 'AI grants for builders and researchers, compute credits, applications open', about: FUNDING },
  'Africa grants': { query: 'grants for African startups and founders, Nigeria, applications open', about: FUNDING },
  'Student grants': { query: 'grants for students and young innovators applications open', about: FUNDING },
  'Creator grants': { query: 'creator grants applications open, apply now', about: FUNDING },
};
/** Referral posts for "free money" sites, which bounty searches bring in. */
const SPAM = /\bclaim(?:ed)?\b[^.!?]{0,20}\bfree\b|without (?:spending|putting in) (?:any )?money/i;

/** Typed searches allowed per day, for everyone together. */
export const xDailyLimit = () => {
  const n = Number(process.env.X_SEARCHES_PER_DAY?.trim() || 5);
  return Number.isInteger(n) && n >= 0 ? n : 5;
};

const OPEN = /applications?\b[^.!?]{0,80}\b(?:open|close[sd]?)\b|now open|(?:still|now) accepting applications|apply (?:now|here|by|before|at|today)|\bcloses?\b/i;
const FOR_BUILDERS = /\b(?:builders?|developers?|founders?|start-?ups?|entrepreneurs?|open[- ]source|software|python|rust|web3|crypto|blockchain|solana|ethereum|ai|hackers?|tech)\b/i;
/** Lists of many programs, not one grant to apply for. */
const ROUNDUP = /\bpt\.? ?\d|here are|\b\d+ (?:[\w-]+ ){0,4}(?:grants|programs|programmes|opportunities|accelerators|fellowships|hackathons|bounties|competitions)\b|\b(?:hackathons|bounties)\b.{0,40}\b1\. |\bround(?:s|ed)? (?:them )?up\b|save it/i;

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** "Applications close Dec 15" as a day. Posts leave the year out, so it is the first one after the post. */
function closingDay(text: string, posted: number): string | null {
  const m = text.match(/\b(?:by|before|until|closes?|closing|deadline|through)\b[^.!?\n]{0,30}?\b(jan|feb|mar|apr|may|june?|july?|aug|sept?|oct|nov|dec)[a-z]*\.? (\d{1,2})(?:st|nd|rd|th)?(?:,? (20\d\d))?/i);
  if (!m) return null;
  const month = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase());
  const at = (year: number) => Date.UTC(year, month, Number(m[2]));
  const postYear = new Date(posted).getUTCFullYear();
  const day = m[3] ? at(Number(m[3])) : at(postYear) < posted - DAY_MS ? at(postYear + 1) : at(postYear);
  return new Date(day).toISOString().slice(0, 10);
}

export type XPost = {
  id: string;
  url: string;
  author: string;
  handle: string;
  postedAt: string;
  text: string;
  likes: number | null;
  /** The first amount named, such as "$10,000". */
  money: string | null;
  /** "YYYY-MM-DD", for a post about one grant. */
  deadline: string | null;
  /** A list of many programs. */
  roundup: boolean;
  /** The fixed topics whose search found it. */
  topics: string[];
};

/** One search result as a post, or null when it is not a post. */
export function readPost(r: SearchResult): (XPost & { card: string | null }) | null {
  // Photo pages of a post hold the same text.
  const link = r.url?.match(/^https:\/\/(?:www\.)?(?:x|twitter)\.com\/(\w{1,15})\/status\/(\d{15,20})(?:\/photo\/\d)?$/);
  if (!link) return null;
  // The post's id holds the moment it was posted.
  const posted = Number((BigInt(link[2]) >> 22n) + 1288834974657n);
  // Some posts use bold look-alike letters, which NFKC turns back into plain ones.
  const content = decodeEntities(r.content ?? '').normalize('NFKC');
  const title = decodeEntities(r.title ?? '').normalize('NFKC');
  // The search engine puts the title first and the author, counts and link card last.
  const body = content.replace(/^# .*\n?/, '').split(/(?:^|\n)\s*- Author:|(?:^|\s)> Quoting @|\n\s*>|\n\s*#+ People/)[0].replace(/\[(?:Image|Video)[^\]]*\]/g, ' ').replace(/\[\.\.\.\]/g, '…').trim();
  const text = body || title.match(/ on X: "(.+?)"?$/)?.[1] || '';
  if (!text) return null;
  const flat = text.replace(/\s+/g, ' ');
  const roundup = ROUNDUP.test(flat) || (flat.match(/@\w+/g) ?? []).length > 3 || (flat.match(/[→•↳]/g) ?? []).length > 5;
  const likes = content.match(/- Likes: (\d+)/)?.[1];
  const money = flat.match(/(?:up to )?[$€£₦₹]\d[\d,]*(?:\.\d+)?(?: ?(?:k|m|bn|lakh|crore|thousand|million|billion)\b)?/i)?.[0] ?? null;
  return {
    id: link[2],
    url: `https://x.com/${link[1]}/status/${link[2]}`,
    author: title.match(/^(.{1,60}?) on X:/)?.[1].trim() ?? `@${link[1]}`,
    handle: link[1],
    postedAt: new Date(posted).toISOString(),
    text,
    likes: likes ? Number(likes) : null,
    money: money && `${money[0].toUpperCase()}${money.slice(1)}`,
    deadline: roundup ? null : closingDay(flat, posted),
    roundup,
    topics: [],
    card: content.match(/- Card: ([^\n]+?)(?: — |\s*$|\n)/)?.[1].trim() ?? null,
  };
}

const today = (now: number) => new Date(now).toISOString().slice(0, 10);

/** One search result as a listing, or null when it is not a single open grant for builders. */
export function xListing(r: SearchResult, now = Date.now()): RawListing | null {
  const p = readPost(r);
  if (!p || p.roundup) return null;
  const flat = p.text.replace(/\s+/g, ' ');
  if (!FUNDING.test(flat) || !OPEN.test(flat) || !FOR_BUILDERS.test(flat) || /\bscholarships?\b/i.test(flat)) return null;
  if (p.deadline ? p.deadline < today(now) : now - Date.parse(p.postedAt) > FRESH_MS) return null;
  const first = flat.replace(/^[^\p{L}\p{N}$€£]+/u, '').split(/(?<=[.!?])\s/)[0];
  const name = p.card && FUNDING.test(p.card) ? p.card : FUNDING.test(first) ? first : `Grant from ${p.author}`;
  return {
    id: `x:${p.id}`,
    source: 'x',
    kind: 'grant',
    name: name.length > 100 ? `${name.slice(0, 100).replace(/\s+\S*$/, '')}…` : name,
    organizer: p.author,
    url: p.url,
    format: 'ONLINE',
    location: null,
    startDate: null,
    endDate: p.deadline,
    registrationDeadline: null,
    submissionDeadline: null,
    prize: p.money && `${p.money} in funding`,
    tags: ['X post', 'Grant'],
    imageUrl: null,
    inlineDescription: `Posted by @${p.handle} on X. Nobody at Grind has checked this post. Never pay a fee or share private keys to apply.\n\n${p.text}`,
  };
}

/** Results as posts, newest first: each post once, and none whose deadline passed. */
export function postsOf(found: { topic: string | null; results: SearchResult[] }[], now = Date.now()): XPost[] {
  const posts = new Map<string, XPost>();
  for (const { topic, results } of found) {
    for (const r of results) {
      const read = readPost(r);
      if (!read || (read.deadline && read.deadline < today(now))) continue;
      // A typed search shows whatever was asked for.
      if (topic && (!TOPICS[topic].about.test(read.text) || SPAM.test(read.text))) continue;
      const { card: _card, ...post } = read;
      const known = posts.get(post.id);
      // The photo page of a post can hold less of its text.
      const best = known && known.text.length >= post.text.length ? known : post;
      posts.set(post.id, { ...best, topics: [...new Set([...(known?.topics ?? []), ...(topic ? [topic] : [])])] });
    }
  }
  return [...posts.values()].sort((a, b) => b.postedAt.localeCompare(a.postedAt));
}

// ---------- Searching, and keeping what was paid for ----------

export type XState = {
  topics: Record<string, { at: number; results: SearchResult[] }>;
  typed: Record<string, { at: number; results: SearchResult[] }>;
  day: string;
  used: number;
};
/** Where results survive a restart, so it does not spend credits again. */
export type XStore = { load: () => Promise<XState | null>; save: (state: XState) => Promise<void> };

export class XLimitError extends Error {}

let store: XStore | null = null;
let loading: Promise<XState> | null = null;
let refreshing: Promise<void> | null = null;
let failedAt = 0;
const typing = new Map<string, Promise<void>>();

export function useXStore(next: XStore | null) {
  store = next;
  loading = null;
  failedAt = 0;
}

const current = () => (loading ??= (async () => (await store?.load().catch(() => null)) ?? { topics: {}, typed: {}, day: '', used: 0 })());
const save = (state: XState) => store?.save(state).catch(() => undefined);
const apiKey = () => process.env.TAVILY_API_KEY?.trim() ?? '';

async function topicState(): Promise<XState> {
  const state = await current();
  const entries = Object.entries(TOPICS).filter(([topic]) => Date.now() - (state.topics[topic]?.at ?? 0) >= TOPIC_CACHE_MS);
  if (!entries.length || Date.now() - failedAt < RETRY_MS) return state;
  refreshing ??= (async () => {
    const settled = await Promise.allSettled(entries.map(([, { query }]) => search(query, apiKey(), 'x.com', 'month')));
    // A topic that failed keeps its last posts, and is tried again on its own.
    settled.forEach((s, i) => {
      if (s.status === 'fulfilled') state.topics[entries[i][0]] = { at: Date.now(), results: s.value };
    });
    // Topics that were renamed or dropped.
    for (const topic of Object.keys(state.topics)) if (!TOPICS[topic]) delete state.topics[topic];
    if (settled.some((s) => s.status === 'rejected')) failedAt = Date.now();
    if (settled.some((s) => s.status === 'fulfilled')) await save(state);
  })().finally(() => {
    refreshing = null;
  });
  await refreshing;
  return state;
}

const left = (state: XState) => Math.max(0, xDailyLimit() - (state.day === today(Date.now()) ? state.used : 0));

export type XResult = { fetchedAt: string; topics: string[]; posts: XPost[]; searchesLeft: number };

/** The posts for the fixed topics. */
export async function xTopicPosts(): Promise<XResult> {
  const state = await topicState();
  const times = Object.values(state.topics).map((t) => t.at);
  if (!times.length) throw new Error('X search did not answer.');
  const found = Object.keys(TOPICS).map((topic) => ({ topic, results: state.topics[topic]?.results ?? [] }));
  return { fetchedAt: new Date(Math.max(...times)).toISOString(), topics: Object.keys(TOPICS), posts: postsOf(found), searchesLeft: left(state) };
}

/** Posts for words someone typed. The same words within 12 hours cost nothing. */
export async function xSearch(query: string): Promise<XResult> {
  const q = query.replace(/\s+/g, ' ').trim().toLowerCase();
  const state = await current();
  const fresh = () => state.typed[q] && Date.now() - state.typed[q].at < TYPED_CACHE_MS;
  if (!fresh()) {
    let running = typing.get(q);
    if (!running) {
      if (!left(state)) throw new XLimitError(`Today's ${xDailyLimit()} searches are used up. They come back at midnight UTC.`);
      const day = today(Date.now());
      if (state.day !== day) Object.assign(state, { day, used: 0 });
      // Counted before the answer, so searches sent together cannot pass the limit.
      state.used++;
      running = search(q, apiKey(), 'x.com', 'month')
        .then((results) => {
          state.typed[q] = { at: Date.now(), results };
          const oldest = Object.entries(state.typed).sort((a, b) => b[1].at - a[1].at).slice(MAX_TYPED);
          for (const [key] of oldest) delete state.typed[key];
          return save(state);
        })
        .catch((error) => {
          if (state.day === day) state.used--;
          throw error;
        })
        .finally(() => typing.delete(q));
      typing.set(q, running);
    }
    await running;
  }
  const { at, results } = state.typed[q];
  return { fetchedAt: new Date(at).toISOString(), topics: [], posts: postsOf([{ topic: null, results }]), searchesLeft: left(state) };
}

/** Single open grants from the grant topics' posts, for the grant listings. */
export async function fetchX(): Promise<RawListing[]> {
  if (!apiKey()) return [];
  const state = await topicState();
  const grants = Object.keys(TOPICS).filter((t) => TOPICS[t].about === FUNDING && state.topics[t]);
  if (!grants.length) throw new Error('X search did not answer.');
  const seen = new Set<string>();
  return grants.flatMap((t) => state.topics[t].results).flatMap((r) => {
    const h = xListing(r);
    // Sponsors repeat each other's posts, and one account posts the same grant often.
    const keys = h ? [h.id, h.name.toLowerCase(), h.organizer!.toLowerCase()] : [];
    if (!h || keys.some((k) => seen.has(k))) return [];
    keys.forEach((k) => seen.add(k));
    return [h];
  });
}
