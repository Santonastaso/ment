import { useEffect, useReducer, useState } from 'react';
import TesterPersonas from './TesterPersonas.jsx';
import api from '../api/index.js';
import { supabase } from '../lib/supabase.js';
import { isExpired, needsMeetingReflection } from '../lib/conversations.mjs';
import { formatDayTime } from '../lib/utils.js';
import { sessionPath } from '../lib/conversationLinks.mjs';
import { initialTesterJourney, testerJourneyReducer, testerJourneyStage } from '../lib/testerJourney.mjs';
import { Button, ButtonLink } from './ui/button.jsx';

const peers = new Map([
  ['29ca4fa4-fa60-4693-b100-1910efd45f09', '04c047eb-aa6c-43f4-bc54-c18e84e2f88e'],
  ['04c047eb-aa6c-43f4-bc54-c18e84e2f88e', '29ca4fa4-fa60-4693-b100-1910efd45f09'],
  ['26ec7b71-b3eb-4be4-98be-eb6ff51ab9f3', '29ca4fa4-fa60-4693-b100-1910efd45f09'],
]);

const personaTesters = new Map([
  ['29ca4fa4-fa60-4693-b100-1910efd45f09', 'Francesco'],
  ['04c047eb-aa6c-43f4-bc54-c18e84e2f88e', 'Pietro'],
]);

