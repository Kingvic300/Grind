import { useState, type FormEvent, type ReactNode } from 'react';
import { useXPosts } from '../lib/hooks';
import { useRemembered } from '../lib/remember';
import { formatMoment, formatRange } from '../lib/time';
import type { XPost } from '../lib/types';
import { PageHead } from './AppShell';
import { IconExternal, IconSearch } from './Icons';
import { toDay } from './Listing';
import { Spinner } from './Loading';

/** Longer posts start folded. */
const LONG = 420;

function Post({ p }: { p: XPost }) {
  const [open, setOpen] = useState(false);
  const long = p.text.length > LONG || p.text.split('\n').length > 8;
  return (
    <article className="x-post">
      <header>
        <h2>{p.author}</h2>
        <p>@{p.handle} · <time dateTime={p.postedAt}>{formatMoment(p.postedAt)}</time></p>
      </header>
      {(p.roundup || p.money || p.deadline) && (
        <div className="listing-tags">
          {p.roundup && <span className="kind kind-bounty">Roundup</span>}
          {p.money && !p.roundup && <span className="kind kind-grant">{p.money}</span>}
          {p.deadline && <span className="chip">Closes {formatRange(null, toDay(p.deadline))}</span>}
        </div>
      )}
      <p className={`x-text${long && !open ? ' is-short' : ''}`}>{p.text}</p>
      {long && <button type="button" className="link" aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? 'Show less' : 'Show more'}</button>}
      <footer>
        <span>{p.likes === null ? '' : `${p.likes.toLocaleString('en-US')} ${p.likes === 1 ? 'like' : 'likes'}`}</span>
        <a className="btn btn-outline btn-sm" href={p.url} target="_blank" rel="noopener noreferrer">Open on X <IconExternal /></a>
      </footer>
    </article>
  );
}

/** Posts on X about hackathons, grants and more by topic, and a search for anything else. */
export function XPosts({ tabs }: { tabs: ReactNode }) {
  const [query, setQuery] = useRemembered('x.query', '');
  const [draft, setDraft] = useRemembered('x.draft', '');
  const [picked, setTopic] = useRemembered<string | null>('x.topic', null);
  const topicPosts = useXPosts('');
  // A remembered topic may have been renamed since.
  const topic = picked && topicPosts.data?.topics.includes(picked) ? picked : null;
  const typed = useXPosts(query);
  const { data, error, isFetching } = query ? typed : topicPosts;
  const left = Math.min(typed.data?.searchesLeft ?? Infinity, topicPosts.data?.searchesLeft ?? Infinity);
  const posts = (data?.posts ?? []).filter((p) => query || !topic || p.topics.includes(topic));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const next = draft.trim();
    if (next.length === 1) return;
    if (next && next === query && typed.isError) void typed.refetch();
    setQuery(next);
  };
  const pick = (t: string | null) => {
    setQuery('');
    setDraft('');
    setTopic(t);
  };

  return (
    <>
      <PageHead title="Discover" sub="Hackathons, grants, bounties and more from X in the last month. Pick a topic, or search for anything you want." />
      {tabs}

      <form className="x-search" role="search" onSubmit={submit}>
        <label className="search">
          <IconSearch />
          <input
            id="x-search"
            type="search"
            value={draft}
            maxLength={100}
            onChange={(e) => {
              setDraft(e.target.value);
              if (!e.target.value) setQuery('');
            }}
            placeholder="Search X, like Rust grants or Lagos hackathon"
            aria-label="Search X posts"
          />
        </label>
        <button type="submit" className="btn btn-ink" disabled={draft.trim().length < 2 || isFetching}>{query && isFetching ? <Spinner /> : null} Search</button>
      </form>
      <p className="hint x-note">
        {Number.isFinite(left) && `${left} new ${left === 1 ? 'search' : 'searches'} left today. `}
        Anyone can post on X, and nobody at Grind has checked these. Never pay a fee or share private keys to apply.
      </p>

      {topicPosts.data && (
        <div className="filter-chips x-topics" role="group" aria-label="Topic">
          {[null, ...topicPosts.data.topics].map((t) => {
            const on = !query && topic === t;
            return (
              <button type="button" key={t ?? 'all'} className={on ? 'is-on' : ''} aria-pressed={on} onClick={() => pick(t)}>
                {t ?? 'All'} <b>{topicPosts.data.posts.filter((p) => !t || p.topics.includes(t)).length}</b>
              </button>
            );
          })}
        </div>
      )}

      {error ? (
        <p className="form-error" role="alert">{error.message}</p>
      ) : !data ? (
        <p className="discover-stale" role="status"><Spinner /> Searching X</p>
      ) : posts.length ? (
        <>
          <div className="x-posts">{posts.map((p) => <Post key={p.id} p={p} />)}</div>
          <p className="hint discover-foot">{posts.length} {posts.length === 1 ? 'post' : 'posts'}. Updated {formatMoment(data.fetchedAt)}. A search engine finds these, so some posts are missing or cut short.</p>
        </>
      ) : (
        <p className="no-match">{query ? `No posts found for "${query}". Try other words.` : 'No posts here right now.'}</p>
      )}
    </>
  );
}
