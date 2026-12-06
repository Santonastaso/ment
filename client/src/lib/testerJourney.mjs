const stages = {
  request: 'request', response: 'response', propose: 'date', confirm: 'date',
  scheduled: 'meeting', reflect: 'reflection', other: 'reflection', followup: 'followup', done: 'done', declined: 'response',
};

export const initialTesterJourney = { step: 'request', subject: '', message: '', proposedAt: '', reflection: '', followup: '' };

export function testerJourneyStage(step) { return stages[step] || 'request'; }

export function testerJourneyReducer(state, action) {
  if (action.type === 'RESET') return initialTesterJourney;
  if (state.step === 'request' && action.type === 'SEND_REQUEST' && action.subject?.trim() && action.message?.trim())
    return { ...state, step: 'response', subject: action.subject.trim(), message: action.message.trim() };
  if (state.step === 'response' && action.type === 'ACCEPT') return { ...state, step: 'propose' };
  if (state.step === 'response' && action.type === 'DECLINE') return { ...state, step: 'declined' };
  if (state.step === 'declined' && action.type === 'RETRY') return { ...state, step: 'request' };
  if (state.step === 'propose' && action.type === 'PROPOSE_TIME') {
    const time = new Date(action.value).getTime();
    if (Number.isFinite(time) && time >= Date.now() + 60 * 60 * 1000)
      return { ...state, step: 'confirm', proposedAt: action.value };
  }
  if (state.step === 'confirm' && action.type === 'CHANGE_TIME') return { ...state, step: 'propose' };
  if (state.step === 'confirm' && action.type === 'CONFIRM_TIME') return { ...state, step: 'scheduled' };
  if (state.step === 'scheduled' && action.type === 'MARK_HELD') return { ...state, step: 'reflect' };
  if (state.step === 'reflect' && action.type === 'SAVE_REFLECTION' && action.value?.trim())
    return { ...state, step: 'other', reflection: action.value.trim() };
  if (state.step === 'other' && action.type === 'COMPLETE_OTHER') return { ...state, step: 'followup' };
  if (state.step === 'followup' && action.type === 'SEND_FOLLOWUP' && action.value?.trim())
    return { ...state, step: 'done', followup: action.value.trim() };
  return state;
}
