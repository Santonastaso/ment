import { clearPendingMessages } from '../lib/pendingMessage.mjs';
import React, { createContext, useCallback, useContext, useEffect, useState, useMemo } from 'react';
import { supabase } from '../lib/supabase.js';

const AuthContext = createContext(null);

async function loadProfile(userId) {
    // After migration 0012 the `profiles` table-level SELECT is restricted
    // to a column allowlist (it excludes `shadow_role_response`). Use the
    // security-definer `my_profile()` RPC so we still get every column on
    // our own row.
    const { data, error } = await supabase.rpc('my_profile');
    if (error) throw error;
    if (!data) return null;
    if (data.id !== userId) throw new Error('profile_mismatch');

    // Alias job_title -> current_role for legacy components.
    return { ...data, current_role: data.job_title };
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [profileError, setProfileError] = useState(false);
  // Number of scheduled-but-not-yet-acknowledged sessions where the viewer is
  // the mentee. Surfaced as a badge in the sidebar and used by the dashboard
  // to decide whether to render the AcceptanceModal.
  const [pendingAcceptanceCount, setPendingAcceptanceCount] = useState(0);
  const [unreadCounts, setUnreadCounts] = useState({ sessions: 0, groups: 0, sessionMessages: {}, groupMessages: {} });

  useEffect(() => {
    let mounted = true;
    let lastUserId = null;
    let initialized = false;
    let requestId = 0;

    async function hydrate(s) {
      if (!mounted) return;
      setSession(s);
      const uid = s?.user?.id ?? null;
      // Same user as last call: nothing to refetch. The original call still
      // owns the loading flag — never clear it from a dedupe path.
      if (uid === lastUserId && initialized) return;
      if (uid !== lastUserId) {
        // Never render the previous member's profile while a new identity is
        // being loaded, including when that load fails.
        setProfile(null);
        setProfileError(false);
        setLoading(true);
      }
      lastUserId = uid;
      const currentRequest = ++requestId;
      try {
        const next = uid ? await loadProfile(uid) : null;
        if (mounted && currentRequest === requestId) {
          setProfile(next);
          setProfileError(false);
        }
      } catch {
        if (mounted && currentRequest === requestId) {
          lastUserId = null;
          setProfile(null);
          setProfileError(true);
        }
      } finally {
        if (mounted && currentRequest === requestId) {
          initialized = true;
          setLoading(false);
        }
      }
    }

    supabase.auth.getSession().then(({ data: { session: s } }) => hydrate(s)).catch(() => {
      if (mounted) { setProfileError(true); setLoading(false); }
    });
    // Keep the auth callback synchronous. Supabase invokes it while holding
    // its auth lock; profile hydration uses the same client and must run after
    // the callback returns.
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === 'SIGNED_OUT' || (lastUserId && s?.user?.id !== lastUserId)) clearPendingMessages();
      void hydrate(s);
    });

    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  // Realtime: keep `profile` fresh when must_change_password / pending_checkin
  // change (e.g. weekly cron flips the flag).
  useEffect(() => {
    if (!session?.user?.id) return;
    const ch = supabase
      .channel(`profile:${session.user.id}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'profiles', filter: `id=eq.${session.user.id}` },
        (payload) => setProfile((p) => (p?.id === session.user.id ? { ...p, ...payload.new, current_role: payload.new.job_title ?? p.current_role } : p))
      )
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [session?.user?.id]);

  async function signIn(email, password) {
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    });
    if (error) throw error;
  }

  async function signOut() {
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
  }

  async function refreshProfile() {
    setLoading(true);
    try {
      const current = (await supabase.auth.getSession()).data.session;
      if (!current?.user?.id) {
        setProfileError(false);
        return;
      }
      setSession(current);
      setProfile(await loadProfile(current.user.id));
      setProfileError(false);
    } catch {
      setProfile(null);
      setProfileError(true);
    } finally {
      setLoading(false);
    }
  }

  function updateProfileLocal(partial) {
    setProfile((p) => (p ? { ...p, ...partial } : p));
  }

  async function refreshPendingAcceptances() {
    if (!session?.user?.id) {
      setPendingAcceptanceCount(0);
      return [];
    }
    try {
      const { data, error } = await supabase.rpc('pending_acceptances');
      if (error) throw error;
      const rows = data || [];
      setPendingAcceptanceCount(rows.length);
      return rows;
    } catch {
      return [];
    }
  }

  // Serialize badge requests per account. A change during a fetch needs one fresh snapshot.
  const refreshUnreadCounts = useMemo(() => {
    let pending;
    let dirty = false;
    return () => {
      if (!session?.user?.id) {
        setUnreadCounts({ sessions: 0, groups: 0, sessionMessages: {}, groupMessages: {} });
        return Promise.resolve();
      }
      if (pending) { dirty = true; return pending; }
      pending = (async () => {
        do {
          dirty = false;
          try {
            const { data, error } = await supabase.rpc('my_unread_message_counts');
            if (!error && data && !dirty) setUnreadCounts(current => ({
              groupRequests: current.groupRequests,
              sessions: data.sessions || 0, groups: data.groups || 0,
              sessionMessages: data.session_unread || {}, groupMessages: data.group_unread || {},
            }));
          } catch { /* Keep the last known counts while offline. */ }
        } while (dirty);
      })().finally(() => { pending = null; });
      return pending;
    };
  }, [session?.user?.id]);

  // Row security shows a join request to its sender and to the group's owner,
  // so the pending ones that are not mine are the ones I must answer.
  const refreshGroupRequests = useCallback(async () => {
    const { count, error } = await supabase.from('group_join_requests').select('group_id', { count: 'exact', head: true })
      .eq('status', 'pending').gt('expires_at', new Date().toISOString()).neq('user_id', session.user.id);
    if (!error) setUnreadCounts(current => ({ ...current, groupRequests: count || 0 }));
  }, [session?.user?.id]);

  // Refresh on login + every time the active session id changes
  useEffect(() => {
    if (session?.user?.id) refreshPendingAcceptances();
    else setPendingAcceptanceCount(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.user?.id]);

  useEffect(() => {
    if (!session?.user?.id) { setUnreadCounts({ sessions: 0, groups: 0, sessionMessages: {}, groupMessages: {} }); return undefined; }
    const refreshAll = () => { refreshUnreadCounts(); refreshGroupRequests().catch(() => {}); };
    const channel = supabase.channel(`unread-messages:${session.user.id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'session_messages' }, refreshUnreadCounts)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'session_messages' }, ({ new: row }) => { if (row.unsent_at) refreshUnreadCounts(); })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'group_messages' }, refreshUnreadCounts)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'group_messages' }, ({ new: row }) => { if (row.unsent_at) refreshUnreadCounts(); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'group_join_requests' }, refreshAll)
      // Subscribing is both the first load and every reconnection.
      .subscribe(status => { if (status === 'SUBSCRIBED') refreshAll(); });
    refreshAll();
    window.addEventListener('focus', refreshAll);
    return () => {
      window.removeEventListener('focus', refreshAll);
      supabase.removeChannel(channel);
    };
  }, [session?.user?.id, refreshUnreadCounts, refreshGroupRequests]);

  return (
    <AuthContext.Provider
      value={{
        session,
        user: profile, // app-level "user" = our profile row, mirrors legacy shape
        loading,
        profileError,
        signIn,
        signOut,
        // Keep legacy names so existing components don't all need renaming.
        logout: signOut,
        updateUser: updateProfileLocal,
        refreshProfile,
        pendingAcceptanceCount,
        refreshPendingAcceptances,
        unreadCounts,
        refreshUnreadCounts,
        refreshGroupRequests,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
