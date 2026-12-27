/**
 * Grants: funding someone applies for with a project, open to people and small teams.
 * Superteam's own grants are read in sources.ts with the rest of that site.
 */
import { findDay } from './dates';
import { decodeEntities, plain } from './enrich';
import { regionOf } from './region';
import { clean, get, https, iso, type RawListing } from './sources';

const DAY_MS = 24 * 60 * 60 * 1000;

// ---------- Karma ----------

/** One entry of Karma's registry of grant programs, mostly Web3 ecosystems. */
export type KarmaProgram = {
  id: string;
  type?: string;
  isActive?: boolean;
  name?: string;
  deadline?: string | null;
  submissionUrl?: string | null;
  metadata?: {
    title?: string;
    description?: string;
    logoImg?: string;
    startsAt?: string | null;
    endsAt?: string | null;
    website?: string | null;
    programBudget?: string | number | null;
    maxGrantSize?: string | number | null;
    currency?: string | null;
    ecosystems?: string[] | null;
    categories?: string[] | null;
    organizations?: string[] | null;
    socialLinks?: { grantsSite?: string; website?: string } | null;
  } | null;
};

/** Amount with its currency, or null. Many programs give a bare number, which could be dollars or a token. */
function karmaAmount(value: string | number | null | undefined, currency: string | null | undefined): string | null {
  const text = String(value ?? '').trim();
  if (!/[1-9]/.test(text)) return null;
  if (/^\d+(\.\d+)?$/.test(text)) return currency ? `${Number(text).toLocaleString('en-US')} ${currency}` : null;
  return text.length <= 30 && /[$€£]|[A-Z]{3,}/.test(text) ? text.replace(/\s*pool$/i, '') : null;
}

