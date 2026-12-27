import { useEffect, useMemo, type ReactNode } from 'react';
import { Link, useNavigationType } from 'react-router-dom';
import { PageHead } from '../../components/AppShell';
import { IconCheck, IconChevronDown, IconClose, IconPlus, IconSearch } from '../../components/Icons';
import {
  Badges,
  DAY,
  datesOf,
  DeadlineTag,
  ListingActions,
  ListingImage,
  listingPath,
  nextClose,
  useAddListing,
} from '../../components/Listing';
import { CardsSkeleton, Spinner } from '../../components/Loading';
import { XPosts } from '../../components/XPosts';
import { useDiscover, useMe, useNow, useSpaces } from '../../lib/hooks';
import { scrollMemory, useRemembered } from '../../lib/remember';
import { useSpaceId } from '../../lib/space';
import { useViewedListings } from '../../lib/viewed';
import { MAIN_CURRENCIES, currencyLabel, currencySymbol, parsePrize } from '../../lib/prize';
import { formatMoment } from '../../lib/time';
import {
  CATEGORY_LABEL,
  FORMATS,
  FORMAT_LABEL,
  REGION_LABEL,
  SOURCES,
  SOURCE_LABEL,
  hasInterests,
  matchesInterests,
  type Category,
  type Format,
  type Listing,
  type Region,
  type Source,
} from '../../lib/types';

const TOPICS = (Object.keys(CATEGORY_LABEL) as Category[]).filter((c) => c !== 'web3');
const STACK_PREVIEW = 14;
/** Closing soon: how near a deadline is, how many to show, and the fewest results worth splitting. */
const URGENT_WITHIN = 3 * DAY;
const URGENT_MAX = 4;
const URGENT_MIN_RESULTS = 10;

type Kind = 'all' | 'web3' | 'web2';
type Place = 'any' | Region | 'unknown';
type Show = 'all' | Listing['kind'];
/** Any prize, any stated amount, or one currency code. */
type Prize = 'all' | 'any' | (string & {});
type Sort = 'closing' | 'starting' | 'name';
type Window = 'any' | '3' | '7' | '30' | '90';
type Skip = 'show' | 'kind' | 'topics' | 'place' | 'stacks' | 'sources' | 'format' | 'prize';

const WINDOWS: { value: Window; label: string }[] = [
  { value: 'any', label: 'Any time' },
  { value: '3', label: 'In 3 days' },
  { value: '7', label: 'In a week' },
  { value: '30', label: 'In a month' },
  { value: '90', label: 'In 3 months' },
];

const SHOW_LABEL: Record<Show, string> = { all: 'All', hackathon: 'Hackathons', bounty: 'Bounties', grant: 'Grants' };

const PLACES: Place[] = ['any', ...(Object.keys(REGION_LABEL) as Region[]), 'unknown'];
const placeLabel = (p: Place) => (p === 'any' ? 'Anywhere' : p === 'unknown' ? 'Place unknown' : REGION_LABEL[p]);

/** Online events can be joined from any region, so picking one keeps them. Grants are often for one region only. */
const inPlace = (h: Listing, place: Place) => {
  if (place === 'any') return true;
  if (place === 'unknown') return h.format !== 'ONLINE' && !h.region;
  if (h.kind === 'grant' && h.region) return h.region === place;
  return h.format === 'ONLINE' || h.region === place;
};

const toggle = <T,>(set: Set<T>, value: T) => {
  const next = new Set(set);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return next;
};

type CardProps = { h: Listing; added: boolean; onAdd: () => void; busy: boolean; ready: boolean; now: number; match: boolean; viewed: boolean; onView: () => void };

/** "BuildX · Unstop". The site is named once when it also runs the event. */
const byline = (h: Listing) => [...new Set([h.organizer, SOURCE_LABEL[h.source]].filter(Boolean))].join(' · ');

/** Raw links say nothing in a two-line preview. The details page keeps them. */
const previewOf = (text: string | null) => text?.replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim() ?? '';

