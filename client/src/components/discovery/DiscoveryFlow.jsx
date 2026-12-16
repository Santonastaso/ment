import { useMeetingClock } from '../../lib/useMeetingClock.js';
import { errorMessage } from '../../lib/errors.mjs';
import { formatDay } from '../../lib/utils.js';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowUp, ArrowUpRight, Check, ChevronRight, Clock3, Pencil, RefreshCw, Search, Send, ThumbsDown, ThumbsUp, Trash2, UsersRound, X } from 'lucide-react';
import api from '../../api/index.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useT } from '../../i18n/index.jsx';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog.jsx';
import { Button, ButtonLink } from '../ui/button.jsx';
import { Skeleton } from '../ui/skeleton.jsx';
import { MobileDetail } from '../MobileDetail.jsx';
import { MobileNavigationButton, usePhoneLayout } from '../MobileNavigation.jsx';
import DirectoryFilter from '../DirectoryFilter.jsx';
import { CONVERSATION_FILTERS, indexConversations, requestText, resumableSearch, isExpired } from '../../lib/conversations.ts';
import { sessionPath } from '../../lib/conversationLinks.mjs';
import { homeCopy } from '../demo/homeCopy.js';
import { avatarTint } from '../../lib/avatarTint.js';

import { COPY, PROGRESS_WORDS, text } from './copy.js';
import MatchCard from './MatchCard.jsx';
import NextConversation from './NextConversation.jsx';
import { initials } from '../conversations/presentation.js';

const pause = ms => new Promise(resolve => window.setTimeout(resolve, ms));

function requestErrorMessage(error, copy) {
  const code = error.response?.data?.error;
  if (code === 'ai_not_configured') return copy.aiMissing;
  if (code === 'ai_rate_limited' || code === 'ai_temporarily_unavailable' || code === 'ai_provider_unreachable') return copy.aiBusy;
  if (code === 'ai_provider_auth_failed' || code === 'ai_model_not_found') return copy.aiAdmin;
  return copy.error;
}


// The model answers in light markdown. Render **bold** and *italic* as real
// emphasis instead of printing the asterisks; everything else stays literal.
function renderInline(value) {
  const source = String(value ?? '');
  const nodes = [];
  const pattern = /\*\*([^*]+)\*\*|\*([^*\n]+)\*/g;
  let cursor = 0;
  let match = pattern.exec(source);
  let index = 0;
  while (match) {
    if (match.index > cursor) nodes.push(source.slice(cursor, match.index));
    nodes.push(match[1]
      ? <strong key={`b${index}`}>{match[1]}</strong>
      : <em key={`i${index}`}>{match[2]}</em>);
    cursor = match.index + match[0].length;
    index += 1;
    match = pattern.exec(source);
  }
  if (cursor < source.length) nodes.push(source.slice(cursor));
  return nodes.length ? nodes : source;
}

function visibleTurns(storedTurns) {
  let previousUserMessage = '';
  return (Array.isArray(storedTurns) ? storedTurns : []).map(turn => {
    if (turn?.role !== 'user') return turn;
    const content = String(turn.content || '');
    const legacyPrefix = previousUserMessage ? `${previousUserMessage}\nAdditional detail: ` : '';
    const visibleContent = legacyPrefix && content.startsWith(legacyPrefix)
      ? content.slice(legacyPrefix.length)
      : content;
    previousUserMessage = content;
    return { ...turn, content: visibleContent };
  });
}

// A title for the invite: the expertise the person was matched on, else their
// field, and only as a last resort the words that were searched.
function suggestedTitle(match, query) {
  const topic = String(match?.expertise?.[0] || match?.person?.department || query || '').trim();
  return (topic.charAt(0).toUpperCase() + topic.slice(1)).slice(0, 120);
}

