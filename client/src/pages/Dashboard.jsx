import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../api/index.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useT } from '../i18n/index.jsx';
import { isExpired, needsMeetingReflection } from '../lib/conversations.mjs';
import DiscoveryFlow from '../components/discovery/DiscoveryFlow.jsx';

const testers = new Map([
  ['29ca4fa4-fa60-4693-b100-1910efd45f09', '04c047eb-aa6c-43f4-bc54-c18e84e2f88e'],
  ['04c047eb-aa6c-43f4-bc54-c18e84e2f88e', '29ca4fa4-fa60-4693-b100-1910efd45f09'],
  ['26ec7b71-b3eb-4be4-98be-eb6ff51ab9f3', '29ca4fa4-fa60-4693-b100-1910efd45f09'],
]);

const copy = {
  en: {
    title: 'Sprint 8 test flows',
    intro: 'Use these flows in order. Your actions affect real conversations.',
    reflection: 'Complete your meeting reflection',
    waiting: 'Your partner still has a meeting reflection to complete.',
    invitation: 'Send a new invitation',
    invitationBlocked: 'Finish the active meeting before sending another invitation to each other.',
    chat: 'Open shared chat',
    cleanup: 'Test Archive and Delete last. Delete removes this chat from your inbox.',
    groups: 'Create and manage a group',
    loadFailed: "Test flows could not be loaded. Open Messages to continue.",
  },
  it: {
    title: 'Test dello Sprint 8',
    intro: 'Seguite questi passaggi in ordine. Le azioni modificano conversazioni reali.',
    reflection: 'Completa la riflessione sull’incontro',
    waiting: 'L’altra persona deve ancora completare la riflessione sull’incontro.',
    invitation: 'Invia un nuovo invito',
    invitationBlocked: 'Concludete l’incontro in corso prima di inviarvi un altro invito.',
    chat: 'Apri la conversazione',
    cleanup: 'Prova Archivia ed Elimina alla fine. Elimina rimuove la conversazione dalla tua casella.',
    groups: 'Crea e gestisci un gruppo',
    loadFailed: "Impossibile caricare i percorsi di test. Apri i messaggi per continuare.",
  },
  fr: {
    title: 'Parcours de test du sprint 8',
    intro: 'Suivez ces étapes dans l’ordre. Vos actions modifient de vraies conversations.',
    reflection: 'Terminer votre bilan de rencontre',
    waiting: 'L’autre personne doit encore terminer son bilan de rencontre.',
    invitation: 'Envoyer une nouvelle invitation',
    invitationBlocked: 'Terminez la rencontre en cours avant de vous envoyer une autre invitation.',
    chat: 'Ouvrir la conversation',
    cleanup: 'Testez Archiver et Supprimer en dernier. Supprimer retire cette conversation de votre boîte.',
    groups: 'Créer et gérer un groupe',
    loadFailed: "Impossible de charger les parcours de test. Ouvrez les messages pour continuer.",
  },
};

function SprintEightTestPanel({ userId, lang }) {
  const [sessions, setSessions] = useState(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const peerId = testers.get(userId);
  const labels = copy[lang] || copy.en;

  useEffect(() => {
    let active = true;
    api.get('/sessions').then(({ data }) => {
      if (active) setSessions(data || []);
    }).catch(() => {
      if (active) setLoadFailed(true);
    });
    return () => { active = false; };
  }, [userId]);

  const shared = (sessions || []).filter(session =>
    (session.mentor_id === userId && session.mentee_id === peerId)
    || (session.mentee_id === userId && session.mentor_id === peerId));
  const due = shared.find(session => needsMeetingReflection(session));
  const activeMeeting = shared.some(session => session.status === 'scheduled' || (session.status === 'pending' && !isExpired(session)));
  const chat = shared[0];
  const chatUrl = chat ? `/conversations?session=${chat.id}` : '/conversations';

  return <section className="mx-auto mb-6 max-w-4xl" aria-label={labels.title}><details className="tester-flows rounded-[var(--panel-radius)] border border-[var(--border)] bg-[var(--card)]">
    <summary className="tester-flows-summary"><span className="font-semibold">{labels.title}</span><span className="tester-flows-hint">{due ? labels.reflection : labels.intro}</span></summary>
    <div className="tester-flows-body">
      <p className="text-sm text-[var(--muted-foreground)]">{labels.intro}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {due && <Link className="inline-flex rounded-[var(--control-radius)] border border-[var(--border)] px-3 py-2 text-sm" to={chatUrl}>{labels.reflection}</Link>}
        {!activeMeeting && sessions && <Link className="inline-flex rounded-[var(--control-radius)] border border-[var(--border)] px-3 py-2 text-sm" to="/explorer">{labels.invitation}</Link>}
        {chat && <Link className="inline-flex rounded-[var(--control-radius)] border border-[var(--border)] px-3 py-2 text-sm" to={chatUrl}>{labels.chat}</Link>}
        <Link className="inline-flex rounded-[var(--control-radius)] border border-[var(--border)] px-3 py-2 text-sm" to="/groups">{labels.groups}</Link>
      </div>
      {loadFailed && <p className="mt-3 text-sm text-[var(--muted-foreground)]">{labels.loadFailed}</p>}
      {activeMeeting && <p className="mt-3 text-sm text-[var(--muted-foreground)]">{due ? labels.invitationBlocked : labels.waiting}</p>}
      {chat && <p className="mt-1 text-sm text-[var(--muted-foreground)]">{labels.cleanup}</p>}
    </div>
  </details></section>;
}

export default function Dashboard() {
  const { user } = useAuth();
  const { lang } = useT();

  return <>
    {testers.has(user?.id) && <SprintEightTestPanel userId={user.id} lang={lang} />}
    <DiscoveryFlow />
  </>;
}
