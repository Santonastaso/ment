import { useEffect, useRef, useState } from 'react';
import api from '../../api/index.js';

export function useDiscoveryHistory(userId) {
  const [historyReady, setHistoryReady] = useState(false);
  const [history, setHistory] = useState([]);
  const [historyLoadError, setHistoryLoadError] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyCursor, setHistoryCursor] = useState(null);
  const historyVersion = useRef(0);
  const historyBusy = useRef(false);
  async function refreshHistory(append = false) {
    if (append && (historyBusy.current || !historyCursor)) return;
    const version = append ? historyVersion.current : ++historyVersion.current;
    historyBusy.current = true;
    setHistoryLoading(true);
    try {
      const page = await api.get(`/discovery/threads?limit=8${append ? `&cursor=${encodeURIComponent(historyCursor)}` : ''}`);
      if (version !== historyVersion.current) return;
      setHistoryLoadError(false);
      const rows = page.data || [];
      setHistory(current => append
        ? [...current, ...rows.filter(row => !current.some(item => item.id === row.id))]
        : rows);
      setHistoryCursor(page.nextCursor || null);
    } catch {
      if (version === historyVersion.current) setHistoryLoadError(true);
    } finally {
      if (version === historyVersion.current) {
        historyBusy.current = false;
        setHistoryLoading(false);
        setHistoryReady(true);
      }
    }
  }
  useEffect(() => {
    setHistory([]); setHistoryCursor(null); setHistoryReady(false);
    if (userId) refreshHistory();
    return () => { historyVersion.current += 1; historyBusy.current = false; };
  }, [userId]);

  function removeFromHistory(id) {
    setHistory(items => items.filter(item => item.id !== id));
  }

  return { history, historyReady, historyLoadError, historyLoading, historyCursor, refreshHistory, removeFromHistory };
}
