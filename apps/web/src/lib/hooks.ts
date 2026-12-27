import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { API_URL, ApiError, api } from './api';
import { useSpaceId } from './space';
import type { Activity, Comment, DiscoverResult, Goal, GoalInput, Hackathon, HackathonInput, InvitePreview, Note, NoteInput, ScanResult, Space, Stats, Task, User, UserUpdate, XResult } from './types';

const ME = ['me'];
const HACKATHONS = ['hackathons'];
const SPACES = ['spaces'];
const GOALS = ['goals'];
const NOTES = ['notes'];

/** Cache key for one list: the private list, or a shared list. */
const hackathonsKey = (spaceId: string | null) => [...HACKATHONS, spaceId ?? 'mine'];

/** The logged-in user, or null when nobody is logged in. */
export function useMe() {
  return useQuery({
    queryKey: ME,
    queryFn: async () => {
      try {
        return await api<User>('/auth/me');
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return null;
        throw error;
      }
    },
    staleTime: 5 * 60_000,
    retry: false,
  });
}

export function useAuthActions() {
  const client = useQueryClient();
  const start = (user: User) => {
    client.clear();
    client.setQueryData(ME, user);
  };
  return {
    signup: (body: { name: string; email: string; password: string }) =>
      api<User>('/auth/signup', { method: 'POST', body }).then(start),
    login: (body: { email: string; password: string }) => api<User>('/auth/login', { method: 'POST', body }).then(start),
    logout: async () => {
      await api('/auth/logout', { method: 'POST' });
      client.clear();
      client.setQueryData(ME, null);
    },
    updateProfile: (body: UserUpdate) =>
      api<User>('/auth/me', { method: 'PATCH', body }).then((user) => {
        client.setQueryData(ME, user);
        // Names and photos show inside shared lists too.
        void client.invalidateQueries({ queryKey: ['spaces'] });
        return user;
      }),
    changePassword: (body: { currentPassword: string; newPassword: string }) =>
      api<User>('/auth/password', { method: 'POST', body }).then((user) => client.setQueryData(ME, user)),
    signOutOthers: () => api<User>('/auth/sign-out-others', { method: 'POST' }).then((user) => client.setQueryData(ME, user)),
    exportData: () => api<Record<string, unknown>>('/auth/me/export'),
    deleteAccount: async (password: string) => {
      await api<void>('/auth/me/delete', { method: 'POST', body: { password } });
      client.clear();
      client.setQueryData(ME, null);
    },
  };
}

export function useStats() {
  return useQuery({ queryKey: ['stats'], queryFn: () => api<Stats>('/auth/me/stats') });
}

/** The private calendar feed link. Null token means the feed is off. */
export function useCalendarFeed() {
  const client = useQueryClient();
  const query = useQuery({ queryKey: ['calendar-feed'], queryFn: () => api<{ token: string | null }>('/auth/me/calendar') });
  const set = (data: { token: string | null }) => {
    client.setQueryData(['calendar-feed'], data);
    void client.invalidateQueries({ queryKey: ME });
  };
  return {
    query,
    rotate: () => api<{ token: string }>('/auth/me/calendar', { method: 'POST' }).then(set),
    disable: () => api<void>('/auth/me/calendar', { method: 'DELETE' }).then(() => set({ token: null })),
  };
}

/** Hackathons in the list the app is showing. */
export function useHackathons() {
  const { spaceId } = useSpaceId();
  return useHackathonsIn(spaceId);
}

/** Hackathons in one list: the private list (null) or a team. */
export function useHackathonsIn(spaceId: string | null) {
  return useQuery({
    queryKey: hackathonsKey(spaceId),
    queryFn: () => api<Hackathon[]>(spaceId ? `/hackathons?space=${encodeURIComponent(spaceId)}` : '/hackathons'),
  });
}

export type ImportResult = { created: number; skipped: { index: number; name: string | null; reason: string }[] };

// The API reads JSON bodies up to 100 KB, so long notes need smaller batches.
const IMPORT_BATCH_ROWS = 200;
const IMPORT_BATCH_BYTES = 80_000;