/** The whole card opens the listing's details page. Buttons inside it keep working on their own. */
function ListingCard({ h, added, onAdd, busy, ready, now, match, viewed, onView }: CardProps) {
  const open = () => {
    scrollMemory.save('discover');
    onView();
  };
  const preview = previewOf(h.description);
  return (
    <article className={`listing is-link${viewed ? ' is-viewed' : ''}`}>
      <div className="listing-top">
        <ListingImage h={h} />
        <div className="listing-head">
          <h2>
            <Link to={listingPath(h.id)} state={{ fromDiscover: true }} className="listing-title" onClick={open}>{h.name}</Link>
          </h2>
          <p className="listing-org">{byline(h)}</p>
        </div>
      </div>

      <div className="listing-key">
        <DeadlineTag closing={nextClose(h, now)} now={now} />
        {h.prize && <span className="listing-prize">{h.prize}</span>}
      </div>

      <p className="listing-meta">
        {datesOf(h)}
        {' · '}
        {h.location ?? FORMAT_LABEL[h.format]}
      </p>
      {preview && <p className="listing-desc">{preview}</p>}

      <div className="listing-tags">
        <Badges h={h} match={match} viewed={viewed} />
        {h.categories.filter((c) => c !== 'web3').slice(0, 2).map((c) => <span className="chip chip-topic" key={c}>{CATEGORY_LABEL[c]}</span>)}
        {h.stack.slice(0, 2).map((t) => <span className="chip chip-stack" key={t}>{t}</span>)}
      </div>

      <div className="listing-actions">
        <ListingActions h={h} added={added} onAdd={onAdd} busy={busy} disabled={!ready} onOpenSite={onView} />
      </div>
    </article>
  );
}

/** A small card for the Closing soon row: name, time left, and a quick add. */
function UrgentCard({ h, added, onAdd, busy, ready, now, onView }: Omit<CardProps, 'match' | 'viewed'>) {
  return (
    <li className="urgent listing is-link">
      <ListingImage h={h} />
      <div className="urgent-text">
        <h3>
          <Link
            to={listingPath(h.id)}
            state={{ fromDiscover: true }}
            className="listing-title"
            onClick={() => {
              scrollMemory.save('discover');
              onView();
            }}
          >
            {h.name}
          </Link>
        </h3>
        <DeadlineTag closing={nextClose(h, now)} now={now} />
      </div>
      {added ? (
        <span className="urgent-add is-added" role="img" aria-label="In this list" title="In this list"><IconCheck /></span>
      ) : (
        <button type="button" className="urgent-add" onClick={onAdd} disabled={busy || !ready} aria-label={`Add ${h.name} to list`} title="Add to list">
          {busy ? <Spinner /> : <IconPlus />}
        </button>
      )}
    </li>
  );
}

function ChipRow<T extends string>({
  label,
  options,
  selected,
  onToggle,
  render,
  count,
}: {
  label: string;
  options: T[];
  selected: Set<T>;
  onToggle: (v: T) => void;
  render: (v: T) => string;
  count: (v: T) => number;
}) {
  return (
    <div className="filter-row">
      <span className="filter-label">{label}</span>
      <div className="filter-chips" role="group" aria-label={label}>
        {options.map((o) => (
          <button type="button" key={o} className={selected.has(o) ? 'is-on' : ''} aria-pressed={selected.has(o)} onClick={() => onToggle(o)}>
            {render(o)} <b>{count(o)}</b>
          </button>
        ))}
      </div>
    </div>
  );
}

type View = 'listings' | 'x';

export function DiscoverPage() {
  const [view, setView] = useRemembered<View>('discover.view', 'listings');
  const tabs = (
    <div className="segmented discover-tabs" role="group" aria-label="What to browse">
      {(['listings', 'x'] as View[]).map((v) => (
        <button type="button" key={v} className={view === v ? 'is-on' : ''} aria-pressed={view === v} onClick={() => setView(v)}>
          {v === 'x' ? 'X posts' : 'Listings'}
        </button>
      ))}
    </div>
  );
  return view === 'x' ? <XPosts tabs={tabs} /> : <Listings tabs={tabs} />;
}

