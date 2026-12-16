import { useState, useRef, useEffect, useLayoutEffect } from 'react';
import { useAuth } from '../../context/AuthContext.jsx';
import { useT } from '../../i18n/index.jsx';
import { supabase } from '../../lib/supabase.js';
import { errorMessage } from '../../lib/errors.mjs';
import { clearSentDraft } from '../../lib/conversations.ts';
import { beginPendingMessage, finishPendingMessage, pendingDrafts, pendingMessage } from '../../lib/pendingMessage.mjs';
import api from '../../api/index.js';

const MAX_CACHED_THREADS = 12;

function appendMessage(current, row) {
  return current.some((item) => item.id === row.id) ? current : [...current, row].sort((a, b) => a.id - b.id);
}

// Realtime, cached history and in-flight requests can arrive out of order.
// A deletion always wins, even over an edit with a higher revision.
function isNewerMessage(current, next) {
  return !current?.unsent_at && (next?.unsent_at || (next?.revision || 0) > (current?.revision || 0));
}

function mergeLatestMessages(current, latest) {
  const incoming = new Map(latest.map(item => [item.id, item]));
  let changed = false;
  const updated = current.map(item => {
    const next = incoming.get(item.id);
    incoming.delete(item.id);
    if (isNewerMessage(item, next)) { changed = true; return { ...item, ...next }; }
    return item;
  });
  return changed || incoming.size ? [...updated, ...incoming.values()].sort((a, b) => a.id - b.id) : current;
}

