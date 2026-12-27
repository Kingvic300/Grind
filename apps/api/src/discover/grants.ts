/**
 * Grants: funding someone applies for with a project, open to people and small teams.
 * Superteam's own grants are read in sources.ts with the rest of that site.
 */
import { findDay } from './dates';
import { decodeEntities, plain } from './enrich';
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

// ---------- Opportunity Desk ----------

export type OpportunityPost = {
  id: number;
  date: string;
  link: string;
  title: { rendered: string };
  content: { rendered: string };
  categories?: number[];
};

const OD_GRANTS = 30;
/** The site's region categories. "America" is left out: it covers both continents. */
const OD_REGIONS: Record<number, string | null> = { 21738: 'Africa', 21739: 'Asia', 21740: 'Europe', 21743: 'Oceania', 21742: null };
/** A grant with no closing date stays listed this long after its post. */
const ROLLING_MS = 120 * DAY_MS;

/** A post about one grant, or null for roundups, reminders and grants that closed. */
export function opportunityListing(p: OpportunityPost, now = Date.now()): RawListing | null {
  const text = plain(p.content.rendered, { keepLines: true });
  // Posts about a single grant open with "Deadline: January 25, 2027". Roundups do not.
  const deadline = text.match(/^\s*Deadlines?:\s*([^\n]{1,80})/i)?.[1];
  if (!deadline) return null;
  const endDate = findDay(deadline);
  if (endDate ? endDate < new Date(now).toISOString().slice(0, 10) : !/rolling|open|ongoing/i.test(deadline) || now - Date.parse(p.date) > ROLLING_MS) return null;

  const title = decodeEntities(p.title.rendered).replace(/\s+/g, ' ').trim();
  if (/hours left|final call|closing soon/i.test(title)) return null;
  // "Innovation Fund 2027 (up to £250,000)"
  const amount = title.match(/\s*\(([^()]*(?:[$€£₦₹]|\b[A-Z]{3}\b)[^()]*)\)\s*$/);
  const money = amount && /\d/.test(amount[1]) ? amount[1].trim() : null;
  const regions = (p.categories ?? []).filter((c) => c in OD_REGIONS);
  const region = regions.length === 1 ? OD_REGIONS[regions[0]] : null;
  return {
    id: `opportunitydesk:${p.id}`,
    source: 'opportunitydesk',
    kind: 'grant',
    name: money ? title.slice(0, amount!.index).trim() : title,
    organizer: null,
    url: p.link,
    format: 'ONLINE',
    location: region,
    startDate: null,
    endDate,
    registrationDeadline: null,
    submissionDeadline: null,
    prize: money ? `${money[0].toUpperCase()}${money.slice(1)}${/[a-z]{4,}$/i.test(money) ? '' : ' grant'}` : null,
    tags: ['Grant'],
    imageUrl: null,
    inlineDescription: p.content.rendered,
  };
}

/** Public posts about open grants, many of them for Africa. */
export async function fetchOpportunityDesk(): Promise<RawListing[]> {
  const res = await get(`https://opportunitydesk.org/wp-json/wp/v2/posts?categories=${OD_GRANTS}&per_page=50&_fields=id,date,link,title,content,categories`);
  const posts = (await res.json()) as OpportunityPost[];
  return posts.map((p) => opportunityListing(p)).filter((h): h is RawListing => h !== null);
}