function Listings({ tabs }: { tabs: ReactNode }) {
  const discover = useDiscover();
  const me = useMe();
  const interests = me.data && hasInterests(me.data) ? me.data : null;
  // "For you" starts on when the user saved interests in Settings.
  const [forYou, setForYou] = useRemembered<boolean | null>('discover.forYou', null);
  const showForYou = forYou ?? Boolean(interests);
  const spaces = useSpaces();
  const { spaceId } = useSpaceId();
  const { isAdded, add, addingId, error, ready } = useAddListing();
  const { viewed, markViewed } = useViewedListings();
  const now = useNow(60_000);
  const navigation = useNavigationType();
  // Filters stay put while someone reads a listing's details page and comes back.
  const [search, setSearch] = useRemembered('discover.search', '');
  const [place, setPlace] = useRemembered<Place>('discover.place', 'any');
  const [kind, setKind] = useRemembered<Kind>('discover.kind', 'all');
  const [show, setShow] = useRemembered<Show>('discover.show', 'all');
  const [topics, setTopics] = useRemembered<Set<Category>>('discover.topics', new Set());
  const [stacks, setStacks] = useRemembered<Set<string>>('discover.stacks', new Set());
  const [sources, setSources] = useRemembered<Set<Source>>('discover.sources', new Set());
  const [format, setFormat] = useRemembered<Format | 'ALL'>('discover.format', 'ALL');
  const [within, setWithin] = useRemembered<Window>('discover.within', 'any');
  const [prize, setPrize] = useRemembered<Prize>('discover.prize', 'all');
  const [minPrize, setMinPrize] = useRemembered('discover.minPrize', '');
  const [sort, setSort] = useRemembered<Sort>('discover.sort', 'closing');
  const [showAllStack, setShowAllStack] = useRemembered('discover.showAllStack', false);
  const [moreOpen, setMoreOpen] = useRemembered('discover.moreOpen', false);
  // Listings viewed when "Hide viewed" was turned on. A snapshot, so a card opened
  // afterwards stays put instead of vanishing when someone comes back from its page.
  const [hidden, setHidden] = useRemembered<Set<string> | null>('discover.hidden', null);

  const listName = spaceId ? (spaces.data?.find((s) => s.id === spaceId)?.name ?? 'team') : 'My hackathons';
  const all = useMemo(() => discover.data?.hackathons ?? [], [discover.data]);

  // Back from a details page: return to the card that was opened.
  const loaded = Boolean(discover.data);
  useEffect(() => {
    if (!loaded) return;
    const y = scrollMemory.take('discover');
    if (y !== null && navigation === 'POP') window.scrollTo(0, y);
  }, [loaded, navigation]);

  const stackOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const h of all) for (const t of h.stack) counts.set(t, (counts.get(t) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([t]) => t);
  }, [all]);

  const prizes = useMemo(() => new Map(all.map((h) => [h.id, parsePrize(h.prize)])), [all]);
  const currencies = useMemo(() => {
    const counts = new Map<string, number>();
    for (const amounts of prizes.values()) for (const c of amounts.keys()) counts.set(c, (counts.get(c) ?? 0) + 1);
    const others = [...counts.keys()].filter((c) => !MAIN_CURRENCIES.includes(c)).sort((a, b) => counts.get(b)! - counts.get(a)! || a.localeCompare(b));
    return [...MAIN_CURRENCIES, ...others];
  }, [prizes]);
  const least = Number(minPrize) || 0;
  // Amounts are compared within one currency only, so no exchange rate is guessed.
  const pays = (h: Listing, p: Prize, min = 0) => {
    if (p === 'all') return true;
    const amounts = prizes.get(h.id);
    return p === 'any' ? Boolean(amounts?.size) : (amounts?.get(p) ?? 0) >= Math.max(min, Number.MIN_VALUE);
  };
  const pickPrize = (p: Prize) => {
    setPrize(p);
    // 10,000 rupees and 10,000 dollars are far apart, so the minimum starts over.
    if (p !== prize) setMinPrize('');
  };

  // Every filter except the one being counted, so chip counts show what clicking would give.
  const matches = (h: Listing, skip?: Skip) => {
    if (showForYou && interests && !matchesInterests(h, interests)) return false;
    if (hidden?.has(h.id)) return false;
    const q = search.trim().toLowerCase();
    if (q && ![h.name, h.organizer, h.location, h.description, ...h.tags, ...h.stack].some((v) => v?.toLowerCase().includes(q))) return false;
    if (skip !== 'show' && show !== 'all' && h.kind !== show) return false;
    if (skip !== 'kind' && kind !== 'all' && h.categories.includes('web3') !== (kind === 'web3')) return false;
    if (skip !== 'topics' && topics.size && ![...topics].some((t) => h.categories.includes(t))) return false;
    if (skip !== 'stacks' && stacks.size && ![...stacks].some((t) => h.stack.includes(t))) return false;
    if (skip !== 'sources' && sources.size && !sources.has(h.source)) return false;
    if (skip !== 'prize' && !pays(h, prize, least)) return false;
    if (skip !== 'format' && format !== 'ALL' && h.format !== format) return false;
    if (skip !== 'place' && !inPlace(h, place)) return false;
    if (within !== 'any') {
      const close = nextClose(h, now);
      if (!close || close.at - now > Number(within) * DAY) return false;
    }
    return true;
  };

  const rows = all
    .filter((h) => matches(h))
    .sort((a, b) => {
      if (sort === 'name') return a.name.localeCompare(b.name);
      if (sort === 'starting') return (a.startDate ?? '9999').localeCompare(b.startDate ?? '9999');
      return (nextClose(a, now)?.at ?? Infinity) - (nextClose(b, now)?.at ?? Infinity);
    });

  const urgent = rows.length < URGENT_MIN_RESULTS ? [] : rows
    .flatMap((h) => {
      const close = nextClose(h, now);
      return close && close.at - now <= URGENT_WITHIN ? [{ h, at: close.at }] : [];
    })
    .sort((a, b) => a.at - b.at)
    .slice(0, URGENT_MAX)
    .map(({ h }) => h);
  // Shown once: what is in the Closing soon row is left out of the grid.
  const rest = urgent.length ? rows.filter((h) => !urgent.includes(h)) : rows;

  const active: { key: string; label: string; clear: () => void }[] = [
    ...(format !== 'ALL' ? [{ key: 'format', label: FORMAT_LABEL[format], clear: () => setFormat('ALL') }] : []),
    ...(place !== 'any' ? [{ key: 'place', label: placeLabel(place), clear: () => setPlace('any') }] : []),
    ...(within !== 'any' ? [{ key: 'within', label: `Closes ${WINDOWS.find((w) => w.value === within)!.label.toLowerCase()}`, clear: () => setWithin('any') }] : []),
  ];
  const activeMore: typeof active = [
    ...(show !== 'all' ? [{ key: 'show', label: SHOW_LABEL[show], clear: () => setShow('all') }] : []),
    ...(kind !== 'all' ? [{ key: 'kind', label: kind === 'web3' ? 'Web3' : 'Web2', clear: () => setKind('all') }] : []),
    ...(prize !== 'all' ? [{
      key: 'prize',
      label: prize === 'any' ? 'Amount stated' : least ? `${currencySymbol(prize)} ${least.toLocaleString('en-US')} ${prize} or more` : currencyLabel(prize),
      clear: () => pickPrize('all'),
    }] : []),
    ...[...topics].map((t) => ({ key: `topic:${t}`, label: CATEGORY_LABEL[t], clear: () => setTopics((v) => toggle(v, t)) })),
    ...[...stacks].map((t) => ({ key: `stack:${t}`, label: t, clear: () => setStacks((v) => toggle(v, t)) })),
    ...[...sources].map((t) => ({ key: `source:${t}`, label: SOURCE_LABEL[t], clear: () => setSources((v) => toggle(v, t)) })),
    ...(hidden ? [{ key: 'hidden', label: 'Viewed hidden', clear: () => setHidden(null) }] : []),
  ];
  const chips = [...active, ...activeMore];
  const clearAll = () => {
    setSearch('');
    setPlace('any');
    setKind('all');
    setShow('all');
    setTopics(new Set());
    setStacks(new Set());
    setSources(new Set());
    setFormat('ALL');
    setWithin('any');
    pickPrize('all');
    setHidden(null);
  };

  if (discover.isPending) return <>{tabs}<CardsSkeleton label={`Collecting hackathons from ${SOURCES.length} sites`} /></>;
  if (discover.isError) return <>{tabs}<div className="page-error" role="alert">{discover.error.message}</div></>;

  const failed = discover.data.sources.filter((s) => !s.ok);
  const count = (pred: (h: Listing) => boolean, skip: Skip) =>
    all.filter((h) => matches(h, skip) && pred(h)).length;
  const regionPicked = place !== 'any' && place !== 'unknown';
  const shownStacks = showAllStack ? stackOptions : stackOptions.slice(0, STACK_PREVIEW);

  return (
    <>
      <PageHead
        title="Discover"
        sub={`Open hackathons, bounties and grants from ${discover.data.sources.length} sites. Adding one puts it in ${listName}.`}
      />

      {tabs}

      {failed.length > 0 && <p className="form-error" role="status">{failed.map((s) => s.error).join(' ')} The other sources are shown.</p>}
      {error && <p className="form-error" role="alert">{error}</p>}

      {discover.outdated && (
        <p className="discover-stale" role="status">
          <Spinner /> These listings are from {formatMoment(discover.data.fetchedAt)}. Checking for newer ones.
        </p>
      )}

      <div className="discover-bar" role="search">
        <label className="search">
          <IconSearch />
          <input
            id="discover-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, city, tech"
            aria-label="Search hackathons"
          />
        </label>
        <select id="discover-format" className={format !== 'ALL' ? 'is-on' : ''} aria-label="Where" value={format} onChange={(e) => setFormat(e.target.value as Format | 'ALL')}>
          {(['ALL', ...FORMATS] as (Format | 'ALL')[]).map((f) => (
            <option key={f} value={f}>{f === 'ALL' ? 'Online or in person' : FORMAT_LABEL[f]} ({count((h) => f === 'ALL' || h.format === f, 'format')})</option>
          ))}
        </select>
        <select id="discover-region" className={place !== 'any' ? 'is-on' : ''} aria-label="Region" value={place} onChange={(e) => setPlace(e.target.value as Place)} aria-describedby={regionPicked && format === 'ALL' ? 'discover-region-note' : undefined}>
          {PLACES.map((p) => <option key={p} value={p}>{p === 'any' ? 'Any region' : placeLabel(p)} ({count((h) => inPlace(h, p), 'place')})</option>)}
        </select>
        <select id="discover-within" className={within !== 'any' ? 'is-on' : ''} aria-label="Closes" value={within} onChange={(e) => setWithin(e.target.value as Window)}>
          {WINDOWS.map((w) => <option key={w.value} value={w.value}>{w.value === 'any' ? 'Closes any time' : `Closes ${w.label.toLowerCase()}`}</option>)}
        </select>
        <button type="button" className={`btn btn-outline discover-more${moreOpen ? ' is-open' : ''}`} aria-expanded={moreOpen} aria-controls="discover-more" onClick={() => setMoreOpen((v) => !v)}>
          More filters {activeMore.length > 0 && <b>{activeMore.length}</b>} <IconChevronDown />
        </button>
      </div>

      <section className="panel discover-filters" id="discover-more" aria-label="More filters" hidden={!moreOpen}>
        {all.some((h) => h.kind !== 'hackathon') && (
          <div className="filter-row">
            <span className="filter-label">Show</span>
            <div className="segmented" role="group" aria-label="Hackathons, bounties or grants">
              {(['all', 'hackathon', 'bounty', 'grant'] as Show[]).map((v) => (
                <button type="button" key={v} className={show === v ? 'is-on' : ''} aria-pressed={show === v} onClick={() => setShow(v)}>
                  {SHOW_LABEL[v]}{' '}
                  <b>{count((h) => v === 'all' || h.kind === v, 'show')}</b>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="filter-row">
          <span className="filter-label">Kind</span>
          <div className="segmented" role="group" aria-label="Kind">
            {(['all', 'web3', 'web2'] as Kind[]).map((k) => (
              <button type="button" key={k} className={kind === k ? 'is-on' : ''} aria-pressed={kind === k} onClick={() => setKind(k)}>
                {k === 'all' ? 'All' : k === 'web3' ? 'Web3' : 'Web2'}{' '}
                <b>{count((h) => k === 'all' || h.categories.includes('web3') === (k === 'web3'), 'kind')}</b>
              </button>
            ))}
          </div>
        </div>

        <div className="filter-row">
          <span className="filter-label">Money</span>
          <div className="prize-filter">
            <div className="filter-chips" role="group" aria-label="Prize or grant money">
              {(['any', ...currencies] as Prize[]).map((p) => (
                <button type="button" key={p} className={prize === p ? 'is-on' : ''} aria-pressed={prize === p} onClick={() => pickPrize(prize === p ? 'all' : p)}>
                  {p === 'any' ? 'Amount stated' : currencyLabel(p)} <b>{count((h) => pays(h, p, p === prize ? least : 0), 'prize')}</b>
                </button>
              ))}
            </div>
            {prize !== 'all' && prize !== 'any' && (
              <label className="prize-min">
                At least {currencySymbol(prize)}
                <input
                  id="discover-min-prize"
                  inputMode="numeric"
                  maxLength={15}
                  value={minPrize && least.toLocaleString('en-US')}
                  onChange={(e) => setMinPrize(e.target.value.replace(/\D/g, ''))}
                  placeholder="Any amount"
                />
              </label>
            )}
          </div>
        </div>

        <ChipRow
          label="Topic"
          options={TOPICS.filter((t) => all.some((h) => h.categories.includes(t)))}
          selected={topics}
          onToggle={(t) => setTopics((s) => toggle(s, t))}
          render={(t) => CATEGORY_LABEL[t]}
          count={(t) => count((h) => h.categories.includes(t), 'topics')}
        />

        {stackOptions.length > 0 && (
          <div className="filter-row">
            <span className="filter-label">Tech stack</span>
            <div className="filter-chips" role="group" aria-label="Tech stack">
              {shownStacks.map((t) => (
                <button type="button" key={t} className={stacks.has(t) ? 'is-on' : ''} aria-pressed={stacks.has(t)} onClick={() => setStacks((s) => toggle(s, t))}>
                  {t} <b>{count((h) => h.stack.includes(t), 'stacks')}</b>
                </button>
              ))}
              {stackOptions.length > STACK_PREVIEW && (
                <button type="button" className="filter-more" onClick={() => setShowAllStack((v) => !v)}>
                  {showAllStack ? 'Show fewer' : `+${stackOptions.length - STACK_PREVIEW} more`}
                </button>
              )}
            </div>
          </div>
        )}

        <ChipRow
          label="Site"
          options={SOURCES.filter((src) => all.some((h) => h.source === src))}
          selected={sources}
          onToggle={(s) => setSources((set) => toggle(set, s))}
          render={(s) => SOURCE_LABEL[s]}
          count={(s) => count((h) => h.source === s, 'sources')}
        />

        <label className="check hide-viewed">
          <input
            type="checkbox"
            checked={hidden !== null}
            onChange={(e) => setHidden(e.target.checked ? new Set(viewed) : null)}
            disabled={!hidden && !all.some((h) => viewed.has(h.id))}
          />
          Hide viewed <b>{all.filter((h) => viewed.has(h.id)).length}</b>
        </label>
      </section>

      <div className="discover-status">
        <div className="segmented" role="group" aria-label="Show">
          <button type="button" className={!showForYou ? 'is-on' : ''} aria-pressed={!showForYou} onClick={() => setForYou(false)}>
            Everything <b>{all.length}</b>
          </button>
          <button type="button" className={showForYou ? 'is-on' : ''} aria-pressed={showForYou} onClick={() => setForYou(true)} disabled={!interests}>
            For you <b>{interests ? all.filter((h) => matchesInterests(h, interests)).length : 0}</b>
          </button>
        </div>
        <Link to="/app/settings?tab=discover" className="discover-interests">{interests ? 'Edit interests' : 'Set your interests'}</Link>
        <span className="spacer" />
        <span className="filter-result" aria-live="polite">{rows.length} of {all.length}</span>
        <label className="sort">
          <span>Sort by</span>
          <select id="discover-sort" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            <option value="closing">Closing soonest</option>
            <option value="starting">Starting soonest</option>
            <option value="name">Name</option>
          </select>
        </label>
      </div>

      {chips.length > 0 && (
        <div className="active-filters" role="group" aria-label="Active filters">
          {chips.map((c) => (
            <button type="button" key={c.key} onClick={c.clear} aria-label={`Remove filter: ${c.label}`}>
              {c.label} <IconClose />
            </button>
          ))}
          <button type="button" className="link" onClick={clearAll}>Clear all</button>
        </div>
      )}
      {regionPicked && format === 'ALL' && (
        <p className="hint discover-note" id="discover-region-note">Online events show in every region. Choose In person to leave them out.</p>
      )}

      {urgent.length > 0 && (
        <section className="closing-soon" aria-labelledby="closing-soon">
          <h2 id="closing-soon">Closing soon</h2>
          <ul>
            {urgent.map((h) => (
              <UrgentCard key={h.id} h={h} now={now} added={isAdded(h)} busy={addingId === h.id} ready={ready} onAdd={() => add(h)} onView={() => markViewed(h.id)} />
            ))}
          </ul>
        </section>
      )}

      {rows.length ? (
        <div className="listings">
          {rest.map((h) => (
            <ListingCard
              key={h.id}
              h={h}
              now={now}
              match={Boolean(!showForYou && interests && matchesInterests(h, interests))}
              added={isAdded(h)}
              busy={addingId === h.id}
              ready={ready}
              onAdd={() => add(h)}
              viewed={viewed.has(h.id)}
              onView={() => markViewed(h.id)}
            />
          ))}
        </div>
      ) : (
        <p className="no-match">
          Nothing matches these filters. <button type="button" className="link" onClick={clearAll}>Clear all</button>
        </p>
      )}
      <p className="hint discover-foot">
        Updated {formatMoment(discover.data.fetchedAt)}. Lists refresh every 30 minutes. Kind, topic and tech stack come from each event's
        description and tags, so check the event page before you commit.
      </p>
    </>
  );
}
