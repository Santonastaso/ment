import { memo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ListFilter, MessageCircle, UsersRound } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { useT } from '../../i18n/index.jsx';
import { cn } from '../../lib/utils.js';
import { sessionPath, groupPath } from '../../lib/conversationLinks.mjs';
import { CONVERSATION_FILTERS as FILTERS, visibleThreads, conversationState as rowState, conversationUnreadCount } from '../../lib/conversations.ts';
import { Avatar, AvatarFallback } from '../ui/avatar.jsx';
import { Button } from '../ui/button.jsx';
import { Skeleton } from '../ui/skeleton.jsx';
import { MobileDetail } from '../MobileDetail.jsx';
import { MobileNavigationButton } from '../MobileNavigation.jsx';
import { initials, otherPerson, stateLabel, sessionPreview } from './presentation.js';

export function InboxError({ onRetry }) {
  const { t } = useT();
  return <div className="inbox-load-error p-3 text-sm" role="alert">
    <p>{t('conversations.loadFailed')}</p>
    <Button type="button" variant="outline" onClick={onRetry}>{t('components.ics.retry')}</Button>
  </div>;
}

// Composer keystrokes do not change the inbox snapshot.
export default memo(function ConversationList({ threads, groups, filter, phone, selectedId, selectedGroupId, pageLoading, inboxFailed, onRetry }) {
  const { t, lang } = useT();
  const { user, unreadCounts } = useAuth();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [showMoreFilters, setShowMoreFilters] = useState(false);
  const filterTrigger = useRef(null);
  const visibleItems = visibleThreads(threads, groups, filter);
  const counts = Object.fromEntries(FILTERS.map(option => [
    option.key,
    threads.filter(({ state, session }) => option.match(state, session)).length + (option.groups ? groups.length : 0),
  ]));

  function selectThread(key, item) {
    if (item?.route_token) {
      navigate(key === 'session' ? sessionPath(item) : groupPath(item));
      return;
    }
    const next = new URLSearchParams(params);
    next.delete('session'); next.delete('group');
    next.set(key, String(item.id));
    setParams(next);
  }
  const primaryFilters = ['all', 'needs'];
  const visibleFilters = FILTERS.filter(option => phone
    ? ['all', primaryFilters.includes(filter) ? 'needs' : filter].includes(option.key)
    : primaryFilters.includes(option.key) || showMoreFilters || option.key === filter);
  function filterButton(option) {
    const count = counts[option.key];
    return <Button key={option.key} type="button" variant="ghost" size="sm" className="filter-control"
      aria-pressed={filter === option.key} onClick={() => { setParams({ filter: option.key }); if (phone) setShowMoreFilters(false); }}>
      {t(option.label)}<span className="conversation-filter-count">{count}</span>
    </Button>;
  }

  return (
    <aside className="conversation-list" aria-label={t('conversations.title')}>
      <header>
        <MobileNavigationButton />
        <div className="conversation-list-heading"><h1>{t('conversations.title')}</h1>{pageLoading ? <Skeleton className="h-5 w-8 rounded-full" /> : <span className="conversation-list-count">{counts.all}</span>}</div>
        {phone && !pageLoading && (threads.length > 0 || groups.length > 0) && <Button ref={filterTrigger} type="button" variant="ghost" size="icon" className="conversation-mobile-filter"
          aria-label={t('conversations.filter.more')} aria-haspopup="dialog" onClick={() => setShowMoreFilters(true)}><ListFilter aria-hidden="true" /></Button>}
      </header>
      <div className="conversation-list-content">
      {pageLoading ? (
        <div className="conversation-filters conversation-filters-skeleton" aria-hidden="true">
          {Array.from({ length: 3 }, (_, index) => <Skeleton key={index} className="h-10 rounded-full" />)}
        </div>
      ) : (threads.length > 0 || groups.length > 0) && (
        <div id="conversation-list-filters" className="conversation-filters" role="group" aria-label={t('conversations.filter.label')}>
          {visibleFilters.map(filterButton)}
          {!phone && <Button type="button" variant="ghost" size="sm" className="filter-control conversation-more-filter" aria-expanded={showMoreFilters} onClick={() => setShowMoreFilters(current => !current)}>
            {t(showMoreFilters ? 'conversations.filter.less' : 'conversations.filter.more')}
          </Button>}
        </div>
      )}
      {phone && <MobileDetail title={t('conversations.filter.label')} open={showMoreFilters} onOpenChange={setShowMoreFilters} finalFocus={filterTrigger}>
        <div className="mobile-filter-list">{FILTERS.map(filterButton)}</div>
      </MobileDetail>}
      <div id="conversation-list-chats" className="conversation-list-scroll" aria-busy={pageLoading}>
      {inboxFailed && <InboxError onRetry={onRetry} />}
      {pageLoading ? (
        <div className="conversation-list-skeleton" role="status" aria-label={t('common.loading')}>
          {Array.from({ length: 7 }, (_, index) => (
            <div key={index} className="conversation-list-skeleton-row">
              <Skeleton className="size-9 shrink-0 rounded-full" />
              <span className="conversation-list-skeleton-copy"><Skeleton className="h-3.5 w-2/3" /><Skeleton className="h-3 w-5/6" /></span>
              <Skeleton className="h-4 w-12 rounded-full" />
            </div>
          ))}
        </div>
      ) : threads.length === 0 && groups.length === 0 ? !inboxFailed && (
        <div className="conversation-empty">
          <MessageCircle />
          <strong>{t('conversations.emptyTitle')}</strong>
          <p>{t('conversations.emptyBody')}</p>
          <Link to="/explorer">{t('conversations.findPeople')}</Link>
        </div>
      ) : <>
        {visibleItems.map((item) => {
          if (item.kind === 'group') {
            const group = item.data;
            const unreadCount = unreadCounts.groupMessages[group.id] || 0;
            return (
              <button key={`group-${group.id}`} type="button" onClick={() => selectThread('group', group)} className={cn('conversation-list-item', group.id === selectedGroupId && 'is-active')}>
                <Avatar className="size-9"><AvatarFallback className="text-secondary-foreground"><UsersRound className="size-4" /></AvatarFallback></Avatar>
                <span className="min-w-0">
                  <span className="conversation-list-top"><strong>{group.name}</strong></span>
                  <small>{group.latest_message ? sessionPreview({ latest_message: group.latest_message }, t) : t('nav.groups')}</small>
                </span>
                {unreadCount > 0 && <span className="conversation-unread-badge" aria-label={t('conversations.unreadCount', { count: unreadCount })}>{unreadCount > 99 ? '99+' : unreadCount}</span>}
              </button>
            );
          }
          const session = item.data;
          const peer = otherPerson(session, user?.id);
          const { history: threadSessions, flow: rowFlow } = item.thread;
          const state = rowState(rowFlow.current);
          const reflectionSession = rowFlow.reflection;
          const unreadCount = conversationUnreadCount(threadSessions, unreadCounts.sessionMessages);
          return (
          <button key={session.id} type="button" onClick={() => selectThread('session', session)} className={cn('conversation-list-item', session.id === selectedId && 'is-active')}>
            <Avatar className="size-9"><AvatarFallback>{initials(peer?.name)}</AvatarFallback></Avatar>
            <span className="min-w-0">
              {/* Who, what state, when — the scannable line. */}
              <span className="conversation-list-top">
                <strong>{peer?.name}</strong>
                <em
                  className={`conversation-state ${reflectionSession ? 'is-reflection' : `is-${state}`}`}
                  data-testid={reflectionSession ? 'conversation-reflection-badge' : undefined}
                >
                  {reflectionSession
                    ? t('conversations.state.markComplete')
                    : stateLabel(rowFlow.current, state, t, lang)}
                </em>
              </span>
              <small>{sessionPreview(session, t)}</small>
            </span>
            {unreadCount > 0 && <span className="conversation-unread-badge" aria-label={t('conversations.unreadCount', { count: unreadCount })}>{unreadCount > 99 ? '99+' : unreadCount}</span>}
          </button>
        );
      })}
      {(filter === 'archived' || (!visibleItems.length && filter !== 'all')) && (
        <p className="conversation-list-empty">{filter === 'archived' ? t('conversations.archiveHelp') : t('conversations.filter.empty')}</p>
      )}
      </>}
      </div>
      </div>
    </aside>
  );
});