function batches(rows: HackathonInput[]) {
  const out: HackathonInput[][] = [];
  let current: HackathonInput[] = [];
  let bytes = 0;
  for (const row of rows) {
    const size = new TextEncoder().encode(JSON.stringify(row)).length;
    if (current.length && (current.length >= IMPORT_BATCH_ROWS || bytes + size > IMPORT_BATCH_BYTES)) {
      out.push(current);
      current = [];
      bytes = 0;
    }
    current.push(row);
    bytes += size;
  }
  if (current.length) out.push(current);
  return out;
}

/** Adds rows from a spreadsheet. Skipped rows come back with their index in `rows`. */
export function useImportHackathons() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ spaceId, rows }: { spaceId: string | null; rows: HackathonInput[] }): Promise<ImportResult> => {
      const result: ImportResult = { created: 0, skipped: [] };
      let offset = 0;
      for (const batch of batches(rows)) {
        try {
          const res = await api<ImportResult>('/hackathons/import', { method: 'POST', body: { spaceId, rows: batch } });
          result.created += res.created;
          result.skipped.push(...res.skipped.map((s) => ({ ...s, index: s.index + offset })));
        } catch (error) {
          if (!result.created) throw error;
          const added = result.created === 1 ? '1 hackathon was' : `${result.created} hackathons were`;
          throw new ApiError(`${(error as Error).message} ${added} added before this happened.`, (error as ApiError).status ?? 0);
        }
        offset += batch.length;
      }
      return result;
    },
    onSettled: (_data, _error, { spaceId }) => {
      void client.invalidateQueries({ queryKey: hackathonsKey(spaceId) });
      void client.invalidateQueries({ queryKey: SPACES });
      void client.invalidateQueries({ queryKey: ['stats'] });
    },
  });
}

export function useSaveHackathon() {
  const client = useQueryClient();
  const { spaceId } = useSpaceId();
  const key = hackathonsKey(spaceId);
  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: HackathonInput }) =>
      id
        ? api<Hackathon>(`/hackathons/${id}`, { method: 'PATCH', body: input })
        : api<Hackathon>('/hackathons', { method: 'POST', body: { ...input, spaceId } }),
    // Show the change at once (used by the board), and roll back if the server rejects it.
    onMutate: async ({ id, input }) => {
      if (!id) return undefined;
      await client.cancelQueries({ queryKey: key });
      const previous = client.getQueryData<Hackathon[]>(key);
      client.setQueryData<Hackathon[]>(key, (list) => list?.map((h) => (h.id === id ? { ...h, ...input } : h)));
      return { previous };
    },
    onError: (_error, _vars, context) => {
      if (context?.previous) client.setQueryData(key, context.previous);
    },
    // Put the saved row in the list now, so the form closes without waiting for a refetch.
    onSuccess: (saved, { id }) => {
      client.setQueryData<Hackathon[]>(key, (list) =>
        list && (id ? list.map((h) => (h.id === saved.id ? saved : h)) : [...list, saved]),
      );
    },
    // Refetch in the background. Returning the promise here would hold the save until it ends.
    onSettled: () => {
      void client.invalidateQueries({ queryKey: GOALS });
      void client.invalidateQueries({ queryKey: ['stats'] });
      void client.invalidateQueries({ queryKey: key });
    },
  });
}

export function useDeleteHackathon() {
  const client = useQueryClient();
  const { spaceId } = useSpaceId();
  const key = hackathonsKey(spaceId);
  return useMutation({
    mutationFn: (id: string) => api<void>(`/hackathons/${id}`, { method: 'DELETE' }),
    onSuccess: (_data, id) => {
      client.setQueryData<Hackathon[]>(key, (list) => list?.filter((h) => h.id !== id));
      void client.invalidateQueries({ queryKey: GOALS });
      void client.invalidateQueries({ queryKey: ['stats'] });
      void client.invalidateQueries({ queryKey: key });
    },
  });
}

/** Open and upcoming hackathons from public sites, plus bounties and grants. */
const discoverQuery = { queryKey: ['discover'], queryFn: () => api<DiscoverResult>('/discover'), staleTime: 10 * 60_000 };

/** The API refreshes every 30 minutes. Anything older is the copy it saved before it went to sleep. */
const isOutdated = (result: DiscoverResult) => Date.now() - Date.parse(result.fetchedAt) > 40 * 60_000;
/** A refresh takes about half a minute, so give up the quick checks after two. */
const QUICK_CHECKS = 12;