const copy = {
  en: {
    title: 'Test a meeting end to end', live: 'Live test with your partner', solo: 'Practice the full process alone',
    soloNote: 'Practice stays on this page. No real request, message or meeting changes.',
    ready: 'Send a request to your test partner to begin.', received: 'A request needs your answer. Open the chat to accept or decline.',
    sent: 'Your request is waiting for your partner. You can message them or withdraw it.',
    agree: 'The request was accepted. Agree on a date in chat, then set the time.',
    set: 'Your meeting is scheduled. Add it to your calendar or agree on a new time.',
    reflect: 'The meeting time has passed. Open the chat to save your private reflection.',
    waiting: 'Your reflection is saved. Your partner can complete theirs independently.',
    complete: 'Both reflections are complete. You can follow up in chat or request another meeting.',
    refresh: 'Refresh status', refreshing: 'Refreshing…', refreshed: 'Partner status updated.', chat: 'Open meeting chat', request: 'Send a request', group: 'Test a group',
    error: 'Could not load the test meeting. Refresh to try again.',
    stages: ['Request', 'Response', 'Date', 'Meeting', 'Reflection', 'Follow up'],
    actor: { request: 'You · requester', response: 'Partner · recipient', propose: 'You · requester', confirm: 'Partner · recipient', scheduled: 'Both people', reflect: 'You · requester', other: 'Partner · recipient', followup: 'You · requester', declined: 'Partner · recipient', done: 'Both people' },
    subject: 'What do you need help with?', message: 'Your request message', sendPractice: 'Send practice request',
    acceptPractice: 'Accept request', declinePractice: 'Decline request', declinedPractice: 'The request was declined. You can try again.',
    datePractice: 'Suggest a date and time', proposePractice: 'Send time proposal', confirmPractice: 'Partner agrees in chat; set time', changePractice: 'Suggest another time',
    meetingPractice: 'Time set after agreement', heldPractice: 'Simulate that the meeting happened',
    reflectionPractice: 'Your private reflection', savePractice: 'Save your reflection', otherPractice: 'Your reflection is saved. The other person still needs to finish.', finishOther: 'Complete partner reflection',
    followupPractice: 'Send a follow-up message', sendFollowup: 'Send follow-up',
    done: 'Both reflections are complete and your follow-up was sent. No real data changed.', again: 'Start again',
    requestSummary: 'Request: {subject}', timeSummary: 'Proposed time: {time}',
    emailTitle: 'See both sides of meeting emails', emailHelp: 'Send the real email templates to your notification address as labelled test previews. No partner receives these previews.',
    emailEvent: 'Email event', emailSend: 'Send previews', emailSending: 'Sending…', emailSent: '{count} preview email(s) sent to {email}.',
    emailError: 'Could not send the preview. Try again.', emailBlocked: 'Set a deliverable notification address in Profile → Availability first.', emailRate: 'Preview limit reached. Try again in an hour.',
    emailScenarios: { request: 'Request received · recipient', accepted: 'Request accepted · requester', declined: 'Request declined · requester', withdrawn: 'Request withdrawn · recipient', scheduled: 'Meeting time set · both', rescheduled: 'Time changed · both', cancelled: 'Meeting cancelled · both', message: 'New message · both', reminder: 'Meeting reminder · both' },
  },
  fr: {
    title: 'Tester une rencontre de bout en bout', live: 'Test réel avec votre partenaire', solo: 'S’entraîner seul',
    soloNote: 'Cet exercice reste sur cette page. Aucune vraie demande, aucun message ni rencontre ne change.',
    ready: 'Envoyez une demande à votre partenaire de test.', received: 'Une demande attend votre réponse. Ouvrez la conversation pour accepter ou refuser.',
    sent: 'Votre demande attend votre partenaire. Vous pouvez lui écrire ou retirer la demande.',
    agree: 'La demande est acceptée. Convenez d’une date dans la conversation, puis définissez l’heure.',
    set: 'La rencontre est prévue. Ajoutez-la au calendrier ou convenez d’un autre horaire.',
    reflect: 'L’heure de la rencontre est passée. Ouvrez la conversation pour rédiger votre bilan privé.',
    waiting: 'Votre bilan est enregistré. Votre partenaire peut terminer le sien séparément.',
    complete: 'Les deux bilans sont terminés. Poursuivez la conversation ou demandez une autre rencontre.',
    refresh: 'Actualiser le statut', refreshing: 'Actualisation…', refreshed: 'Statut du partenaire actualisé.', chat: 'Ouvrir la conversation', request: 'Envoyer une demande', group: 'Tester un groupe',
    error: 'Impossible de charger la rencontre de test. Actualisez pour réessayer.',
    stages: ['Demande', 'Réponse', 'Date', 'Rencontre', 'Bilan', 'Suivi'],
    actor: { request: 'Vous · demandeur', response: 'Partenaire · destinataire', propose: 'Vous · demandeur', confirm: 'Partenaire · destinataire', scheduled: 'Les deux personnes', reflect: 'Vous · demandeur', other: 'Partenaire · destinataire', followup: 'Vous · demandeur', declined: 'Partenaire · destinataire', done: 'Les deux personnes' },
    subject: 'De quelle aide avez-vous besoin ?', message: 'Votre message de demande', sendPractice: 'Envoyer une demande fictive',
    acceptPractice: 'Accepter la demande', declinePractice: 'Refuser la demande', declinedPractice: 'La demande a été refusée. Vous pouvez réessayer.',
    datePractice: 'Proposer une date et une heure', proposePractice: 'Envoyer la proposition', confirmPractice: 'Le partenaire accepte dans la conversation ; fixer l’heure', changePractice: 'Proposer un autre horaire',
    meetingPractice: 'Horaire fixé après accord', heldPractice: 'Simuler que la rencontre a eu lieu',
    reflectionPractice: 'Votre bilan privé', savePractice: 'Enregistrer le bilan', otherPractice: 'Votre bilan est enregistré. L’autre personne doit terminer le sien.', finishOther: 'Terminer le bilan du partenaire',
    followupPractice: 'Envoyer un message de suivi', sendFollowup: 'Envoyer le suivi',
    done: 'Les deux bilans sont terminés et le suivi est envoyé. Aucune vraie donnée n’a changé.', again: 'Recommencer',
    requestSummary: 'Demande : {subject}', timeSummary: 'Date proposée : {time}',
    emailTitle: 'Voir les e-mails des deux participants', emailHelp: 'Recevez les vrais modèles sous forme de prévisualisations identifiées. Votre partenaire ne les reçoit pas.',
    emailEvent: 'Événement', emailSend: 'Envoyer les prévisualisations', emailSending: 'Envoi…', emailSent: '{count} e-mail(s) de test envoyé(s) à {email}.',
    emailError: 'Envoi impossible. Réessayez.', emailBlocked: 'Indiquez une adresse de notification valide dans Profil → Disponibilité.', emailRate: 'Limite atteinte. Réessayez dans une heure.',
    emailScenarios: { request: 'Demande reçue · destinataire', accepted: 'Demande acceptée · demandeur', declined: 'Demande refusée · demandeur', withdrawn: 'Demande retirée · destinataire', scheduled: 'Horaire fixé · les deux', rescheduled: 'Horaire modifié · les deux', cancelled: 'Rencontre annulée · les deux', message: 'Nouveau message · les deux', reminder: 'Rappel de rencontre · les deux' },
  },
  it: {
    title: 'Prova un incontro dall’inizio alla fine', live: 'Test reale con il partner', solo: 'Prova l’intero percorso da solo',
    soloNote: 'Questa prova resta su questa pagina. Non cambia richieste, messaggi o incontri reali.',
    ready: 'Invia una richiesta al tuo partner di test.', received: 'Una richiesta attende la tua risposta. Apri la chat per accettare o rifiutare.',
    sent: 'La richiesta è in attesa del partner. Puoi scrivergli o ritirarla.',
    agree: 'La richiesta è stata accettata. Concordate una data in chat, poi fissate l’ora.',
    set: 'L’incontro è programmato. Aggiungilo al calendario o concordate un altro orario.',
    reflect: 'L’ora dell’incontro è passata. Apri la chat per salvare la tua riflessione privata.',
    waiting: 'La tua riflessione è salvata. Il partner può completare la propria separatamente.',
    complete: 'Entrambe le riflessioni sono complete. Continua in chat o richiedi un altro incontro.',
    refresh: 'Aggiorna stato', refreshing: 'Aggiornamento…', refreshed: 'Stato del partner aggiornato.', chat: 'Apri la chat', request: 'Invia una richiesta', group: 'Prova un gruppo',
    error: 'Impossibile caricare l’incontro di prova. Aggiorna per riprovare.',
    stages: ['Richiesta', 'Risposta', 'Data', 'Incontro', 'Riflessione', 'Seguito'],
    actor: { request: 'Tu · richiedente', response: 'Partner · destinatario', propose: 'Tu · richiedente', confirm: 'Partner · destinatario', scheduled: 'Entrambe le persone', reflect: 'Tu · richiedente', other: 'Partner · destinatario', followup: 'Tu · richiedente', declined: 'Partner · destinatario', done: 'Entrambe le persone' },
    subject: 'Di quale aiuto hai bisogno?', message: 'Il tuo messaggio di richiesta', sendPractice: 'Invia richiesta di prova',
    acceptPractice: 'Accetta richiesta', declinePractice: 'Rifiuta richiesta', declinedPractice: 'La richiesta è stata rifiutata. Puoi riprovare.',
    datePractice: 'Proponi data e ora', proposePractice: 'Invia proposta', confirmPractice: 'Il partner accetta in chat; fissa l’ora', changePractice: 'Proponi un altro orario',
    meetingPractice: 'Orario fissato dopo l’accordo', heldPractice: 'Simula che l’incontro sia avvenuto',
    reflectionPractice: 'La tua riflessione privata', savePractice: 'Salva riflessione', otherPractice: 'La tua riflessione è salvata. Il partner deve completare la propria.', finishOther: 'Completa la riflessione del partner',
    followupPractice: 'Invia un messaggio di seguito', sendFollowup: 'Invia seguito',
    done: 'Entrambe le riflessioni sono complete e il seguito è inviato. Nessun dato reale è cambiato.', again: 'Ricomincia',
    requestSummary: 'Richiesta: {subject}', timeSummary: 'Orario proposto: {time}',
    emailTitle: 'Vedi le email di entrambi i partecipanti', emailHelp: 'Ricevi i modelli reali come anteprime di prova contrassegnate. Il partner non le riceve.',
    emailEvent: 'Evento email', emailSend: 'Invia anteprime', emailSending: 'Invio…', emailSent: '{count} email di prova inviate a {email}.',
    emailError: 'Impossibile inviare le anteprime. Riprova.', emailBlocked: 'Imposta un indirizzo per le notifiche valido in Profilo → Disponibilità.', emailRate: 'Limite raggiunto. Riprova tra un’ora.',
    emailScenarios: { request: 'Richiesta ricevuta · destinatario', accepted: 'Richiesta accettata · richiedente', declined: 'Richiesta rifiutata · richiedente', withdrawn: 'Richiesta ritirata · destinatario', scheduled: 'Orario fissato · entrambi', rescheduled: 'Orario cambiato · entrambi', cancelled: 'Incontro annullato · entrambi', message: 'Nuovo messaggio · entrambi', reminder: 'Promemoria incontro · entrambi' },
  },
};

