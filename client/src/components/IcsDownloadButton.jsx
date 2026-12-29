import React, { useEffect, useState } from 'react';
import { CalendarDays, Download, ExternalLink } from 'lucide-react';
import { invokeUserFunction } from '../api/index.js';
import { buildSessionIcs, downloadIcs, meetingLink } from '../lib/ics.js';
import { useT } from '../i18n/index.jsx';
import { Button } from './ui/button.jsx';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog.jsx';


// supabase-js surfaces a non-2xx edge response as a FunctionsHttpError whose
// body hangs off `context`, not `data` — so the specific reason was being
// swallowed and every failure read as "Could not connect the calendar".
async function providerErrorCode(error) {
  let code = error?.message;
  const response = error?.context;
  if (response?.json) {
    try { code = (await response.clone().json())?.error || code; } catch { /* non-JSON body */ }
  }
  return code;
}

function providerErrorMessage(code, t) {
  if (code === 'calendar_provider_not_configured' || code === 'calendar_not_configured') {
    return t('components.ics.notConfigured');
  }
  if (code === 'calendar_not_connected' || code === 'calendar_reconnect_required') return t('components.ics.reconnect');
  if (code === 'calendar_creation_in_progress') return t('components.ics.pending');
  if (code === 'calendar_event_owner_only') return t('components.ics.ownerOnly');
  return t('components.ics.connectFailed');
}

export default function IcsDownloadButton({ session, defaultOpen, onCreated }) {
  const { t, lang } = useT();
  const sessionId = session.id;
  const peer = session.isMentor ? session.mentee : session.mentor;
  const [open, setOpen] = useState(defaultOpen);
  const [connections, setConnections] = useState([]);
  const [providers, setProviders] = useState(null);
  const [loading, setLoading] = useState('');
  const [sharing, setSharing] = useState(null);
  const [created, setCreated] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const join = meetingLink(created?.join_url || session.meeting_url);
  const eventLink = meetingLink(created?.html_url);

  useEffect(() => {
    if (!open || created) return;
    let cancelled = false;
    setProviders(null);
    setError('');
    invokeUserFunction('calendar-provider', { action: 'status', session_id: sessionId })
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error || !Array.isArray(data?.providers)) throw new Error();
        setConnections(data.connections || []);
        setSharing(data.sharing || null);
        setProviders(data.providers);
        if (data.event) setCreated(data.event);
      })
      .catch(() => { if (!cancelled) setError(t('components.ics.connectFailed')); });
    return () => { cancelled = true; };
  }, [open, created, sessionId, attempt, t]);

  async function changeSharing(allow) {
    if (loading) return;
    setLoading('sharing');
    setError('');
    try {
      const { data, error } = await invokeUserFunction('calendar-provider', {
        action: 'set_sharing', session_id: sessionId, allow,
      });
      if (error || (!data?.sharing && !data?.event)) throw new Error();
      setSharing(data.sharing);
      if (data.event) setCreated(data.event);
    } catch { setError(t('components.ics.connectFailed')); }
    finally { setLoading(''); }
  }

  async function submit(provider, connected) {
    if (loading) return;
    setLoading(provider); setError('');
    try {
      const action = connected ? 'create_event' : 'authorization_url';
      const { data, error } = await invokeUserFunction('calendar-provider', { action, provider, session_id: sessionId });
      if (error || data?.error) throw error || new Error(data.error);
      if (!connected) {
        window.location.assign(data.url);
        return;
      }
      setCreated(data);
      onCreated(data);
    } catch (requestError) {
      const code = await providerErrorCode(requestError);
      if (['calendar_not_connected', 'calendar_reconnect_required'].includes(code)) {
        setConnections(items => items.filter(item => item.provider !== provider));
      }
      if (code === 'calendar_permission_required') { setAttempt(n => n + 1); return; }
      if (code === 'calendar_creation_in_progress') setProviders(null);
      setError(providerErrorMessage(code, t));
    } finally { setLoading(''); }
  }

  function download() {
    try {
      const summary = t('components.ics.summary', { name: peer?.name || t('components.match.unknown') });
      const slug = (peer?.name || 'ment').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      downloadIcs(`chat-with-${slug || 'ment'}.ics`, buildSessionIcs({ ...session, meeting_url: join }, session.mentor, session.mentee, { summary }));
      setOpen(false);
    } catch { setError(t('components.ics.downloadFailed')); }
  }

  return <>
    <Button type="button" size="sm" variant={join ? 'outline' : 'default'} onClick={() => setOpen(true)}>
      <CalendarDays aria-hidden="true" />{t('components.ics.addToCalendar')}
    </Button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="calendar-options">
        <DialogHeader>
          <DialogTitle>{t('components.ics.summary', { name: peer?.name || t('components.match.unknown') })}</DialogTitle>
          <DialogDescription>
            {new Date(session.scheduled_at).toLocaleString(lang, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' })} · {session.duration_minutes || 60} min
          </DialogDescription>
        </DialogHeader>
        {created ? <p role="status" className="calendar-confirmed">{t(created.reused ? 'components.ics.existing' : 'components.ics.ready')}</p>
          : providers === null ? !error && <p role="status">{t('common.loading')}</p>
          : <p className="text-sm text-muted-foreground">{t(!providers.length ? 'components.ics.noProvider' : sharing?.mine && sharing.peer ? 'components.ics.chooseMethod' : 'components.ics.privacy')}</p>}
        {!created && !!providers?.length && <>
          {sharing?.mine && !sharing.peer && <>
            <p role="status" className="text-sm">{t('components.ics.waiting')}</p>
            <Button disabled={!!loading} onClick={() => setAttempt(n => n + 1)}>{t('admin.common.refresh')}</Button>
          </>}
          <Button type="button" disabled={!!loading} variant={sharing?.mine ? 'outline' : 'default'}
            onClick={() => changeSharing(!sharing?.mine)}>
            {t(sharing?.mine ? 'components.ics.revoke' : 'components.ics.allow')}
          </Button>
        </>}
        {!created && sharing?.mine && sharing.peer && providers?.map(provider => {
          const account = connections.find(item => item.provider === provider);
          return <Button key={provider} type="button" variant={account ? 'default' : 'outline'} disabled={!!loading}
            onClick={() => submit(provider, !!account)}>
            <CalendarDays aria-hidden="true" /><span>{loading === provider ? t('common.loading') : t(`components.ics.${account ? 'add' : 'connect'}.${provider}`)}
            {account?.provider_email && <small>{account.provider_email}</small>}</span>
          </Button>;
        })}
        {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
        {error && !providers && <Button onClick={() => setAttempt(n => n + 1)}>{t('components.ics.retry')}</Button>}
        {eventLink && <a href={eventLink} target="_blank" rel="noreferrer"><ExternalLink aria-hidden="true" />{t('components.ics.openEvent')}</a>}
        {join && <a href={join} target="_blank" rel="noreferrer"><ExternalLink aria-hidden="true" />{t('components.ics.join')}</a>}
        <Button type="button" variant="outline" disabled={!!loading} onClick={download}><Download aria-hidden="true" />{t('components.ics.download')}</Button>
      </DialogContent>
    </Dialog>
  </>;
}
