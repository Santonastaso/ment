// Retry keys are transport metadata, never identity or authorization.
export function discoveryTurnId(value) {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
    ? value.toLowerCase() : '';
}

// Use only on a thread fetched with the authenticated user's owner filter.
export function savedDiscoveryReply(thread, id, query) {
  if (!id || !Array.isArray(thread?.turns)) return null;
  const index = thread.turns.findIndex(turn => turn.role === 'user' && turn.client_turn_id === id);
  if (index < 0 || thread.turns[index].content !== query) return null;
  const reply = thread.turns[index + 1];
  if (reply?.role !== 'assistant') return null;
  const content = typeof reply.content === 'string' ? reply.content : '';
  const resolved_request = typeof reply.search_request === 'string' ? reply.search_request : query;
  if (reply.kind === 'matches' && Array.isArray(reply.matches)) {
    return { matches: reply.matches, clarification: '', nearest: !!reply.nearest, message: content,
      no_match_reason: reply.nearest ? content : '', resolved_request, thread_id: thread.id };
  }
  if (reply.kind === 'no_match') {
    return { matches: [], clarification: '', no_match: true, no_match_reason: content, resolved_request, thread_id: thread.id };
  }
  if (reply.kind === 'chat' || reply.kind === 'clarification') {
    return { matches: [], clarification: content, suggestions: Array.isArray(reply.suggestions) ? reply.suggestions : [], thread_id: thread.id };
  }
  return null;
}
