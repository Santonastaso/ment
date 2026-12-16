import { useCallback, useEffect, useRef, useState } from 'react';
import api from '../../api/index.js';
import { supabase } from '../../lib/supabase.js';

// A send, its realtime echo and the activity timestamp change describe the same
// inbox update. Keep the transcript instant and batch only the list refresh.
function useInboxList(path) {
  const [rows, setRows] = useState([]);
  const [failed, setFailed] = useState(false);
  const version = useRef(0);
  const timer = useRef(null);

  const load = useCallback(async () => {
    clearTimeout(timer.current);
    timer.current = null;
    const request = ++version.current;
    try {
      const data = (await api.get(path)).data ?? [];
      const next = path === '/groups' ? data.filter(group => group.joined) : data;
      if (request === version.current) {
        setRows(next);
        setFailed(false);
      }
      return next;
    } catch (error) {
      if (request === version.current) setFailed(true);
      throw error;
    }
  }, [path]);

  const refresh = useCallback(() => {
    if (timer.current !== null) return;
    timer.current = setTimeout(() => {
      // load owns the retry banner, including for background failures.
      load().catch(() => {});
    }, 150);
  }, [load]);

  useEffect(() => {
    window.addEventListener('focus', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      clearTimeout(timer.current);
      timer.current = null;
      version.current++;
    };
  }, [refresh]);
  return { rows, setRows, failed, load, refresh };
}

export function useInboxData() {
  const sessions = useInboxList('/sessions');
  const groups = useInboxList('/groups');
  const refreshSessions = sessions.refresh;
  const refreshGroups = groups.refresh;
  useEffect(() => {
    const channel = supabase.channel('conversation-session-list')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'sessions' }, refreshSessions)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'session_messages' }, refreshSessions)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'session_messages' }, ({ new: row }) => {
        if (row.unsent_at || row.revision) refreshSessions();
      })
      .subscribe();
    const groupChannel = supabase.channel('conversation-group-list')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'groups' }, refreshGroups)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'group_members' }, refreshGroups)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'group_messages' }, refreshGroups)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'group_messages' }, ({ new: row }) => {
        if (row.unsent_at || row.revision) refreshGroups();
      })
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
      supabase.removeChannel(groupChannel);
    };
  }, [refreshSessions, refreshGroups]);

  return {
    sessions: sessions.rows, setSessions: sessions.setRows, loadSessions: sessions.load, refreshSessions,
    groups: groups.rows, loadGroups: groups.load, refreshGroups,
    inboxFailed: sessions.failed || groups.failed,
  };
}
