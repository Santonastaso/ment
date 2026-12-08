// These are views of an isolated simulation, never authentication identities.
export const initialPersonas = {
  step: 'new', requester: null, proposal: null, scheduledAt: null,
  subject: '', messages: [], reflections: {}, unread: { A: 0, B: 0 },
};
export const otherPersona = actor => actor === 'A' ? 'B' : 'A';

export function personaAction(state, actor, action, now = Date.now()) {
  const unchanged = { state };
  if (!['A', 'B'].includes(actor)) return unchanged;
  const peer = otherPersona(actor);
  const next = (fields, scenario) => ({
    state: { ...state, ...fields },
    ...(scenario && { email: { scenario, requester: fields.requester ?? state.requester, actor } }),
  });
  const text = (action.text || '').trim().slice(0, 4000);
  const message = () => ({
    messages: [...state.messages, { actor, text }].slice(-100),
    unread: { ...state.unread, [peer]: state.unread[peer] + 1 },
  });
  switch (action.type) {
    case 'read': return next({ unread: { ...state.unread, [actor]: 0 } });
    case 'request':
      if (state.step === 'new' && action.subject?.trim() && text)
        return next({ ...message(), step: 'pending', requester: actor, subject: action.subject.trim().slice(0, 120) }, 'request');
      break;
    case 'accept':
    case 'decline':
      if (state.step === 'pending' && actor !== state.requester)
        return next({ step: action.type === 'accept' ? 'accepted' : 'closed' }, action.type === 'accept' ? 'accepted' : 'declined');
      break;
    case 'withdraw':
      if (state.step === 'pending' && actor === state.requester) return next({ step: 'closed' }, 'withdrawn');
      break;
    case 'message':
      if (text && !['new', 'closed'].includes(state.step)) return next(message(), 'message');
      break;
    case 'propose':
      if (['accepted', 'scheduled'].includes(state.step) && !state.proposal &&
          new Date(action.time).getTime() >= now + 3600000) {
        return next({ proposal: { actor, time: new Date(action.time).toISOString() } });
      }
      break;
    case 'change':
    case 'confirm':
      if (state.proposal && state.proposal.actor !== actor) {
        if (action.type === 'change') return next({ proposal: null });
        if (new Date(state.proposal.time).getTime() >= now + 3600000)
          return next({ step: 'scheduled', proposal: null, scheduledAt: state.proposal.time }, state.scheduledAt ? 'rescheduled' : 'scheduled');
      }
      break;
    case 'cancel':
      if (['accepted', 'scheduled'].includes(state.step)) return next({ step: 'closed', proposal: null }, 'cancelled');
      break;
    case 'remind':
      if (state.step === 'scheduled') return next({}, 'reminder');
      break;
    case 'held':
      if (state.step === 'scheduled') return next({ step: 'held', proposal: null });
      break;
    case 'reflect':
      if (state.step === 'held' && text && !state.reflections[actor]) {
        return next({ reflections: { ...state.reflections, [actor]: text } });
      }
      break;
    case 'reset':
      if (state.step === 'closed' || (state.step === 'held' && state.reflections.A && state.reflections.B)) return { state: initialPersonas };
      break;
    default: break;
  }
  return unchanged;
}