/**
 * A sleeping API answers with its saved copy first and refreshes in the background. Ask again
 * until the fresh result is there, which costs an empty 304 each time.
 */
export function useDiscover() {
  const query = useQuery({
    ...discoverQuery,
    refetchInterval: ({ state }) => {
      if (!state.data || !isOutdated(state.data)) return false;
      return state.dataUpdateCount < QUICK_CHECKS ? 10_000 : 5 * 60_000;
    },
  });
  return { ...query, outdated: Boolean(query.data && isOutdated(query.data)) };
}

/** Grant posts on X, or posts for a typed search. A new search spends a credit, so nothing refetches on its own. */
export function useXPosts(query: string) {
  return useQuery({
    queryKey: ['x-posts', query],
    queryFn: () => api<XResult>(`/discover/x${query ? `?q=${encodeURIComponent(query)}` : ''}`),
    staleTime: 60 * 60_000,
    refetchOnWindowFocus: false,
    retry: false,
  });
}

/** Reads a hackathon's details from a pasted link, to fill the Add hackathon form. */
export function useScanLink() {
  return useMutation({ mutationFn: (url: string) => api<ScanResult>('/discover/scan', { method: 'POST', body: { url } }) });
}

/** Teams the user is in. */
export function useSpaces() {
  return useQuery({ queryKey: SPACES, queryFn: () => api<Space[]>('/spaces') });
}

export function useSpaceActions() {
  const client = useQueryClient();
  const refresh = () => client.invalidateQueries({ queryKey: SPACES });
  return {
    create: (name: string) => api<Space>('/spaces', { method: 'POST', body: { name } }).finally(refresh),
    rename: (id: string, name: string) => api<Space>(`/spaces/${id}`, { method: 'PATCH', body: { name } }).finally(refresh),
    resetInvite: (id: string) => api<Space>(`/spaces/${id}/invite/reset`, { method: 'POST' }).finally(refresh),
    removeMember: (id: string, userId: string) =>
      api<void>(`/spaces/${id}/members/${userId}`, { method: 'DELETE' }).finally(refresh),
    remove: (id: string) => api<void>(`/spaces/${id}`, { method: 'DELETE' }).finally(refresh),
    join: (code: string) =>
      api<{ id: string }>(`/spaces/invite/${encodeURIComponent(code)}/join`, { method: 'POST' }).finally(refresh),
  };
}

export function useInvitePreview(code: string) {
  return useQuery({
    queryKey: ['invite', code],
    queryFn: () => api<InvitePreview>(`/spaces/invite/${encodeURIComponent(code)}`),
    retry: false,
  });
}

/** Checklist items inside one hackathon. */
export function useTasks(hackathonId: string) {
  return useQuery({ queryKey: ['tasks', hackathonId], queryFn: () => api<Task[]>(`/hackathons/${hackathonId}/tasks`) });
}

export function useTaskActions(hackathonId: string) {
  const client = useQueryClient();
  const key = ['tasks', hackathonId];
  const { spaceId } = useSpaceId();
  const refresh = () => {
    void client.invalidateQueries({ queryKey: key });
    // Board cards show task progress.
    void client.invalidateQueries({ queryKey: hackathonsKey(spaceId) });
  };
  return {
    add: (body: { title: string; assigneeId?: string | null }) =>
      api<Task>(`/hackathons/${hackathonId}/tasks`, { method: 'POST', body })
        .then((task) => {
          client.setQueryData<Task[]>(key, (list) => list && [...list, task]);
          return task;
        })
        .finally(refresh),
    update: async (taskId: string, body: Partial<{ title: string; done: boolean; assigneeId: string | null }>) => {
      // Tick boxes at once; the refetch puts things right if the server says no.
      client.setQueryData<Task[]>(key, (list) => list?.map((t) => (t.id === taskId && body.done !== undefined ? { ...t, done: body.done } : t)));
      return api<Task>(`/hackathons/${hackathonId}/tasks/${taskId}`, { method: 'PATCH', body }).finally(refresh);
    },
    remove: (taskId: string) =>
      api<void>(`/hackathons/${hackathonId}/tasks/${taskId}`, { method: 'DELETE' })
        .then(() => client.setQueryData<Task[]>(key, (list) => list?.filter((t) => t.id !== taskId)))
        .finally(refresh),
  };
}