export default function DiscoveryFlow() {
  const phone = usePhoneLayout();
  const [mobilePanel, setMobilePanel] = useState(null);
  const [examplesOpen, setExamplesOpen] = useState(false);
  const historyTrigger = useRef(null);
  const connectionsTrigger = useRef(null);
  const { user } = useAuth();
  const { lang, t } = useT();
  const copy = COPY[lang] || COPY.en;
  const intentCopy = homeCopy(lang);
  const [stage, setStage] = useState('ask');
  const [query, setQuery] = useState('');
  const [submittedQuery, setSubmittedQuery] = useState('');
  const [turns, setTurns] = useState([]);
  const [matches, setMatches] = useState([]);
  const [selected, setSelected] = useState(null);
  // Live stages of the current search, and the student's reason for the chosen person.
  const [progress, setProgress] = useState([]);
  const [motivation, setMotivation] = useState('');
  // Which real line is showing, and how many working words since it.
  const [progressTick, setProgressTick] = useState({ line: 0, filler: 0 });
  const progressSeed = useRef(0);
  const [draftVariant, setDraftVariant] = useState(0);
  const [draft, setDraft] = useState('');
  // The invite's own title, shown and editable on the draft card. It starts
  // from what the conversation would be about, not from the search text.
  const [requestTitle, setRequestTitle] = useState('');
  const [requestIntent, setRequestIntent] = useState('one_off');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [failedSearch, setFailedSearch] = useState(null);
  const [searchAnnouncement, setSearchAnnouncement] = useState('');
  const matching = useRef(null);
  const retryButton = useRef(null);
  const restoreRetryFocus = useRef(false);
  const [connections, setConnections] = useState([]);
  const [historyReady, setHistoryReady] = useState(false);
  const clock = useMeetingClock(connections);
  const [connectionsFailed, setConnectionsFailed] = useState(false);
  const [retryConnections, setRetryConnections] = useState(0);
  const [connectionsReady, setConnectionsReady] = useState(false);
  const [connectionCategory, setConnectionCategory] = useState(null);
  const [sessionId, setSessionId] = useState(null);
  const [threadId, setThreadId] = useState(null);
  const [history, setHistory] = useState([]);
  const [resumeThread, setResumeThread] = useState(null);
  const [historyError, setHistoryError] = useState('');
  const [historyLoadError, setHistoryLoadError] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyCursor, setHistoryCursor] = useState(null);
  const historyVersion = useRef(0);
  const historyBusy = useRef(false);
  const [deleting, setDeleting] = useState(false);
  const deleteBusy = useRef(false);
  const [reopening, setReopening] = useState(false);
  const [deleteTargetId, setDeleteTargetId] = useState(null);
  const [matchFeedback, setMatchFeedback] = useState(null);
  const [sentSessionToken, setSentSessionToken] = useState('');
  // Where a request reopened from history stands now (declined, completed...).
  const [sentStatus, setSentStatus] = useState('');
  // A search is linked to the first request sent from it. Later requests
  // from the same conversation are sent on their own, not refused.
  const [linkedThread, setLinkedThread] = useState(null);
  const threadEndRef = useRef(null);
  const composerInputRef = useRef(null);
  // A request whose answer never arrived may already be saved, so it is
  // retried exactly as sent and cannot be edited meanwhile.
  const [pendingRequest, setPendingRequest] = useState(null);
  const flowVersion = useRef(0);
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const resumedFromUrl = useRef(null);
  // Earlier result sets stay reachable: each can be reopened in place.
  const [openEarlier, setOpenEarlier] = useState(() => new Set());
  const toggleEarlier = (key) => setOpenEarlier((current) => {
    const next = new Set(current);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });

  // Opening a profile from the results leaves a way back: the conversation is
  // written into the home URL first, so both the profile's "Back to chat"
  // button and the browser's own back button reopen it as it was.
  const profileHref = (personId) => `/profile/${personId}?from=chat${threadId ? `&thread=${encodeURIComponent(threadId)}` : ''}`;
  function viewProfile(personId) {
    if (threadId) navigate(`/?thread=${encodeURIComponent(threadId)}`, { replace: true });
    navigate(profileHref(personId));
  }

  useEffect(() => {
    if (!location.state?.resetDiscovery) return;
    reset();
    navigate('/', { replace: true, state: null });
  }, [location.key, location.state, navigate]);

  useLayoutEffect(() => {
    const input = composerInputRef.current;
    if (!input) return;
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 120)}px`;
  }, [query, stage]);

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
      if (!append) setResumeThread(rows.find(resumableSearch) || null);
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

  useEffect(() => { if (stage !== 'ask') threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [stage, selected, turns.length]);
  useEffect(() => {
    setHistory([]); setHistoryCursor(null); setHistoryReady(false);
    if (user?.id) refreshHistory();
    return () => { historyVersion.current += 1; historyBusy.current = false; };
  }, [user?.id]);
  useEffect(() => {
    const requested = searchParams.get('thread');
    if (!user?.id || !requested || requested === threadId || resumedFromUrl.current === requested) return;
    resumedFromUrl.current = requested;
    resumeSearch(requested);
  }, [user?.id, searchParams]);
  useEffect(() => {
    if (!user?.id || stage !== 'ask') return;
    let cancelled = false;
    let sequence = 0;
    function refresh() {
      const request = ++sequence;
      api.get('/sessions')
        .then(({ data }) => {
          if (cancelled || request !== sequence) return;
          setConnections(data || []);
          setConnectionsFailed(false);
        })
        .catch(() => { if (!cancelled && request === sequence) setConnectionsFailed(true); })
        .finally(() => { if (!cancelled && request === sequence) setConnectionsReady(true); });
    }
    refresh();
    window.addEventListener('focus', refresh);
    return () => { cancelled = true; window.removeEventListener('focus', refresh); };
  }, [stage, user?.id, retryConnections]);

  // A retry is the same logical turn, not a second message in the transcript.
  // Keep the token across attempts so the server can recover a lost reply.
  async function findMatches(nextQuery, activeThreadId = threadId, retry = null) {
    const version = flowVersion.current;
    const message = nextQuery.trim();
    if (!message || matching.current) return;
    const turnId = retry?.turnId || crypto.randomUUID();
    matching.current = turnId;
    setFailedSearch(retry);
    setSearchAnnouncement('');
    if (!retry) {
      setTurns(current => [...current, { role: 'user', content: message, at: new Date().toISOString() }]);
    }
    setError(''); setStage('matching'); setMatchFeedback(null); setProgress([]); setProgressTick({ line: 0, filler: 0 }); progressSeed.current = Math.floor(Math.random() * 997);
    setSelected(null); setDraft('');
    try {
      const onProgress = event => { if (version === flowVersion.current) setProgress(current => [...current, event]); };
      const [{ data }] = await Promise.all([api.post('/discovery/matches', { query: message, thread_id: activeThreadId, client_turn_id: turnId }, { onProgress }), pause(350)]);
      if (version !== flowVersion.current) return;
      restoreRetryFocus.current = Boolean(retry && document.activeElement === retryButton.current);
      setFailedSearch(null);
      if (retry) setSearchAnnouncement(copy.searchRecovered);
      setThreadId(data.thread_id || activeThreadId);
      refreshHistory().catch(() => {});
      const nextMatches = (data.matches || []).map((person) => ({ person, expertise: person.expertise || [], background: person.background || '', reasons: person.reasons || [] }));
      setMatches(nextMatches);
      if (data.clarification) {
        setTurns(current => [...current, { role: 'assistant', kind: 'clarification', content: data.clarification, suggestions: Array.isArray(data.suggestions) ? data.suggestions : [], at: new Date().toISOString() }]);
        setStage('clarify');
      } else {
        setSubmittedQuery(requestText(data.resolved_request, message));
        setTurns(current => [...current, {
          role: 'assistant',
          kind: nextMatches.length ? 'matches' : 'no_match',
          // The server now writes the whole sentence around the results, sized
          // to how many people came back; older replies fall back to the copy.
          framed: Boolean(data.message),
          content: nextMatches.length
            ? (data.message || (data.nearest && data.no_match_reason ? data.no_match_reason : 'matches_ready'))
            : (data.no_match_reason || copy.noMatches),
          matches: Array.isArray(data.matches) ? data.matches : [],
          at: new Date().toISOString(),
        }]);
        setStage(nextMatches.length ? 'choose' : 'empty');
      }
    } catch (requestError) {
      if (version === flowVersion.current) {
        const reason = requestErrorMessage(requestError, copy);
        const actionable = reason !== copy.aiMissing && reason !== copy.aiAdmin;
        setFailedSearch({ turnId, query: message, threadId: activeThreadId, reason, actionable });
        setSearchAnnouncement(reason);
        setStage('clarify');
      }
    } finally {
      if (matching.current === turnId) matching.current = null;
    }
  }

  useEffect(() => {
    if (failedSearch || !restoreRetryFocus.current) return;
    restoreRetryFocus.current = false;
    composerInputRef.current?.focus({ preventScroll: true });
  }, [failedSearch]);

  function submit(event) {
    event?.preventDefault();
    if (matching.current) return;
    const nextQuery = query.trim();
    if (!nextQuery) return;
    setQuery('');
    findMatches(nextQuery);
  }

  // Choosing someone first asks why them: a reason in the student's own words
  // is what keeps the message from reading like a template.
  function choose(match) {
    setPendingRequest(null);
    setSelected(match); setDraftVariant(0); setRequestTitle(suggestedTitle(match, submittedQuery));
    setMotivation(''); setError(''); setStage('motivate');
  }

  async function writeDraft(why) {
    const version = flowVersion.current;
    const match = selected;
    if (!match) return;
    setStage('drafting'); setError('');
    try {
      const { data } = await api.post('/discovery/draft', { query: submittedQuery, person_id: match.person.id, variant: 0, thread_id: threadId, ...(why ? { motivation: why } : {}) });
      if (version !== flowVersion.current) return;
      setThreadId(data.thread_id || threadId); setDraft(data.draft || ''); setStage('reachout');
      refreshHistory().catch(() => {});
    } catch (requestError) {
      if (version !== flowVersion.current) return;
      setStage('choose'); setError(requestErrorMessage(requestError, copy));
    }
  }

  async function regenerate() {
    const variant = draftVariant === 0 ? 1 : 0;
    setDraftVariant(variant); setSending(true); setError('');
    try {
      const { data } = await api.post('/discovery/draft', { query: submittedQuery, person_id: selected.person.id, variant, thread_id: threadId, ...(motivation.trim() ? { motivation: motivation.trim() } : {}) });
      setThreadId(data.thread_id || threadId);
      setDraft(data.draft || '');
    } catch (requestError) { setError(requestErrorMessage(requestError, copy)); }
    finally { setSending(false); }
  }

  async function sendRequest() {
    if (!selected || !draft.trim() || !requestTitle.trim() || sending) return;
    setSending(true); setError('');
    try {
      const payload = pendingRequest || { mentor_id: selected.person.id, title: requestTitle.trim().slice(0, 120), pre_session_question: submittedQuery, message: draft.trim(), duration_minutes: 60, follow_up_intent: requestIntent, idempotency_key: crypto.randomUUID(), ...(threadId && threadId !== linkedThread ? { thread_id: threadId } : {}) };
      setPendingRequest(payload);
      const response = await api.post('/sessions', payload);
      setPendingRequest(null);
      setSessionId(response.data.id);
      setSentSessionToken(response.data.route_token || '');
      setSentStatus('');
      if (payload.thread_id) setLinkedThread(payload.thread_id);
      setStage('sent');
      refreshHistory().catch(() => {});
    } catch (requestError) {
      // Only a refusal (4xx) is known to have saved nothing, so only then may
      // the request be edited. Every failure carries a response, a dropped
      // connection included, so the status is what tells them apart.
      const status = requestError.response?.status;
      if (status >= 400 && status < 500) setPendingRequest(null);
      // The search already has its request (an earlier send whose answer was lost): the next try goes without it.
      if (requestError.response?.data?.error === 'thread_already_linked') setLinkedThread(threadId);
      setError(errorMessage(requestError, t, copy.error));
    }
    finally { setSending(false); }
  }

  async function saveMatchFeedback(helpful) {
    if (!threadId) return;
    setMatchFeedback(helpful);
    try {
      await api.post('/discovery/feedback', { thread_id: threadId, helpful });
    } catch {
      setMatchFeedback(null);
    }
  }

  async function resumeSearch(id) {
    const version = ++flowVersion.current;
    matching.current = null;
    setFailedSearch(null);
    setSearchAnnouncement('');
    setReopening(true);
    setHistoryError('');
    setError('');
    try {
      const { data } = await api.get(`/discovery/threads/${id}`);
      if (version !== flowVersion.current) return;
      const lastAssistant = [...(data.turns || [])].reverse().find(turn => turn?.role === 'assistant');
      const lastUser = [...(data.turns || [])].reverse().find(turn => turn?.role === 'user');
      if (!lastUser?.content) throw new Error('empty_search');
      if (!lastAssistant) {
        setThreadId(id);
        setSubmittedQuery(lastUser.content);
        await findMatches(lastUser.content, id);
        return;
      }
      // A search records the request it produced. Nothing is inferred from
      // who else the user has a request with, and a request that has since
      // been declined or completed is still the one this search sent.
      if (data.session_id && lastAssistant.kind === 'draft' && lastAssistant.person) {
        const { data: sessions } = await api.get('/sessions');
        if (version !== flowVersion.current) return;
        const sentSession = (sessions || []).find(session => session.id === data.session_id);
        if (sentSession) {
          setTurns(visibleTurns(data.turns));
          setLinkedThread(id);
          setSentStatus(isExpired(sentSession) ? 'expired' : sentSession.status);
          setSelected({ person: lastAssistant.person, expertise: lastAssistant.person.expertise || [], background: lastAssistant.person.background || '', reasons: lastAssistant.person.reasons || [] });
          // What was sent, which the user may have reworded after it was drafted.
          setDraft(sentSession.outbound_message || lastAssistant.content || '');
          setRequestTitle(sentSession.title || '');
          setSubmittedQuery(requestText(lastAssistant.search_request, lastUser.content));
          setSessionId(sentSession.id);
          setSentSessionToken(sentSession.route_token || '');
          setThreadId(id);
          setStage('sent');
          return;
        }
      }
      await api.put(`/discovery/threads/${id}`, { archived: false });
      if (version !== flowVersion.current) return;
      setTurns(visibleTurns(data.turns));
      setLinkedThread(data.session_id ? id : null);
      setThreadId(id);
      setSubmittedQuery(requestText(lastAssistant.search_request, lastUser.content));
      setQuery(''); setMatches([]); setSelected(null); setDraft('');
      if (lastAssistant.kind === 'matches' && Array.isArray(lastAssistant.matches)) {
        setMatches(lastAssistant.matches.map(person => ({ person, expertise: person.expertise || [], background: person.background || '', reasons: person.reasons || [] })));
        setStage('choose');
      } else if ((lastAssistant.kind === 'clarification' || lastAssistant.kind === 'chat')) {
        setStage('clarify');
      } else if (lastAssistant.kind === 'no_match') {
        setStage('empty');
      } else if (lastAssistant.kind === 'draft' && lastAssistant.person) {
        const person = lastAssistant.person;
        setSelected({ person, expertise: person.expertise || [], background: person.background || '', reasons: person.reasons || [] });
        setDraft(lastAssistant.content || '');
        setRequestTitle(suggestedTitle({ person, expertise: person.expertise || [] }, requestText(lastAssistant.search_request, lastUser.content)));
        setStage('reachout');
      }
    } catch {
      if (version === flowVersion.current) {
        resumedFromUrl.current = null;
        setHistoryError(copy.error);
      }
    } finally {
      if (version === flowVersion.current) setReopening(false);
    }
  }

  async function deleteSearch() {
    const id = deleteTargetId;
    if (!id || deleteBusy.current) return;
    deleteBusy.current = true; setDeleting(true); setHistoryError('');
    try {
      await api.delete(`/discovery/threads/${id}`);
      setHistory(items => items.filter(item => item.id !== id));
      if (resumeThread?.id === id) setResumeThread(null);
      if (threadId === id) reset(false);
      setDeleteTargetId(null);
    } catch {
      setHistoryError(copy.error);
    } finally {
      deleteBusy.current = false; setDeleting(false);
    }
  }

  async function reset(archive = true) {
    if (searchParams.get('thread')) { resumedFromUrl.current = null; setSearchParams({}, { replace: true }); }
    flowVersion.current += 1;
    matching.current = null;
    restoreRetryFocus.current = false;
    setFailedSearch(null);
    setSearchAnnouncement('');
    const currentThread = threadId;
    setReopening(false);
    setConnectionCategory(null);
    setStage('ask'); setQuery(''); setSubmittedQuery(''); setTurns([]); setMatches([]); setSelected(null); setDraft(''); setRequestTitle(''); setRequestIntent('one_off'); setSending(false); setError(''); setSessionId(null); setSentSessionToken(''); setSentStatus(''); setThreadId(null); setMatchFeedback(null); setPendingRequest(null);
    if (archive && currentThread) api.put(`/discovery/threads/${currentThread}`, { archived: true }).then(() => refreshHistory()).catch(() => {});
  }

  // What the search is doing right now: one line per real stage, phrased a
  // little differently each search, then working words while it continues.
  const progressWords = PROGRESS_WORDS[lang] || PROGRESS_WORDS.en;
  const pickWord = (list, index) => list[(progressSeed.current + index * 7) % list.length];
  const progressLines = progress.flatMap((event, index) => {
    if (event.stage === 'considering') {
      return (event.people || []).filter(person => person.first && person.reason)
        .map(person => text(copy, 'progressConsidering', { name: person.first, reason: person.reason.replace(/^./, c => c.toLocaleLowerCase()).replace(/\.$/, '') }));
    }
    if (event.stage === 'candidates' && !event.count) return [];
    const options = progressWords[event.stage];
    return options ? [pickWord(options, index).replace('{count}', event.count ?? '')] : [];
  });

  // Every two seconds the line changes: the next real step if there is one,
  // otherwise another working word.
  useEffect(() => {
    if (stage !== 'matching' || !progressLines.length) return undefined;
    const timer = setTimeout(() => setProgressTick(tick => (tick.line < progressLines.length - 1
      ? { line: tick.line + 1, filler: 0 } : { line: tick.line, filler: tick.filler + 1 })), 2000);
    return () => clearTimeout(timer);
  }, [stage, progressTick, progressLines.length]);
  const progressNow = progressTick.filler > 0
    ? pickWord(progressWords.filler, progressTick.line * 3 + progressTick.filler)
    : progressLines[Math.min(progressTick.line, progressLines.length - 1)];

  function composer({ showAiNote = false, home = false } = {}) {
    return <><form className={home ? "discovery-composer discovery-home-composer" : "discovery-composer"} onSubmit={submit}><textarea data-control-radius-exempt ref={composerInputRef} value={query} enterKeyHint="send" onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} maxLength={2000} rows={1} placeholder={copy.placeholder} aria-label={copy.placeholder} disabled={(stage === 'matching' && !failedSearch) || stage === 'drafting' || sending} /><Button size="icon" type="submit" className="send-spark" data-control-radius-exempt={home ? "" : undefined} disabled={!query.trim() || stage === 'matching' || stage === 'drafting' || sending} aria-label={t('conversations.send')}><ArrowUp /></Button></form>
      {/* AI Act Art. 50: people are told they are talking to an AI. */}
      {showAiNote && <p className="discovery-ai-note" data-testid="discovery-ai-note">{copy.aiNote}</p>}</>;
  }

  const firstName = user?.name?.split(' ')[0] || '';
  const connectionFilters = CONVERSATION_FILTERS.filter(option => ['needs', 'waiting', 'scheduled', 'past'].includes(option.key));
  // A peer can have several requests. Keep Home aligned with Messages by
  // showing and counting the single representative thread for that peer.
  const connectionStates = useMemo(() => indexConversations(connections, user?.id).threads, [connections, user?.id, clock]);
  const selectedConnectionFilter = connectionFilters.find(option => option.key === connectionCategory);
  const connectionsByCategory = Object.fromEntries(connectionFilters.map(option => [
    option.key,
    connectionStates.filter(({ session, state }) => option.match(state, session)).map(({ session }) => session),
  ]));
  const visibleConnections = connectionsByCategory[connectionCategory] || [];
  const needsCount = connectionsByCategory.needs.length;
  const isConversation = stage !== 'ask';
  // The opening question names the thread, so the header says which search you are in.
  const threadTitle = turns.find(turn => turn.role === 'user')?.content || submittedQuery || copy.placeholder;

  // The draft is persisted as a turn so a reload can restore it, but the
  // reach-out panel below already renders it in an editable field — leaving it
  // in the transcript too prints the same letter twice. Drop it here, and
  // collapse any bubble that exactly repeats the one before it.
  const earlierIds = useMemo(() => {
    const resultTurns = turns.filter(turn => turn.role === 'assistant' && turn.kind === 'matches' && Array.isArray(turn.matches));
    return new Set(resultTurns.slice(0, -1).flatMap(turn => turn.matches.map(person => person?.id)).filter(Boolean));
  }, [turns]);
  const renderedTurns = useMemo(() => {
    const out = [];
    for (const turn of turns) {
      if (turn.role === 'assistant' && turn.kind === 'draft') continue;
      const previous = out[out.length - 1];
      if (previous && previous.role === turn.role && previous.content === turn.content) continue;
      out.push(turn);
    }
    return out;
  }, [turns]);
  const historyContent = (
    <div className="discovery-history-list" aria-label={copy.recentSearches}>
      {history.map(item => {
        const title = [...(item.turns || [])].reverse().find(turn => turn?.role === 'user')?.content || requestText(item.title);
        const date = item.created_at ? new Date(item.created_at) : null;
        const dateLabel = date && !Number.isNaN(date.getTime()) ? formatDay(date, lang) : '';
        return (
          <div className="discovery-history-row" key={item.id}>
            <button type="button" className="discovery-history-open" disabled={reopening || deleting}
              onClick={() => { setMobilePanel(null); resumeSearch(item.id); }} aria-label={`${copy.resume}: ${title}`} title={title}>
              <Clock3 className="discovery-history-row-icon" aria-hidden="true" />
              <span className="discovery-history-copy">
                <span className="discovery-history-title">{title}</span>
                <span className="discovery-history-meta">
                  {dateLabel && <><time dateTime={item.created_at}>{dateLabel}</time><span aria-hidden="true">·</span></>}
                  <span>{item.archived ? copy.archivedSearch : copy.activeSearch}</span>
                </span>
              </span>
            </button>
            <Button type="button" variant="ghost" size="icon-lg" className="discovery-history-delete" disabled={reopening || deleting}
              aria-label={`${copy.deleteSearch}: ${title}`} title={copy.deleteSearch}
              onClick={() => { setHistoryError(''); setDeleteTargetId(item.id); }}><Trash2 aria-hidden="true" /></Button>
          </div>
        );
      })}
      {historyLoadError && <p className="discovery-history-notice" role="alert">{copy.historyLoadError}</p>}
      {(historyCursor || historyLoadError) && <Button className="discovery-history-more" variant="ghost"
        disabled={historyLoading} onClick={() => refreshHistory(Boolean(historyCursor))}>
        {historyLoading ? t('common.loading') : historyLoadError ? copy.retryHistory : copy.loadMore}
      </Button>}
    </div>
  );
  const connectionsContent = (
              <div className="discovery-connections">
                <div className="discovery-connection-bubbles" role="group" aria-label={copy.snapshot}>
                  {connectionFilters.map(option => {
                    const active = option.key === connectionCategory;
                    const count = connectionsByCategory[option.key].length;
                    return <Button
                      key={option.key}
                      id={`connection-category-${option.key}`}
                      type="button"
                      variant="ghost"
                      className="discovery-connection-bubble"
                      aria-label={`${t(option.label)} ${count}`}
                      aria-expanded={active}
                      aria-controls={active ? 'discovery-connection-chats' : undefined}
                      onClick={() => setConnectionCategory(current => current === option.key ? null : option.key)}
                    ><strong>{count}</strong><span>{t(option.label)}</span></Button>;
                  })}
                </div>
                {selectedConnectionFilter && <div id="discovery-connection-chats" className="discovery-connection-panel discovery-reveal" role="region" aria-labelledby={`connection-category-${connectionCategory}`}>
                  <div className="discovery-connection-panel-header">
                    <h2>{t(selectedConnectionFilter.label)}</h2>
                    <Button type="button" variant="ghost" size="icon-sm" aria-label={t('common.close')} onClick={() => setConnectionCategory(null)}><X aria-hidden="true" /></Button>
                  </div>
                  {visibleConnections.length === 0 ? <p className="discovery-connection-empty">{t('conversations.filter.empty')}</p> : <div className="discovery-connection-cards">
                    {visibleConnections.map(session => {
                      const peer = session.mentor_id === user?.id ? session.mentee : session.mentor;
                      const href = session.route_token ? sessionPath(session) : `/conversations?filter=${connectionCategory}&session=${session.id}`;
                      return <Link key={session.id} className="discovery-connection-card" to={href} aria-label={`${copy.openChat}: ${peer?.name || ''}`}>
                        <span className="discovery-avatar" aria-hidden="true" style={{ backgroundColor: avatarTint(peer?.name) }}>{initials(peer?.name)}</span>
                        <span><strong>{peer?.name}</strong><small>{requestText(session.title, t('conversations.requestTitle'))}</small></span>
                        <ArrowUpRight aria-hidden="true" />
                      </Link>;
                    })}
                  </div>}
                  <ButtonLink to={`/conversations?filter=${connectionCategory}`} size="sm" variant="ghost" className="mt-2">
                    {copy.viewAll}
                  </ButtonLink>
                </div>}
              </div>
  );
  function closeMobilePanel() {
    setMobilePanel(null);
    setConnectionCategory(null);
  }

  return <section className={`discovery-flow ${isConversation ? 'is-conversation' : ''}`} aria-label="Ment discovery">{stage === 'ask' && <div className="discovery-page-title"><MobileNavigationButton /><span>{t('nav.home')}</span></div>}<div className="discovery-thread">
    {stage === 'ask' && (
      <div className="discovery-ask-block">
        <div className="discovery-search-hero">
          {firstName && <p className="discovery-home-salutation">{copy.greeting.replace('{name}', firstName)}</p>}
          <h1 className="discovery-greeting-scene">{copy.searchHeading}</h1>
          {composer({ home: true })}
          <div className="discovery-example-picker">
            <button type="button" className="discovery-example-trigger" aria-expanded={examplesOpen} aria-controls="discovery-example-options" onClick={() => setExamplesOpen(open => !open)}>{copy.exampleLabel}<ChevronRight aria-hidden="true" /></button>
            <div id="discovery-example-options" className="discovery-example-panel" data-open={examplesOpen} aria-hidden={!examplesOpen} inert={!examplesOpen}>
              <div className="discovery-examples">{copy.examples.map(example => <button type="button" key={example} className="discovery-suggestion" onClick={() => { setExamplesOpen(false); findMatches(example); }}>{example}</button>)}</div>
            </div>
          </div>
        </div>
        {connectionsReady && !connectionsFailed && (
          <NextConversation threads={connectionStates} viewerId={user?.id} />
        )}
        <div className="discovery-home-row">
        {connectionsFailed && <div role="alert" className="text-sm">
          <p>{t('conversations.loadFailed')}</p>
          <Button type="button" variant="outline" onClick={() => {
            setConnectionsFailed(false);
            setConnectionsReady(false);
            setRetryConnections(n => n + 1);
          }}>{t('components.ics.retry')}</Button>
        </div>}
        {(!historyReady || !connectionsReady) ? (
          <div className="discovery-meta-row discovery-home-skeleton" role="status" aria-label={t('common.loading')}>
            <div className="discovery-recent-row"><Skeleton className="size-[var(--connection-control-size)] rounded-full" /></div>
            <div className="discovery-connections"><div className="discovery-connection-bubbles">
              {connectionFilters.map(option => <Skeleton key={option.key} className="size-[var(--connection-control-size)] rounded-full" />)}
            </div></div>
          </div>
        ) : phone ? (
          <div className="discovery-mobile-links">
            {(history.length > 0 || historyCursor || historyLoadError) && <Button ref={historyTrigger} type="button" variant="ghost"
              aria-haspopup="dialog" onClick={() => setMobilePanel('history')}><Clock3 aria-hidden="true" /><span>{copy.history}</span></Button>}
            {connections.length > 0 && <Button ref={connectionsTrigger} type="button" variant="ghost"
              aria-haspopup="dialog" onClick={() => setMobilePanel('connections')}>
              <UsersRound aria-hidden="true" />
              <span className="discovery-mobile-connections-label">
                {copy.snapshot}
                {needsCount > 0 && <small>{t('conversations.filter.needsYou')}: {needsCount}</small>}
              </span>
            </Button>}
            <MobileDetail open={mobilePanel === 'history'} onOpenChange={open => { if (!open) closeMobilePanel(); }} finalFocus={historyTrigger} title={copy.history}>
              {historyContent}
            </MobileDetail>
            <MobileDetail open={mobilePanel === 'connections'} onOpenChange={open => { if (!open) closeMobilePanel(); }} finalFocus={connectionsTrigger} title={copy.snapshot}>
              {connectionsContent}
            </MobileDetail>
          </div>
        ) : (history.length > 0 || historyCursor || historyLoadError || connections.length > 0) && (
          <div className="discovery-meta-row">
            {(history.length > 0 || historyCursor || historyLoadError) && (
              <div className="discovery-recent-row">
                <details className="discovery-history">
                  <summary><span className="discovery-history-mark"><Clock3 aria-hidden="true" /></span><span>{copy.history}</span></summary>
                  {historyContent}
                </details>
              </div>
            )}
            {connections.length > 0 && (
              connectionsContent
            )}
          </div>
        )}
        </div>
        <p className="discovery-ai-footer" data-testid="discovery-ai-note">{copy.aiNote}</p>
        {historyError && <p role="alert">{historyError}</p>}
        {error && <p className="discovery-error" role="alert">{error}</p>}
      </div>
    )}
    {isConversation && <div className="discovery-conversation"><div className="discovery-conversation-toolbar"><MobileNavigationButton /><span className="discovery-thread-title"><strong>{threadTitle}</strong></span><Button type="button" variant="ghost" size="sm" onClick={reset} disabled={sending}><Pencil />{copy.newChat}</Button></div><div className="discovery-header-fade" aria-hidden="true" /><div className="discovery-chat-transcript">{renderedTurns.map((turn, index) => {
      if (turn.role === 'user') return <div className="discovery-chat-turn is-user" key={`${turn.at || index}-${index}`}><div className="discovery-user-bubble">{turn.content}</div></div>;
      if (turn.role !== 'assistant') return null;
      const response = turn.kind === 'matches'
        ? (turn.framed ? turn.content
          : turn.content === 'matches_ready'
            ? `${copy.chooseLead} ${copy.chooseBold}`
            : `${turn.content} ${copy.nearestLead}`)
        : turn.content;
      // One agent mark per run of assistant turns.
      const continues = renderedTurns[index - 1]?.role === 'assistant';
      return <div className={`discovery-chat-turn is-assistant ${turn.kind === 'error' ? 'is-error' : ''}`} key={`${turn.at || index}-${index}`}>{continues ? <span className="discovery-agent-mark-spacer" aria-hidden="true" /> : <span className="discovery-agent-mark" aria-label="Ment">M</span>}<div className="discovery-assistant-stack"><p className="discovery-assistant-bubble">{renderInline(response)}</p>{(() => {
        const people = turn.kind === 'matches' && Array.isArray(turn.matches) ? turn.matches : [];
        const latestResults = renderedTurns.map(entry => entry.kind === 'matches').lastIndexOf(true);
        if (!people.length || (index === latestResults && stage === 'choose')) return null;
        const key = `${turn.at || index}`;
        const open = openEarlier.has(key);
        const label = open ? copy.hideEarlier : (people.length === 1 ? copy.showEarlierOne : copy.showEarlier.replace('{count}', people.length));
        return <div className="discovery-earlier">
          <button type="button" className="discovery-earlier-toggle" aria-expanded={open} onClick={() => toggleEarlier(key)}>{label}</button>
          {open && <div className="discovery-match-grid" role="radiogroup" aria-label={label}>{people.map(person => {
            const match = { person, expertise: person.expertise || [], background: person.background || '', reasons: person.reasons || [] };
            return <MatchCard key={person.id} match={match} profileHref={profileHref} onViewProfile={viewProfile} selected={selected?.person.id === person.id} onSelect={choose} copy={copy} />;
          })}</div>}
        </div>;
      })()}{index === renderedTurns.length - 1 && stage === 'clarify' && Array.isArray(turn.suggestions) && turn.suggestions.length > 0 && <div className="discovery-suggestions" role="group">{turn.suggestions.map(choice => choice.href
          ? <Link key={choice.label} className="discovery-suggestion is-link" to={choice.href}>{choice.label}</Link>
          : <button type="button" key={choice.label} className="discovery-suggestion" disabled={sending} onClick={() => findMatches(choice.message)}>{choice.label}</button>)}</div>}</div></div>;
    })}</div>
    <span className="sr-only" role="status">{searchAnnouncement}</span>
    {failedSearch && <div className="discovery-chat-turn is-assistant is-error">
      <span className="discovery-agent-mark" aria-hidden="true">M</span>
      <div className="discovery-assistant-stack">
        <p className="discovery-assistant-bubble">{stage === 'matching' ? copy.retryingSearch : failedSearch.reason}</p>
        {failedSearch.actionable && <div className="mt-2">
          <Button ref={retryButton} type="button" size="sm" variant="outline" aria-disabled={stage === 'matching'}
            className="min-h-11 aria-disabled:opacity-60"
            onClick={() => { if (!matching.current) void findMatches(failedSearch.query, failedSearch.threadId, failedSearch); }}>
            {copy.retrySearch}
          </Button>
        </div>}
      </div>
    </div>}
    {stage === 'matching' && progressNow ? (
      <div className="discovery-chat-turn is-assistant is-working" role="status" aria-live="polite">
        <span className="discovery-agent-mark" aria-label="Ment">M</span>
        <p className="discovery-assistant-bubble" data-testid="discovery-progress"><span key={progressNow} className="discovery-progress-line">{progressNow}</span><span className="discovery-typing" aria-hidden="true"><i /><i /><i /></span></p>
      </div>
    ) : ((stage === 'matching' && !failedSearch) || stage === 'drafting') && <div className="discovery-chat-turn is-assistant is-working" role="status" aria-live="polite"><span className="discovery-agent-mark" aria-label="Ment">M</span><p className="discovery-assistant-bubble">{stage === 'matching' ? copy.finding : copy.drafting}<span className="discovery-typing" aria-hidden="true"><i /><i /><i /></span></p></div>}
    {stage === 'motivate' && selected && (
      <div className="discovery-reachout discovery-reveal" data-testid="discovery-motivate">
        <div className="discovery-assistant-message">
          <span className="discovery-agent-mark" aria-hidden="true">M</span>
          <div className="discovery-message-body">
            <p>{text(copy, 'motivateQuestion', { name: selected.person.name.split(' ')[0] })}</p>
            <div className="discovery-to-row">
              <span className="discovery-avatar size-10" style={{ backgroundColor: avatarTint(selected.person.name) }}>{initials(selected.person.name)}</span>
              <span>
                <span className="discovery-micro">{copy.to}</span>
                <strong>{selected.person.name}</strong>
                <small>{[selected.person.job_title || selected.person.current_role, selected.person.department].filter(Boolean).join(' · ')}</small>
              </span>
            </div>
            <form className="discovery-draft is-motivate" onSubmit={event => { event.preventDefault(); if (motivation.trim().length >= 10) writeDraft(motivation.trim()); }}>
              <span className="discovery-draft-title"><span>{copy.motivateLabel}</span></span>
              <textarea data-control-radius-exempt autoFocus value={motivation} maxLength={500} onChange={event => setMotivation(event.target.value)} placeholder={copy.motivatePlaceholder} aria-label={copy.motivateLabel} data-testid="discovery-motivation" />
              <p className="discovery-ai-note is-draft">{copy.motivateHelp}</p>
              <div className="discovery-actions">
                <Button type="button" variant="link" onClick={() => setStage('choose')}><ArrowLeft />{copy.back}</Button>
                <div className="discovery-action-controls">
                  <Button type="button" variant="ghost" onClick={() => writeDraft('')} data-testid="discovery-motivation-skip">{copy.motivateSkip}</Button>
                  <Button type="submit" disabled={motivation.trim().length < 10} data-testid="discovery-motivation-write"><Pencil />{copy.motivateWrite}</Button>
                </div>
              </div>
            </form>
          </div>
        </div>
      </div>
    )}
    {stage === 'choose' && <div className="discovery-reveal"><div className="discovery-match-grid" role="radiogroup" aria-label="Choose a person">{matches.map((match, index) => <MatchCard key={match.person.id} match={match} seenBefore={earlierIds.has(match.person.id)} profileHref={profileHref} onViewProfile={viewProfile} selected={selected?.person.id === match.person.id} onSelect={choose} copy={copy} style={{ animationDelay: `${Math.min(index, 6) * 65}ms` }} />)}</div><div className="discovery-result-actions" role="group" aria-label={copy.useful}>
      <button type="button" className="discovery-result-icon" aria-label={`${copy.useful} ${copy.yes}`} title={copy.yes} aria-pressed={matchFeedback === true} onClick={() => saveMatchFeedback(true)}><ThumbsUp /></button>
      <button type="button" className="discovery-result-icon" aria-label={`${copy.useful} ${copy.no}`} title={copy.no} aria-pressed={matchFeedback === false} onClick={() => saveMatchFeedback(false)}><ThumbsDown /></button>
      <span className="discovery-result-separator" aria-hidden="true" />
      <button type="button" className="discovery-result-icon" aria-label={copy.different} title={copy.different} onClick={() => findMatches(submittedQuery)}><RefreshCw /></button>
      <Link to={`/explorer?mode=directory&q=${encodeURIComponent(submittedQuery)}`} className="discovery-result-icon" aria-label={copy.browse} title={copy.browse}><Search /></Link>
      {matchFeedback !== null && <span className="sr-only" role="status">{copy.feedbackSaved}</span>}
    </div></div>}
    {stage === 'empty' && <div className="discovery-empty"><button type="button" className="quiet-link" onClick={reset}>{copy.retry}</button></div>}
    {(stage === 'reachout' || stage === 'sent') && selected && (
      <div className="discovery-reachout discovery-reveal">
        <div className="discovery-assistant-message">
          <span className="discovery-agent-mark" aria-hidden="true">M</span>
          <div className="discovery-message-body">
            <p>{copy.intro}</p>
            <div className="discovery-to-row">
              <span className="discovery-avatar size-10" style={{ backgroundColor: avatarTint(selected.person.name) }}>{initials(selected.person.name)}</span>
              <span>
                <span className="discovery-micro">{copy.to}</span>
                <strong>{selected.person.name}</strong>
                <small>{[selected.person.job_title || selected.person.current_role, selected.person.department].filter(Boolean).join(' · ')}</small>
              </span>
            </div>
            <div className={`discovery-draft ${stage === 'sent' ? 'is-sent' : ''}`}>
              <span className="discovery-draft-tag">{copy.suggested}</span>
              <label className="discovery-draft-title">
                <span>{t('components.sessionRequest.requestTitle')}</span>
                <input type="text" data-control-radius-exempt value={requestTitle} maxLength={120} onChange={event => setRequestTitle(event.target.value)} disabled={stage === 'sent' || sending || !!pendingRequest} />
              </label>
              <textarea data-control-radius-exempt value={draft} onChange={event => setDraft(event.target.value)} disabled={stage === 'sent' || sending || !!pendingRequest} aria-label={copy.suggested} />
              {stage !== 'sent' && <p className="discovery-ai-note is-draft" data-testid="discovery-draft-ai-note">{copy.draftNote}</p>}
            </div>
            {stage === 'reachout' ? (
              <div className="discovery-actions">
                <Button type="button" variant="link" onClick={() => setStage('choose')}><ArrowLeft />{copy.back}</Button>
                <div className="discovery-action-controls">
                  <div className="discovery-intent-select">
                    <DirectoryFilter label={intentCopy.intent} value={requestIntent} onChange={setRequestIntent} disabled={sending || !!pendingRequest} options={[{ value: 'one_off', label: intentCopy.oneOff }, { value: 'ongoing', label: intentCopy.ongoing }]} renderValue={requestIntent === 'ongoing' ? intentCopy.ongoing : intentCopy.oneOff} />
                  </div>
                  <Button type="button" variant="ghost" onClick={regenerate} disabled={sending || !!pendingRequest}><RefreshCw />{copy.regenerate}</Button>
                  <Button type="button" onClick={sendRequest} disabled={sending || !draft.trim() || !requestTitle.trim()}>{sending ? <RefreshCw className="animate-spin" /> : <Send />}{copy.send}</Button>
                </div>
              </div>
            ) : (
              <>
                <div className="discovery-confirmation"><Check /><div><strong>{text(copy, 'sent', { name: selected.person.name.split(' ')[0] })}</strong><p>{sentStatus && sentStatus !== 'pending' ? t(`conversations.status.${sentStatus}`) : copy.sentSubline}</p></div></div>
                {sessionId && <ButtonLink className="mt-4" to={sessionPath({ id: sessionId, route_token: sentSessionToken })}>{copy.openChat}</ButtonLink>}
                <Button type="button" variant="ghost" onClick={reset}>{copy.again}</Button>
              </>
            )}
            {error && <p className="discovery-error" role="alert">{error}</p>}
          </div>
        </div>
      </div>
    )}
    <div ref={threadEndRef} /></div>}
  </div>{isConversation && <div className="discovery-composer-dock">{composer({ showAiNote: true })}</div>}
  <Dialog open={deleteTargetId !== null} onOpenChange={(open) => { if (!open && !deleting) setDeleteTargetId(null); }}>
    <DialogContent>
      <DialogHeader><DialogTitle>{copy.deleteSearch}</DialogTitle><DialogDescription>{copy.confirmDeleteSearch}</DialogDescription></DialogHeader>
      {historyError && <p role="alert" className="text-sm text-destructive">{historyError}</p>}
      <DialogFooter><Button variant="outline" disabled={deleting} onClick={() => setDeleteTargetId(null)}>{copy.cancel}</Button><Button disabled={deleting} onClick={deleteSearch}>{copy.deleteSearch}</Button></DialogFooter>
    </DialogContent>
  </Dialog></section>;
}