export function karmaListing(p: KarmaProgram): RawListing | null {
  const m = p.metadata ?? {};
  const name = clean(m.title) ?? clean(p.name);
  const url = [m.socialLinks?.grantsSite, m.website, p.submissionUrl, m.socialLinks?.website].map((u) => https(u)).find(Boolean);
  // Without a link there is nowhere to apply. Superteam's grants come from Superteam itself.
  if (!name || !url || /^https?:\/\/(www\.)?superteam\.fun\//i.test(url) || p.isActive === false) return null;
  const max = karmaAmount(m.maxGrantSize, m.currency);
  const budget = karmaAmount(m.programBudget, m.currency);
  const ends = iso(p.deadline) ?? iso(m.endsAt);
  return {
    id: `karma:${p.id}`,
    source: 'karma',
    kind: 'grant',
    name,
    organizer: clean(m.organizations?.[0]) ?? clean(m.ecosystems?.[0]),
    url,
    format: 'ONLINE',
    location: null,
    startDate: null,
    endDate: ends?.slice(0, 10) ?? null,
    registrationDeadline: null,
    submissionDeadline: ends,
    prize: max ? `Up to ${max} grant` : budget ? `${budget} budget` : null,
    tags: [...new Set(['Web3', ...(m.ecosystems ?? []), ...(m.categories ?? [])].filter(Boolean))].slice(0, 8),
    imageUrl: https(m.logoImg),
    inlineDescription: m.description ?? null,
  };
}

export async function fetchKarma(): Promise<RawListing[]> {
  const out: RawListing[] = [];
  for (let page = 1; page <= 5; page++) {
    const res = await get(`https://gapapi.karmahq.xyz/v2/program-registry/search?type=grant&status=active&isValid=accepted&limit=100&page=${page}`);
    const data = (await res.json()) as { programs?: KarmaProgram[]; hasNext?: boolean };
    out.push(...(data.programs ?? []).filter((p) => p.type === 'grant').map(karmaListing).filter((h): h is RawListing => h !== null));
    if (!data.hasNext) break;
  }
  return out;
}

// ---------- Blogs that post open grants ----------

export type BlogPost = {
  id: number;
  date: string;
  link: string;
  title: { rendered: string };
  content: { rendered: string };
  categories?: number[];
};

type Blog = {
  source: 'opportunitydesk' | 'opportunitiesforafricans' | 'fundsforcompanies';
  /** WordPress endpoint, with the filter that picks grant posts. */
  posts: string;
  /** Titles to keep, when the filter lets other posts through. */
  only?: RegExp;
  /** Where applicants must be, when the post tells. */
  place: (post: BlogPost, title: string) => string | null;
};

const FIELDS = '_fields=id,date,link,title,content,categories';
/** Opportunity Desk's region categories. "America" gives no place: it covers both continents. */
const OD_REGIONS: Record<number, string | null> = { 21738: 'Africa', 21739: 'Asia', 21740: 'Europe', 21743: 'Oceania', 21742: null };

export const BLOGS: Record<Blog['source'], Blog> = {
  opportunitydesk: {
    source: 'opportunitydesk',
    posts: `https://opportunitydesk.org/wp-json/wp/v2/posts?categories=30&per_page=50&${FIELDS}`,
    place: (p) => {
      const regions = (p.categories ?? []).filter((c) => c in OD_REGIONS);
      return regions.length === 1 ? OD_REGIONS[regions[0]] : null;
    },
  },
  // Its grants category is no longer used, so this searches and drops study programs by title.
  opportunitiesforafricans: {
    source: 'opportunitiesforafricans',
    posts: `https://www.opportunitiesforafricans.com/wp-json/wp/v2/posts?search=grant&per_page=50&${FIELDS}`,
    only: /^(?!.*\b(?:fellowships?|scholarships?|summer school|conference|visiting|training|leaders program)\b).*(?:\bgrants?\b|\bprize\b|\bfund(?:s|ing)?\b|\baward\b|equity-free)/i,
    place: () => 'Africa',
  },
  fundsforcompanies: {
    source: 'fundsforcompanies',
    posts: `https://fundsforcompanies.fundsforngos.org/wp-json/wp/v2/posts?per_page=50&${FIELDS}`,
    // "ELEVATE Startup Grant Program (India)"
    place: (_, title) => {
      const inside = title.match(/\(([^()]+)\)\s*$/)?.[1] ?? title.match(/\bfor (Indian|African) /)?.[1].replace('Indian', 'India').replace('African', 'Africa');
      return inside && regionOf(inside, inside) ? inside : null;
    },
  },
};

/** A grant with no closing date stays listed this long after its post. */
const ROLLING_MS = 120 * DAY_MS;

/** A post about one grant, or null for roundups, reminders and grants that closed. */
export function blogListing(blog: Blog, p: BlogPost, now = Date.now()): RawListing | null {
  const text = plain(p.content.rendered, { keepLines: true });
  // Posts about a single grant open with "Deadline: January 25, 2027". Roundups do not.
  const deadline = text.match(/^\s*(?:Application )?Deadlines?(?: Date)?\s*:\s*([^\n]{1,80})/i)?.[1];
  if (!deadline) return null;
  const endDate = findDay(deadline);
  if (endDate ? endDate < new Date(now).toISOString().slice(0, 10) : !/rolling|open|ongoing/i.test(deadline) || now - Date.parse(p.date) > ROLLING_MS) return null;

  const title = decodeEntities(p.title.rendered).replace(/\s+/g, ' ').trim();
  if (/hours left|final call|closing soon/i.test(title) || (blog.only && !blog.only.test(title))) return null;
  // "Innovation Fund 2027 (up to £250,000)"
  const amount = title.match(/\s*\(([^()]*(?:[$€£₦₹]|\b[A-Z]{3}\b)[^()]*)\)\s*$/);
  const money = amount && /\d/.test(amount[1]) ? amount[1].trim() : null;
  return {
    id: `${blog.source}:${p.id}`,
    source: blog.source,
    kind: 'grant',
    name: money ? title.slice(0, amount!.index).trim() : title,
    organizer: null,
    url: p.link,
    format: 'ONLINE',
    location: blog.place(p, title),
    startDate: null,
    endDate,
    registrationDeadline: null,
    submissionDeadline: null,
    prize: money ? `${money[0].toUpperCase()}${money.slice(1)}${/[a-z]{4,}$|grant/i.test(money) ? '' : ' grant'}` : null,
    tags: ['Grant'],
    imageUrl: null,
    inlineDescription: p.content.rendered,
  };
}

/** Public posts about open grants. */
export async function fetchBlog(source: Blog['source']): Promise<RawListing[]> {
  const blog = BLOGS[source];
  const posts = (await (await get(blog.posts)).json()) as BlogPost[];
  return posts.map((p) => blogListing(blog, p)).filter((h): h is RawListing => h !== null);
}

// ---------- The same grant on two sites ----------

const FILLER = new Set(['the', 'and', 'for', 'of', 'in', 'to', 'a', 'an', 'by', 'on', 'grant', 'grants', 'program', 'programme', 'call', 'apply', 'open']);
const words = (name: string) =>
  new Set(name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1 && !FILLER.has(w) && !/^20\d\d$/.test(w)));

/**
 * Blogs reword titles, so two grants closing on the same day match when most words of the shorter
 * name are shared. Without a closing date there is less to go on, so the name must hold more words.
 */
export function sameGrant(a: RawListing, b: RawListing): boolean {
  if (a.kind !== 'grant' || b.kind !== 'grant' || a.source === b.source || a.endDate !== b.endDate) return false;
  const [x, y] = [words(a.name), words(b.name)].sort((p, q) => p.size - q.size);
  return x.size >= (a.endDate ? 2 : 3) && [...x].filter((w) => y.has(w)).length / x.size >= 0.7;
}
