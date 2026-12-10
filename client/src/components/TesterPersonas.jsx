import { useRef, useState } from 'react';
import { supabase } from '../lib/supabase.js';
import { personaAction, initialPersonas, otherPersona } from '../lib/testerPersonas.mjs';
import { formatDayTime } from '../lib/utils.js';
import { Button } from './ui/button.jsx';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from './ui/dialog.jsx';

const copy = {
  en: {
    title: 'Test as A and B', note: 'Switch between two testers without signing out. Actions stay in this simulation. Test emails for both sides go to your notification address.',
    subject: 'Request topic', request: 'Send test request', accept: 'Accept request', decline: 'Decline request',
    withdraw: 'Withdraw request', propose: 'Propose time', confirm: 'Confirm time', change: 'Ask for another time',
    cancel: 'Cancel test meeting', held: 'Simulate meeting held', remind: 'Send test reminders', date: 'Proposed date and time',
    reply: 'Chat message', send: 'Send message', reflect: 'Private test reflection', save: 'Save reflection',
    saved: 'Your reflection is saved.', reset: 'Start over', resetTitle: 'Start this test over?', resetNote: 'This clears the current A/B simulation, including drafts and email retries. Real chats, meetings and already-sent emails stay unchanged.', keep: 'Keep testing', resetDone: 'Test reset. You can send a new request.', waiting: 'Switch to {name} to respond.',
    sending: 'Sending test email…', delivered: 'Test email sent ({count}).', retry: 'Retry email',
    blocked: 'Set a deliverable notification address in Profile → Availability.', rate: 'Test email limit reached. Retry in an hour.',
    failed: 'The test action was saved, but email delivery could not be confirmed.',
    states: { new: 'Start a test request from either side.', pending: 'Request sent', accepted: 'Request accepted', scheduled: 'Meeting scheduled', held: 'Meeting held', closed: 'Test closed' },
  },
  it: {
    title: 'Prova come A e B', note: 'Passa da un tester all’altro senza uscire. Le azioni restano nella simulazione. Le email di prova di entrambi arrivano al tuo indirizzo di notifica.',
    subject: 'Oggetto della richiesta', request: 'Invia richiesta di prova', accept: 'Accetta richiesta', decline: 'Rifiuta richiesta',
    withdraw: 'Ritira richiesta', propose: 'Proponi orario', confirm: 'Conferma orario', change: 'Chiedi un altro orario',
    cancel: 'Annulla incontro di prova', held: 'Simula incontro avvenuto', remind: 'Invia promemoria di prova', date: 'Data e ora proposte',
    reply: 'Messaggio in chat', send: 'Invia messaggio', reflect: 'Riflessione privata di prova', save: 'Salva riflessione',
    saved: 'La tua riflessione è salvata.', reset: 'Ricomincia', resetTitle: 'Vuoi ricominciare la prova?', resetNote: 'Verranno cancellate la simulazione A/B, le bozze e le email da reinviare. Chat, incontri reali ed email già inviate non cambiano.', keep: 'Continua la prova', resetDone: 'Prova azzerata. Puoi inviare una nuova richiesta.', waiting: 'Passa a {name} per rispondere.',
    sending: 'Invio email di prova…', delivered: 'Email di prova inviate: {count}.', retry: 'Riprova invio',
    blocked: 'Imposta un indirizzo valido in Profilo → Disponibilità.', rate: 'Limite raggiunto. Riprova tra un’ora.',
    failed: 'Azione salvata, ma l’invio dell’email non è stato confermato.',
    states: { new: 'Invia una richiesta di prova da uno dei due lati.', pending: 'Richiesta inviata', accepted: 'Richiesta accettata', scheduled: 'Incontro programmato', held: 'Incontro avvenuto', closed: 'Prova terminata' },
  },
  fr: {
    title: 'Tester en tant que A et B', note: 'Passez d’un testeur à l’autre sans vous déconnecter. Les actions restent dans cette simulation. Les e-mails des deux rôles arrivent à votre adresse de notification.',
    subject: 'Sujet de la demande', request: 'Envoyer une demande de test', accept: 'Accepter', decline: 'Refuser',
    withdraw: 'Retirer la demande', propose: 'Proposer un horaire', confirm: 'Confirmer l’horaire', change: 'Demander un autre horaire',
    cancel: 'Annuler la rencontre de test', held: 'Simuler la rencontre', remind: 'Envoyer des rappels de test', date: 'Date et heure proposées',
    reply: 'Message', send: 'Envoyer le message', reflect: 'Bilan privé de test', save: 'Enregistrer le bilan',
    saved: 'Votre bilan est enregistré.', reset: 'Recommencer', resetTitle: 'Recommencer ce test ?', resetNote: 'La simulation A/B, les brouillons et les e-mails à renvoyer seront effacés. Les vraies conversations, les rencontres et les e-mails déjà envoyés ne changent pas.', keep: 'Continuer le test', resetDone: 'Test réinitialisé. Vous pouvez envoyer une nouvelle demande.', waiting: 'Passez à {name} pour répondre.',
    sending: 'Envoi de l’e-mail de test…', delivered: 'E-mails de test envoyés : {count}.', retry: 'Réessayer l’envoi',
    blocked: 'Indiquez une adresse valide dans Profil → Disponibilité.', rate: 'Limite atteinte. Réessayez dans une heure.',
    failed: 'L’action a été enregistrée, mais l’envoi n’a pas pu être confirmé.',
    states: { new: 'Envoyez une demande de test depuis l’un des deux rôles.', pending: 'Demande envoyée', accepted: 'Demande acceptée', scheduled: 'Rencontre prévue', held: 'Rencontre terminée', closed: 'Test terminé' },
  },
};