export function useChatThread({
  selectedId, selectedGroupId, peerSessionIds, loading, composerRef, confirm, setError,
  refreshSessions, refreshGroups, loadSessions, loadGroups,
}) {
  const { user, refreshUnreadCounts } = useAuth();
  const { t } = useT();
  const [messages, setMessages] = useState([]);
  const [failedThread, setFailedThread] = useState('');
  const [retryThread, setRetryThread] = useState(0);
  const [loadedThreadKey, setLoadedThreadKey] = useState('');
  // Only fully fetched pages advance this cursor. Realtime inserts may skip a gap.
  const snapshotEnds = useRef(new Map());
  const messageCacheRef = useRef(new Map());
  // An older load must never bring back text after a removal in this view.
  const changedRowsRef = useRef(new Map());
  const [hasOlder, setHasOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const view = useRef(0);
  const [drafts, setDrafts] = useState(() => pendingDrafts(window.sessionStorage, user?.id));
  const [sendingThreads, setSendingThreads] = useState({});
  const pendingSends = useRef(new Set());
  const threadKey = selectedGroupId ? `group:${selectedGroupId}` : selectedId ? `session:${selectedId}` : '';
  const activeThreadRef = useRef(threadKey);
  activeThreadRef.current = threadKey;
  const threadLoading = !!threadKey && loadedThreadKey !== threadKey;
  const showThreadSkeleton = !!threadKey && (loading || !loadedThreadKey);
  const draft = drafts[threadKey] || '';
  const sending = !!sendingThreads[threadKey];
  const unsendBusy = useRef(false);
  const [unsending, setUnsending] = useState(false);
  const messagesRef = useRef(null);
  const preserveScrollRef = useRef(null);
  const scrolledThreadRef = useRef('');
  const senderNamesRef = useRef(new Map());

  function preserveMessageChanges(key, rows) {
    let changes = changedRowsRef.current.get(key);
    for (const row of rows) {
      if (!isNewerMessage(changes?.get(row.id), row)) continue;
      if (!changes) {
        changes = new Map();
        changedRowsRef.current.set(key, changes);
      }
      changes.set(row.id, { body: row.body, unsent_at: row.unsent_at, revision: row.revision });
    }
    return changes ? rows.map(row => changes.has(row.id) ? { ...row, ...changes.get(row.id) } : row) : rows;
  }

  function preserveReadingPosition() {
    const box = messagesRef.current;
    if (box && box.scrollHeight - box.scrollTop - box.clientHeight > 100) {
      preserveScrollRef.current = { mode: 'stay', top: box.scrollTop };
    }
  }

  async function loadThread(kind, id, before = null, initial = false) {
    const key = `${kind}:${id}`;
    const generation = view.current;
    const query = before ? `?before=${before}` : '';
    const { data } = await api.get(`/${kind}s/${id}/messages${query}`);
    if (generation !== view.current || activeThreadRef.current !== key) return;
    const previousEnd = snapshotEnds.current.get(key);
    const pages = [data.messages];
    let page = data;
    if (!before && previousEnd !== undefined) {
      while (page.hasMore && page.messages[0]?.id > previousEnd) {
        const cursor = page.messages[0].id;
        page = (await api.get(`/${kind}s/${id}/messages?before=${cursor}`)).data;
        if (generation !== view.current || activeThreadRef.current !== key) return;
        if (!page.messages.length || page.messages.at(-1).id >= cursor) throw new Error('invalid_history_cursor');
        pages.push(page.messages);
      }
    }
    const rows = preserveMessageChanges(key, pages.reverse().flat());
    if (!before) snapshotEnds.current.set(key, Math.max(snapshotEnds.current.get(key) || 0, rows.at(-1)?.id || 0));
    const pending = pendingMessage(window.sessionStorage, user?.id, key);
    if (pending && rows.some(item => item.client_id === pending.id)) {
      finishPendingMessage(window.sessionStorage, user?.id, key, pending.id);
      setDrafts(items => clearSentDraft(items, key, pending.body));
    }
    if (kind === 'group') rows.forEach((item) => senderNamesRef.current.set(item.sender_id, item.sender_name));
    if (before) {
      const box = messagesRef.current;
      if (box) preserveScrollRef.current = { mode: 'prepend', height: box.scrollHeight, top: box.scrollTop };
      setMessages(current => {
        const ids = new Set(current.map(item => item.id));
        return [...rows.filter(item => !ids.has(item.id)), ...current];
      });
    } else {
      preserveReadingPosition();
      setMessages((current) => mergeLatestMessages(current, rows));
    }
    if (before || (initial && previousEnd === undefined)) setHasOlder(page.hasMore);
    return rows;
  }

  async function loadOlderMessages() {
    const oldest = messages[0]?.id;
    if ((!selectedId && !selectedGroupId) || !oldest || loadingOlder) return;
    const generation = view.current;
    setLoadingOlder(true);
    try {
      if (selectedGroupId) await loadThread('group', selectedGroupId, oldest);
      else await loadThread('session', selectedId, oldest);
    } catch (requestError) {
      if (generation === view.current) setError(errorMessage(requestError, t, t('conversations.error')));
    } finally {
      if (generation === view.current) setLoadingOlder(false);
    }
  }

  useLayoutEffect(() => {
    view.current++;
    setLoadingOlder(false);
    const cached = messageCacheRef.current.get(threadKey);
    setMessages(cached ? preserveMessageChanges(threadKey, cached.messages) : []);
    setHasOlder(cached?.hasOlder ?? false);
    if (cached) setLoadedThreadKey(threadKey);
  }, [threadKey]);

  useEffect(() => {
    if (loadedThreadKey && loadedThreadKey === threadKey) {
      const cache = messageCacheRef.current;
      cache.delete(threadKey);
      cache.set(threadKey, { messages, hasOlder });
      // Drop the cursor with its history so revisiting fetches a fresh first page.
      if (cache.size > MAX_CACHED_THREADS) {
        const oldest = cache.keys().next().value;
        cache.delete(oldest);
        snapshotEnds.current.delete(oldest);
        changedRowsRef.current.delete(oldest);
      }
    }
  }, [loadedThreadKey, messages, hasOlder, threadKey]);

  useEffect(() => {
    if (!threadKey) return;
    const group = Boolean(selectedGroupId);
    const id = selectedGroupId || selectedId;
    const kind = group ? 'group' : 'session';
    const filter = group ? `group_id=eq.${id}` : `session_id=in.(${peerSessionIds || id})`;
    const active = () => !cancelled && activeThreadRef.current === threadKey;
    const visible = () => active() && document.visibilityState === 'visible' && document.hasFocus();
    let cancelled = false;
    let connected = false;
    let loaded = false;
    let refreshing = false;
    let retry = false;
    let lastRead = null;

    async function markRead(marker) {
      if (!visible() || !loaded || marker === lastRead) return;
      lastRead = marker;
      try {
        await api.post(`/${kind}s/${id}/read`, { message_id: marker });
        await refreshUnreadCounts();
      } catch {
        if (lastRead === marker) lastRead = null;
      }
    }

    async function refresh() {
      if (!active()) return;
      if (refreshing) { retry = true; return; }
      refreshing = true;
      try {
        const rows = await loadThread(kind, id, null, !loaded);
        if (!active() || !rows) return;
        loaded = true;
        setFailedThread('');
        setLoadedThreadKey(threadKey);
        await markRead(rows.at(-1)?.id ?? 0);
      } catch {
        if (active()) {
          setFailedThread(threadKey);
          setLoadedThreadKey(threadKey);
        }
      } finally {
        refreshing = false;
        if (retry && active()) { retry = false; void refresh(); }
      }
    }

    void refresh();
    const channel = supabase.channel(`${kind}-${id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: `${kind}_messages`, filter }, ({ new: row }) => {
        if (!active()) return;
        const name = row.sender_id === user?.id ? user.name : senderNamesRef.current.get(row.sender_id);
        if (group && !name) { void refresh(); return; }
        preserveReadingPosition();
        setMessages(current => appendMessage(current, group ? { ...row, sender_name: name } : row));
        if (!loaded || refreshing) retry = true;
        else if (connected && row.sender_id !== user?.id) void markRead(row.id);
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: `${kind}_messages`, filter }, ({ new: row }) => {
        if (!active() || (!row.unsent_at && !row.revision)) return;
        const rows = preserveMessageChanges(threadKey, [row]);
        preserveReadingPosition();
        setMessages(current => current.some(item => item.id === row.id) ? mergeLatestMessages(current, rows) : current);
      });
    if (!group) channel.on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'sessions', filter: `id=eq.${id}` }, refresh);
    channel.subscribe(status => {
      connected = status === 'SUBSCRIBED';
      if (connected) void refresh();
    });
    const resume = () => { if (visible() && !refreshing) void refresh(); };
    // Realtime handles healthy connections. Poll only while reconnecting.
    const poll = window.setInterval(() => { if (!connected || !loaded) resume(); }, 12_000);
    window.addEventListener('focus', resume);
    document.addEventListener('visibilitychange', resume);
    return () => {
      cancelled = true;
      window.clearInterval(poll);
      window.removeEventListener('focus', resume);
      document.removeEventListener('visibilitychange', resume);
      supabase.removeChannel(channel);
    };
  }, [selectedId, selectedGroupId, peerSessionIds, retryThread]);

  useLayoutEffect(() => {
    const box = messagesRef.current;
    if (box && scrolledThreadRef.current !== threadKey) {
      box.scrollTop = box.scrollHeight;
      scrolledThreadRef.current = threadKey;
      preserveScrollRef.current = null;
      return;
    }
    if (box && preserveScrollRef.current) {
      const { mode, height, top } = preserveScrollRef.current;
      box.scrollTop = mode === 'prepend' ? top + box.scrollHeight - height : top;
      preserveScrollRef.current = null;
    } else if (box) box.scrollTop = box.scrollHeight;
  }, [messages, selectedId, selectedGroupId]);

  async function editMessage(message, body) {
    const key = threadKey;
    const collection = selectedGroupId ? 'groups' : 'sessions';
    const parent = selectedGroupId || message.session_id || selectedId;
    const { data } = await api.put(`/${collection}/${parent}/messages/${message.id}`, {
      body, revision: message.revision || 0,
    });
    const rows = preserveMessageChanges(key, [data]);
    if (activeThreadRef.current === key) {
      preserveReadingPosition();
      setMessages(current => mergeLatestMessages(current, rows));
    }
    if (selectedGroupId) refreshGroups();
    else refreshSessions();
  }

  async function unsendMessage(message) {
    const key = threadKey;
    const collection = selectedGroupId ? 'groups' : 'sessions';
    const parent = selectedGroupId || message.session_id || selectedId;
    if (!parent || unsendBusy.current || message.unsent_at || message.sender_id !== user?.id) return;
    unsendBusy.current = true;
    try {
      if (!(await confirm({ title: t('conversations.unsendConfirm'), description: t('conversations.unsendDescription'), confirmLabel: t('conversations.unsend') }))) return;
      if (key !== activeThreadRef.current) return;
      setUnsending(true);
      setError('');
      const { data } = await api.delete(`/${collection}/${parent}/messages/${message.id}`);
      preserveMessageChanges(key, [data]);
      if (key === activeThreadRef.current) {
        preserveReadingPosition();
        setMessages(current => mergeLatestMessages(current, [data]));
        requestAnimationFrame(() => composerRef.current?.focus());
      }
      (selectedGroupId ? loadGroups() : loadSessions()).catch(() => {});
    } catch (err) {
      if (key === activeThreadRef.current) setError(errorMessage(err, t, t('conversations.error')));
    } finally { unsendBusy.current = false; setUnsending(false); }
  }

  async function sendMessage(event) {
    event.preventDefault();
    const body = draft.trim();
    const key = threadKey;
    const sentDraft = draft;
    const endpoint = selectedGroupId ? `/groups/${selectedGroupId}/messages` : selectedId ? `/sessions/${selectedId}/messages` : null;
    if (!body || !endpoint || pendingSends.current.has(key)) return;
    pendingSends.current.add(key);
    const clientId = beginPendingMessage(window.sessionStorage, user?.id, key, body);
    setSendingThreads(items => ({ ...items, [key]: true }));
    setError('');
    try {
      const response = await api.post(endpoint, { body, client_id: clientId });
      finishPendingMessage(window.sessionStorage, user?.id, key, clientId);
      if (activeThreadRef.current === key) {
        preserveScrollRef.current = null;
        setMessages(items => appendMessage(items, response.data));
      }
      setDrafts(items => clearSentDraft(items, key, sentDraft));
      if (selectedId) refreshSessions();
      if (selectedGroupId) refreshGroups();
    } catch (requestError) {
      if (activeThreadRef.current === key) setError(errorMessage(requestError, t, t('conversations.error')));
    } finally {
      pendingSends.current.delete(key);
      setSendingThreads(items => { const next = { ...items }; delete next[key]; return next; });
    }
  }

  function refreshHistory() {
    preserveScrollRef.current = null;
    loadThread(selectedGroupId ? 'group' : 'session', selectedGroupId || selectedId).catch(() => {});
  }

  return {
    messages, messagesRef, threadKey, activeThreadRef, threadLoading, showThreadSkeleton,
    failedThread, retryHistory: () => setRetryThread(n => n + 1),
    loadOlderMessages, hasOlder, loadingOlder, refreshHistory, draft, sending,
    changeDraft: value => setDrafts(items => ({ ...items, [threadKey]: value })),
    sendMessage, editMessage, unsendMessage, unsending,
  };
}