export function useComments(hackathonId: string) {
  return useQuery({ queryKey: ['comments', hackathonId], queryFn: () => api<Comment[]>(`/hackathons/${hackathonId}/comments`) });
}

export function useCommentActions(hackathonId: string) {
  const client = useQueryClient();
  const { spaceId } = useSpaceId();
  const refresh = () => {
    void client.invalidateQueries({ queryKey: ['comments', hackathonId] });
    void client.invalidateQueries({ queryKey: hackathonsKey(spaceId) });
  };
  return {
    add: (body: string) => api<Comment>(`/hackathons/${hackathonId}/comments`, { method: 'POST', body: { body } }).finally(refresh),
    remove: (commentId: string) => api<void>(`/hackathons/${hackathonId}/comments/${commentId}`, { method: 'DELETE' }).finally(refresh),
  };
}

/** Latest entries in a team's activity feed. */
export function useActivity(spaceId: string) {
  return useQuery({ queryKey: ['activity', spaceId], queryFn: () => api<Activity[]>(`/spaces/${spaceId}/activity`) });
}

/** Older activity entries, before the given time. */
export const fetchOlderActivity = (spaceId: string, before: string) =>
  api<Activity[]>(`/spaces/${spaceId}/activity?before=${encodeURIComponent(before)}`);

/** Personal goals, plus the team goals of the list the app is showing, with their progress. */
const goalsQuery = (spaceId: string | null) => ({
  queryKey: [...GOALS, spaceId ?? 'mine'],
  queryFn: () => api<Goal[]>(spaceId ? `/goals?space=${encodeURIComponent(spaceId)}` : '/goals'),
});

export function useGoals() {
  const { spaceId } = useSpaceId();
  return useQuery(goalsQuery(spaceId));
}

export function useGoalActions() {
  const client = useQueryClient();
  const { spaceId } = useSpaceId();
  const key = [...GOALS, spaceId ?? 'mine'];
  // The server's answer goes in the cache at once. The refetch runs in the background, unawaited.
  const refresh = () => void client.invalidateQueries({ queryKey: GOALS });
  const put = (change: (list: Goal[]) => Goal[]) => client.setQueryData<Goal[]>(key, (list) => list && change(list));
  return {
    create: (input: GoalInput) =>
      api<Goal>('/goals', { method: 'POST', body: input })
        .then((goal) => {
          put((list) => [...list, goal]);
          return goal;
        })
        .finally(refresh),
    update: (id: string, input: GoalInput) =>
      api<Goal>(`/goals/${id}`, { method: 'PATCH', body: input })
        .then((goal) => {
          put((list) => list.map((g) => (g.id === id ? goal : g)));
          return goal;
        })
        .finally(refresh),
    remove: (id: string) =>
      api<void>(`/goals/${id}`, { method: 'DELETE' })
        .then(() => put((list) => list.filter((g) => g.id !== id)))
        .finally(refresh),
  };
}

/** Personal notes, plus the team notes of the list the app is showing. Newest first. */
export function useNotes() {
  const { spaceId } = useSpaceId();
  return useQuery({
    queryKey: [...NOTES, spaceId ?? 'mine'],
    queryFn: () => api<Note[]>(spaceId ? `/notes?space=${encodeURIComponent(spaceId)}` : '/notes'),
  });
}

export function useNoteActions() {
  const client = useQueryClient();
  const { spaceId } = useSpaceId();
  const key = [...NOTES, spaceId ?? 'mine'];
  // The server's answer goes in the cache at once. The refetch runs in the background, unawaited.
  const refresh = () => void client.invalidateQueries({ queryKey: NOTES });
  const put = (change: (list: Note[]) => Note[]) => client.setQueryData<Note[]>(key, (list) => list && change(list));
  return {
    create: (input: NoteInput) =>
      api<Note>('/notes', { method: 'POST', body: input })
        .then((note) => {
          put((list) => [note, ...list]);
          return note;
        })
        .finally(refresh),
    update: async (id: string, input: NoteInput) => {
      // Ticks show at once; the refetch puts things right if the server says no.
      if (input.done !== undefined) put((list) => list.map((n) => (n.id === id ? { ...n, done: input.done! } : n)));
      return api<Note>(`/notes/${id}`, { method: 'PATCH', body: input })
        .then((note) => {
          put((list) => list.map((n) => (n.id === id ? note : n)));
          return note;
        })
        .finally(refresh);
    },
    remove: (id: string) =>
      api<void>(`/notes/${id}`, { method: 'DELETE' })
        .then(() => put((list) => list.filter((n) => n.id !== id)))
        .finally(refresh),
  };
}