function restore(key) {
  try { return JSON.parse(sessionStorage.getItem(key)) || initialPersonas; }
  catch { return initialPersonas; }
}

export default function TesterPersonas({ userId, name, lang }) {
  const labels = copy[lang] || copy.en;
  const keepTestingRef = useRef(null);
  const key = `ment-tester-personas-v1:${userId}`;
  const [journey, setJourney] = useState(() => restore(key));
  const [actor, setActor] = useState('A');
  const [form, setForm] = useState({});
  const [sending, setSending] = useState(false);
  const [delivery, setDelivery] = useState(null);
  const [failed, setFailed] = useState([]);
  const peer = otherPersona(actor);
  const personaName = role => `${name}_${role}`;

  function save(state) {
    setJourney(state);
    try { sessionStorage.setItem(key, JSON.stringify(state)); } catch { /* Still usable when storage is disabled. */ }
  }

  async function deliver(event) {
    setSending(true);
    try {
      const { data, error } = await supabase.functions.invoke('send-tester-email-previews', { body: event });
      let reason = data?.error;
      if (error?.context?.json) {
        try { reason ||= (await error.context.clone().json()).error; } catch { /* Keep the generic error. */ }
      }
      if (error || reason || !data?.sent) {
        setFailed(current => current.some(item => item.deliveryId === event.deliveryId) ? current : [...current, event]);
        setDelivery(reason === 'recipient_email_blocked' ? labels.blocked : reason === 'rate_limited' ? labels.rate : labels.failed);
      } else {
        setFailed(current => current.filter(item => item.deliveryId !== event.deliveryId));
        setDelivery(labels.delivered.replace('{count}', data.sent));
      }
    } catch {
      setFailed(current => current.some(item => item.deliveryId === event.deliveryId) ? current : [...current, event]);
      setDelivery(labels.failed);
    } finally { setSending(false); }
  }

  function run(action) {
    const result = personaAction(journey, actor, action);
    if (result.state === journey) return;
    save(result.state);
    if (delivery === labels.resetDone) setDelivery(null);
    if (['request', 'message', 'propose', 'reflect'].includes(action.type)) setForm({});
    if (result.email) void deliver({ ...result.email, scheduledAt: result.state.scheduledAt, deliveryId: crypto.randomUUID() });
  }

  function restart() {
    if (sending) return;
    save(personaAction(journey, actor, { type: 'reset' }).state);
    setActor('A');
    setForm({});
    setFailed([]);
    setDelivery(labels.resetDone);
  }

  function select(next) {
    if (next === actor) return;
    setActor(next);
    if (delivery === labels.resetDone) setDelivery(null);
    save(personaAction(journey, next, { type: 'read' }).state);
    setForm({});
  }
  const field = key => ({ value: form[key] || '', onChange: event => setForm({ ...form, [key]: event.target.value }) });
  const button = (type, label, outline = false) => <Button key={type} type="button" size="sm" variant={outline ? 'outline' : 'default'} disabled={sending} onClick={() => run({ type })}>{label}</Button>;
  const canSchedule = ['accepted', 'scheduled'].includes(journey.step);

  return <section id="tester-personas" aria-label={labels.title} className="mt-4 scroll-mt-4 border-t border-[var(--border-subtle)] pt-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-sm font-semibold">{labels.title}</h3>
      <Dialog>
        <DialogTrigger render={<Button type="button" size="sm" variant="outline" disabled={sending} />}>{labels.reset}</DialogTrigger>
        <DialogContent showCloseButton={false} initialFocus={keepTestingRef}>
          <DialogHeader className="pr-0">
            <DialogTitle>{labels.resetTitle}</DialogTitle>
            <DialogDescription>{labels.resetNote}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" ref={keepTestingRef} />}>{labels.keep}</DialogClose>
            <DialogClose render={<Button type="button" onClick={restart} disabled={sending} />}>{labels.reset}</DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
    <p className="mt-1 text-sm text-muted-foreground">{labels.note}</p>
    <div role="group" aria-label={labels.title} className="mt-3 flex flex-wrap gap-2">
      {['A', 'B'].map(role => <Button key={role} type="button" size="sm" aria-pressed={actor === role} variant={actor === role ? 'default' : 'outline'} onClick={() => select(role)}>
        {personaName(role)}{journey.unread[role] ? ` (${journey.unread[role]})` : ''}
      </Button>)}
    </div>
    <div className="mt-3 grid min-w-0 gap-3">
      <p className="break-words text-sm font-medium">{labels.states[journey.step]}{journey.subject ? ` · ${journey.subject}` : ''}{journey.scheduledAt ? ` · ${formatDayTime(journey.scheduledAt, lang)}` : ''}</p>
      {journey.messages.length > 0 && <ol className="grid max-h-64 gap-2 overflow-auto rounded-2xl bg-[var(--control-surface)] p-3">
        {journey.messages.map((message, index) => <li key={index} className={`w-fit max-w-[85%] break-words rounded-2xl bg-[var(--card)] px-3 py-2 text-sm ${message.actor === actor ? 'justify-self-end' : ''}`}>
          <p className="text-xs font-semibold">{personaName(message.actor)}</p><p className="whitespace-pre-wrap">{message.text}</p>
        </li>)}
      </ol>}
      {journey.step === 'new' && <form className="grid gap-2" onSubmit={event => { event.preventDefault(); run({ type: 'request', subject: form.subject, text: form.text }); }}>
        <label className="grid gap-1 text-sm">{labels.subject}<input className="input" maxLength={120} required {...field('subject')} /></label>
        <label className="grid gap-1 text-sm">{labels.reply}<textarea className="input" maxLength={4000} required {...field('text')} /></label>
        <Button size="sm" type="submit" disabled={sending || !form.subject?.trim() || !form.text?.trim()}>{labels.request}</Button>
      </form>}
      {journey.step === 'pending' && <div className="flex flex-wrap items-center gap-2">
        {actor === journey.requester ? <><p className="text-sm text-muted-foreground">{labels.waiting.replace('{name}', personaName(peer))}</p>{button('withdraw', labels.withdraw, true)}</>
          : <>{button('accept', labels.accept)}{button('decline', labels.decline, true)}</>}
      </div>}
      {canSchedule && <>
        {journey.proposal ? <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm">{labels.date}: {formatDayTime(journey.proposal.time, lang)}</p>
          {actor === journey.proposal.actor ? <p className="text-sm text-muted-foreground">{labels.waiting.replace('{name}', personaName(peer))}</p>
            : <>{button('confirm', labels.confirm)}{button('change', labels.change, true)}</>}
        </div> : <form className="flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); run({ type: 'propose', time: form.time }); }}>
          <label className="grid min-w-0 gap-1 text-sm">{labels.date}<input className="input max-w-full" type="datetime-local" required {...field('time')} /></label>
          <Button size="sm" type="submit" disabled={sending || !(new Date(form.time).getTime() >= Date.now() + 3600000)}>{labels.propose}</Button>
        </form>}
        <div className="flex flex-wrap gap-2">
          {journey.step === 'scheduled' && <>{button('held', labels.held, true)}{button('remind', labels.remind, true)}</>}
          {button('cancel', labels.cancel, true)}
        </div>
      </>}
      {journey.step !== 'new' && journey.step !== 'closed' && <form className="flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); run({ type: 'message', text: form.text }); }}>
        <label className="grid min-w-0 flex-1 gap-1 text-sm">{labels.reply}<textarea className="input min-h-11" rows={1} maxLength={4000} required {...field('text')} /></label>
        <Button type="submit" size="sm" disabled={sending || !form.text?.trim()}>{labels.send}</Button>
      </form>}
      {journey.step === 'held' && (journey.reflections[actor] ? <p className="break-words text-sm">{labels.saved} {journey.reflections[actor]}</p> :
        <form className="grid gap-2" onSubmit={event => { event.preventDefault(); run({ type: 'reflect', text: form.reflection }); }}>
          <label className="grid gap-1 text-sm">{labels.reflect}<textarea className="input" maxLength={4000} required {...field('reflection')} /></label>
          <Button size="sm" type="submit" disabled={sending || !form.reflection?.trim()}>{labels.save}</Button>
        </form>)}
      <p role="status" className="text-sm text-muted-foreground">{sending ? labels.sending : delivery}</p>
      {failed.length > 0 && <div><Button type="button" size="sm" variant="outline" disabled={sending} onClick={() => void deliver(failed[0])}>{labels.retry} ({failed.length})</Button></div>}
    </div>
  </section>;
}
