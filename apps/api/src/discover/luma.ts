/**
 * Hackathons on Luma, from the search its own Discover page uses. Luma covers Europe, the
 * Americas and other places the hackathon sites miss. A search returns at most 50 events of any
 * kind, so several are run and only events named like a hackathon are kept.
 */
import { clean, dayIn, get, https, type RawListing } from './sources';

const SEARCH_URL = 'https://api.lu.ma/discover/get-paginated-events';
/** Spanish, Portuguese and Italian spellings, and places one general search does not reach. */
const QUERIES = ['hackathon', 'buildathon', 'ideathon', 'hackaton', 'hackatón', 'hackatona', 'hackathon australia', 'hackathon buenos aires'];

/** "Hack the Deccan" and "HackStorm", but not "HackerX hiring night" or "Growth hacking". */
const NAMED_LIKE_ONE = /\bhack(?!er|ing)|buildathon|ideathon|codefest|game jam/i;

/** Calls for helpers at a hackathon, posted as events of their own. */
const FOR_HELPERS = /\b(mentors?|jury|judges?|volunteer(s|ing)?)\b/i;

export type LumaEntry = {
  event: {
    api_id: string;
    name: string;
    url: string;
    start_at?: string | null;
    end_at?: string | null;
    timezone?: string | null;
    location_type?: string | null;
    cover_url?: string | null;
    visibility?: string | null;
    /** Partly or fully empty when the host shows the address to guests only. */
    geo_address_info?: { city_state?: string | null; address?: string | null; country?: string | null; country_code?: string | null } | null;
  };
  calendar?: { name?: string | null; is_personal?: boolean } | null;
  hosts?: { name?: string | null }[] | null;
  registration_availability?: string | null;
};

/** One search result, or null when it is not an open, public hackathon. */
export function lumaListing({ event, calendar, hosts, registration_availability }: LumaEntry): RawListing | null {
  if (!event?.url || !event.start_at || !NAMED_LIKE_ONE.test(event.name ?? '') || FOR_HELPERS.test(event.name)) return null;
  if (registration_availability === 'sold-out' || (event.visibility && event.visibility !== 'public')) return null;
  const tz = event.timezone || 'UTC';
  const inPerson = event.location_type === 'offline';
  const place = inPerson ? event.geo_address_info : null;
  const start = dayIn(event.start_at, tz);
  return {
    id: `luma:${event.api_id}`,
    source: 'luma',
    name: event.name.trim(),
    organizer: clean(calendar && !calendar.is_personal ? calendar.name : hosts?.[0]?.name),
    url: `https://luma.com/${event.url}`,
    format: inPerson ? 'IN_PERSON' : 'ONLINE',
    country: place?.country_code ?? place?.country,
    location: clean(place?.city_state ?? place?.address),
    // Hosts often hide the address, and the time zone still tells the region.
    timeZone: inPerson ? event.timezone : null,
    startDate: start,
    endDate: dayIn(event.end_at, tz) ?? start,
    registrationDeadline: null,
    submissionDeadline: null,
    prize: null,
    tags: [],
    imageUrl: https(event.cover_url),
  };
}

/** The last good result of each search, so a refused one does not make its events vanish. */
const lastGood = new Map<string, LumaEntry[]>();
const GAP_MS = 500;

/** Searches one at a time, because Luma refuses quick bursts. */
export async function fetchLuma(gapMs = GAP_MS): Promise<RawListing[]> {
  let failure: unknown;
  for (const [i, q] of QUERIES.entries()) {
    if (i) await new Promise((r) => setTimeout(r, gapMs));
    try {
      const res = await get(`${SEARCH_URL}?pagination_limit=50&query=${encodeURIComponent(q)}`);
      lastGood.set(q, ((await res.json()) as { entries?: LumaEntry[] }).entries ?? []);
    } catch (error) {
      failure = error;
      break;
    }
  }
  const found = [...lastGood.values()].flat();
  if (!found.length && failure) throw failure;
  const byId = new Map<string, RawListing>();
  for (const entry of found) {
    const h = lumaListing(entry);
    if (h) byId.set(h.id, h);
  }
  return [...byId.values()];
}