/** A note whose reminder time has passed and that is not ticked off yet. */
export const isDue = (n: Note, now: number) => !n.done && n.remindAt !== null && new Date(n.remindAt).getTime() <= now;

type LiveEvent =
  | { type: 'hackathons'; spaceId: string | null }
  | { type: 'spaces' }
  | { type: 'activity'; spaceId: string }
  | { type: 'detail'; hackathonId: string }
  | { type: 'goals' }
  | { type: 'notes' };

/**
 * Listens for changes made by other people (or other tabs) and refetches what changed,
 * so edits show up without a reload. EventSource reconnects by itself after a drop.
 */
export function useLiveUpdates(enabled: boolean) {
  const client = useQueryClient();
  useEffect(() => {
    if (!enabled || typeof EventSource === 'undefined') return;
    const source = new EventSource(`${API_URL}/api/events`, { withCredentials: true });
    let dropped = false;
    source.addEventListener('change', (message) => {
      let event: LiveEvent;
      try {
        event = JSON.parse((message as MessageEvent<string>).data) as LiveEvent;
      } catch {
        return;
      }
      if (event.type === 'hackathons') {
        void client.invalidateQueries({ queryKey: hackathonsKey(event.spaceId) });
        // Goal progress is counted from hackathons.
        void client.invalidateQueries({ queryKey: GOALS });
      } else if (event.type === 'goals') void client.invalidateQueries({ queryKey: GOALS });
      else if (event.type === 'notes') void client.invalidateQueries({ queryKey: NOTES });
      else if (event.type === 'activity') void client.invalidateQueries({ queryKey: ['activity', event.spaceId] });
      else if (event.type === 'detail') {
        void client.invalidateQueries({ queryKey: ['tasks', event.hackathonId] });
        void client.invalidateQueries({ queryKey: ['comments', event.hackathonId] });
      } else {
        // Membership changed: lists may have appeared or gone, so refetch both.
        void client.invalidateQueries({ queryKey: SPACES });
        void client.invalidateQueries({ queryKey: HACKATHONS });
        void client.invalidateQueries({ queryKey: GOALS });
        void client.invalidateQueries({ queryKey: NOTES });
      }
    });
    source.onerror = () => {
      dropped = true;
    };
    // Changes made while the connection was down were missed, so refetch everything.
    source.onopen = () => {
      if (!dropped) return;
      dropped = false;
      void client.invalidateQueries({ queryKey: SPACES });
      void client.invalidateQueries({ queryKey: HACKATHONS });
      void client.invalidateQueries({ queryKey: ['activity'] });
      void client.invalidateQueries({ queryKey: ['tasks'] });
      void client.invalidateQueries({ queryKey: ['comments'] });
      void client.invalidateQueries({ queryKey: GOALS });
      void client.invalidateQueries({ queryKey: NOTES });
    };
    return () => source.close();
  }, [enabled, client]);
}

/**
 * Loads data for pages the user has not opened yet, once the browser is idle, so the first
 * visit to Goals or Discover shows data at once. Live updates keep it fresh after that.
 */
export function usePrefetchAppData(enabled: boolean) {
  const client = useQueryClient();
  const { spaceId } = useSpaceId();
  useEffect(() => {
    if (!enabled) return;
    return whenIdle(() => {
      void client.prefetchQuery(goalsQuery(spaceId));
      void client.prefetchQuery(discoverQuery);
    });
  }, [enabled, client, spaceId]);
}

/** Runs a job when the browser is idle. Returns a cancel function. */
export function whenIdle(job: () => void): () => void {
  if (typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(job, { timeout: 3000 });
    return () => window.cancelIdleCallback(id);
  }
  const id = window.setTimeout(job, 1200);
  return () => window.clearTimeout(id);
}

/** Current time, refreshed every second. Drives the live countdowns. */
export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}