export function isTester(userId) { return peers.has(userId); }

function liveStage(session, due) {
  if (due) return 'reflect';
  if (!session || ['cancelled', 'declined'].includes(session.status) || isExpired(session)) return 'ready';
  if (session.status === 'pending') return session.isMentor ? 'received' : 'sent';
  if (session.viewer_completed) return session.status === 'completed' ? 'complete' : 'waiting';
  if (session.status === 'completed') return 'reflect';
  if (!session.scheduled_at) return 'agree';
  return new Date(session.scheduled_at).getTime() <= Date.now() ? 'reflect' : 'set';
}

function PracticeJourney({ labels, lang }) {
  const [journey, dispatch] = useReducer(testerJourneyReducer, initialTesterJourney);
  const [form, setForm] = useState({ subject: '', message: '', time: '', reflection: '', followup: '' });
  const stage = testerJourneyStage(journey.step);
  const stageIndex = { request: 0, response: 1, date: 2, meeting: 3, reflection: 4, followup: 5, done: 5 }[stage];
  const minTime = new Date(Date.now() + 60 * 60 * 1000);
  const minLocal = new Date(minTime.getTime() - minTime.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const field = (key) => ({ value: form[key], onChange: event => setForm(current => ({ ...current, [key]: event.target.value })) });
  const reset = () => { dispatch({ type: 'RESET' }); setForm({ subject: '', message: '', time: '', reflection: '', followup: '' }); };

  return <div className="mt-3">
    <ol className="grid gap-2 sm:grid-cols-3">
      {labels.stages.map((name, index) => <li key={name} className={`rounded-[var(--item-radius)] border px-3 py-2 text-sm ${index === stageIndex ? 'border-primary bg-[var(--control-surface)] font-semibold' : 'border-[var(--border-subtle)] text-muted-foreground'}`} aria-current={index === stageIndex ? 'step' : undefined}>{index + 1}. {name}</li>)}
    </ol>
    <div className="mt-3 rounded-[var(--item-radius)] bg-[var(--control-surface)] p-4" aria-live="polite">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{labels.actor[journey.step]}</p>
      {journey.step === 'request' && <form className="mt-3 grid gap-3" onSubmit={event => { event.preventDefault(); dispatch({ type: 'SEND_REQUEST', subject: form.subject, message: form.message }); }}>
        <label className="grid gap-1 text-sm font-medium">{labels.subject}<input className="input" maxLength={120} required {...field('subject')} /></label>
        <label className="grid gap-1 text-sm font-medium">{labels.message}<textarea className="input min-h-24" maxLength={6000} required {...field('message')} /></label>
        <Button type="submit" size="sm" disabled={!form.subject.trim() || !form.message.trim()}>{labels.sendPractice}</Button>
      </form>}
      {journey.step === 'response' && <div className="mt-3 grid gap-3">
        <p className="text-sm font-semibold">{labels.requestSummary.replace('{subject}', journey.subject)}</p>
        <p className="text-sm">{journey.message}</p>
        <div className="flex flex-wrap gap-2"><Button type="button" size="sm" onClick={() => dispatch({ type: 'ACCEPT' })}>{labels.acceptPractice}</Button><Button type="button" size="sm" variant="outline" onClick={() => dispatch({ type: 'DECLINE' })}>{labels.declinePractice}</Button></div>
      </div>}
      {journey.step === 'declined' && <div className="mt-3 grid gap-3"><p className="text-sm">{labels.declinedPractice}</p><Button type="button" size="sm" onClick={() => dispatch({ type: 'RETRY' })}>{labels.again}</Button></div>}
      {journey.step === 'propose' && <form className="mt-3 grid gap-3" onSubmit={event => { event.preventDefault(); dispatch({ type: 'PROPOSE_TIME', value: form.time }); }}>
        <label className="grid gap-1 text-sm font-medium">{labels.datePractice}<input className="input" type="datetime-local" min={minLocal} required {...field('time')} /></label>
        <Button type="submit" size="sm" disabled={!form.time || new Date(form.time).getTime() < Date.now() + 60 * 60 * 1000}>{labels.proposePractice}</Button>
      </form>}
      {journey.step === 'confirm' && <div className="mt-3 grid gap-3">
        <p className="text-sm">{labels.timeSummary.replace('{time}', formatDayTime(journey.proposedAt, lang))}</p>
        <div className="flex flex-wrap gap-2"><Button type="button" size="sm" onClick={() => dispatch({ type: 'CONFIRM_TIME' })}>{labels.confirmPractice}</Button><Button type="button" size="sm" variant="outline" onClick={() => dispatch({ type: 'CHANGE_TIME' })}>{labels.changePractice}</Button></div>
      </div>}
      {journey.step === 'scheduled' && <div className="mt-3 grid gap-3"><p className="text-sm font-semibold">{labels.meetingPractice} · {formatDayTime(journey.proposedAt, lang)}</p><Button type="button" size="sm" onClick={() => dispatch({ type: 'MARK_HELD' })}>{labels.heldPractice}</Button></div>}
      {journey.step === 'reflect' && <form className="mt-3 grid gap-3" onSubmit={event => { event.preventDefault(); dispatch({ type: 'SAVE_REFLECTION', value: form.reflection }); }}>
        <label className="grid gap-1 text-sm font-medium">{labels.reflectionPractice}<textarea className="input min-h-24" maxLength={4000} required {...field('reflection')} /></label>
        <Button type="submit" size="sm" disabled={!form.reflection.trim()}>{labels.savePractice}</Button>
      </form>}
      {journey.step === 'other' && <div className="mt-3 grid gap-3"><p className="text-sm">{labels.otherPractice}</p><Button type="button" size="sm" onClick={() => dispatch({ type: 'COMPLETE_OTHER' })}>{labels.finishOther}</Button></div>}
      {journey.step === 'followup' && <form className="mt-3 grid gap-3" onSubmit={event => { event.preventDefault(); dispatch({ type: 'SEND_FOLLOWUP', value: form.followup }); }}>
        <label className="grid gap-1 text-sm font-medium">{labels.followupPractice}<textarea className="input min-h-24" maxLength={6000} required {...field('followup')} /></label>
        <Button type="submit" size="sm" disabled={!form.followup.trim()}>{labels.sendFollowup}</Button>
      </form>}
      {journey.step === 'done' && <div className="mt-3 grid gap-3"><p role="status" className="text-sm">{labels.done}</p><Button type="button" size="sm" variant="outline" onClick={reset}>{labels.again}</Button></div>}
    </div>
  </div>;
}

export default function TesterJourney({ userId, lang }) {
  const [sessions, setSessions] = useState(null);
  const [error, setError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshed, setRefreshed] = useState(false);
  const [emailScenario, setEmailScenario] = useState('request');
  const [emailSending, setEmailSending] = useState(false);
  const [emailStatus, setEmailStatus] = useState('');
  const labels = copy[lang] || copy.en;
  const peerId = peers.get(userId);

  async function sendEmailPreviews() {
    setEmailSending(true);
    setEmailStatus('');
    try {
      const { data, error } = await supabase.functions.invoke('send-tester-email-previews', { body: { scenario: emailScenario } });
      let reason = data?.error;
      if (!reason && error?.context?.json) {
        try { reason = (await error.context.clone().json()).error; } catch { /* keep the generic error */ }
      }
      reason ||= error?.message;
      if (reason) {
        setEmailStatus(reason === 'recipient_email_blocked' ? labels.emailBlocked : reason === 'rate_limited' ? labels.emailRate : labels.emailError);
      } else {
        setEmailStatus(labels.emailSent.replace('{count}', data.sent).replace('{email}', data.email));
      }
    } catch { setEmailStatus(labels.emailError); }
    finally { setEmailSending(false); }
  }

  async function refresh() {
    setRefreshing(true);
    setRefreshed(false);
    try { setSessions((await api.get('/sessions')).data || []); setError(false); setRefreshed(true); }
    catch { setError(true); }
    finally { setRefreshing(false); }
  }

  useEffect(() => {
    let active = true;
    api.get('/sessions').then(({ data }) => { if (active) setSessions(data || []); })
      .catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [userId]);

  const shared = (sessions || []).filter(session =>
    (session.mentor_id === userId && session.mentee_id === peerId)
    || (session.mentee_id === userId && session.mentor_id === peerId));
  const due = shared.find(session => needsMeetingReflection(session));
  const active = shared.find(session => session.status === 'scheduled' || (session.status === 'pending' && !isExpired(session)));
  const current = due || active || shared[0];
  const stage = liveStage(current, due);

  return <section className="mx-auto mb-6 max-w-4xl rounded-[var(--panel-radius)] border border-[var(--border)] bg-[var(--card)] p-4 sm:p-5" aria-label={labels.title}>
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h2 className="text-base font-semibold">{labels.title}</h2>{!personaTesters.has(userId) && <p className="mt-1 text-sm text-muted-foreground">{labels.soloNote}</p>}</div>
    </div>
    {personaTesters.has(userId) ? <TesterPersonas key={userId} userId={userId} name={personaTesters.get(userId)} lang={lang} /> : <section aria-label={labels.solo} className="mt-4 border-t border-[var(--border-subtle)] pt-4">
      <h3 className="text-sm font-semibold">{labels.solo}</h3>
      <PracticeJourney labels={labels} lang={lang} />
    </section>}
    <section aria-label={labels.live} className="mt-5 border-t border-[var(--border-subtle)] pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{labels.live}</h3>
        <Button type="button" size="sm" variant="ghost" onClick={refresh} disabled={refreshing || (!sessions && !error)}>{refreshing ? labels.refreshing : labels.refresh}</Button>
      </div>
      <p className="mt-2 text-sm" role="status">{error ? labels.error : sessions ? labels[stage] : '…'}</p>
      <p className="text-xs text-muted-foreground" role="status">{refreshing ? labels.refreshing : refreshed ? labels.refreshed : ''}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {stage === 'ready' && sessions ? <ButtonLink size="sm" to="/explorer">{labels.request}</ButtonLink>
          : current ? <ButtonLink size="sm" to={sessionPath(current)}>{labels.chat}</ButtonLink> : null}
        <ButtonLink size="sm" variant="outline" to="/groups">{labels.group}</ButtonLink>
      </div>
    </section>
    <section aria-label={labels.emailTitle} className="mt-5 border-t border-[var(--border-subtle)] pt-4">
      <h3 className="text-sm font-semibold">{labels.emailTitle}</h3>
      <p className="mt-1 text-sm text-muted-foreground">{labels.emailHelp}</p>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label className="grid min-w-56 flex-1 gap-1 text-sm font-medium">{labels.emailEvent}
          <select className="input" value={emailScenario} onChange={event => setEmailScenario(event.target.value)}>
            {Object.entries(labels.emailScenarios).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <Button type="button" size="sm" disabled={emailSending} onClick={sendEmailPreviews}>{emailSending ? labels.emailSending : labels.emailSend}</Button>
      </div>
      {emailStatus && <p role="status" className="mt-2 text-sm">{emailStatus}</p>}
    </section>
  </section>;
}
