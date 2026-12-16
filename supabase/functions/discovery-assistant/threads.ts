import type { requireUser } from '../_shared/index.ts';
import { savedDiscoveryReply } from './retry.mjs';

// What this network actually covers, as plain vocabulary: no names, no ids, so
// the clarify call stays identity-free and small enough to send every turn.
// Without it the clarify step cannot tell that nobody works in the field being
// asked about, and spends questions narrowing a search that cannot succeed.
export async function networkCoverage(ctx: Awaited<ReturnType<typeof requireUser>>, organizationId: string, query: string) {
  const { data, error } = await ctx.sb.rpc('discovery_network_coverage_for_query', {
    p_organization_id: organizationId, p_viewer_id: ctx.user.id, p_query: query,
  });
  if (error || !data) throw new Error('candidate_load_failed');
  return data;
}

export async function ownedDiscoveryThread(ctx: Awaited<ReturnType<typeof requireUser>>, id: string) {
  const { data, error } = await ctx.sb.from('discovery_threads').select('id,turns')
    .eq('id', id).eq('user_id', ctx.user.id).maybeSingle();
  if (error) throw new Error('conversation_save_failed');
  return data;
}

export async function persistTurns(
  ctx: Awaited<ReturnType<typeof requireUser>>,
  threadId: unknown,
  query: string,
  assistant: Record<string, unknown>,
  selectedPersonId?: string,
  clientTurnId = '',
) {
  const now = new Date().toISOString();
  const existing = typeof threadId === 'string' && threadId ? await ownedDiscoveryThread(ctx, threadId) : null;
  if (existing && savedDiscoveryReply(existing, clientTurnId, query)) return existing.id;
  if (clientTurnId && Array.isArray(existing?.turns) &&
    existing.turns.some(turn => turn?.role === 'user' && turn.client_turn_id === clientTurnId)) {
    throw new Error('conversation_save_failed');
  }
  const nextTurns = assistant.kind === 'draft'
    ? [{ role: 'assistant', ...assistant, at: now }]
    : [{ role: 'user', content: query, at: now, ...(clientTurnId && { client_turn_id: clientTurnId }) },
      { role: 'assistant', ...assistant, at: now }];
  const turns = [
    ...(Array.isArray(existing?.turns) ? existing.turns : []),
    ...nextTurns,
  ];
  if (existing?.id) {
    const { data, error } = await ctx.sb.from('discovery_threads').update({
      turns,
      selected_person_id: selectedPersonId || null,
      updated_at: now,
    }).eq('id', existing.id).eq('user_id', ctx.user.id).select('id').single();
    if (error || !data?.id) throw new Error('conversation_save_failed');
    return data.id;
  }
  const { data, error } = await ctx.sb.from('discovery_threads').insert({
    // Before the first response there is no server thread ID in the browser.
    // The stable key gives overlapping attempts the same primary key.
    ...(clientTurnId && { id: clientTurnId }),
    user_id: ctx.user.id,
    title: query.slice(0, 80),
    turns,
    selected_person_id: selectedPersonId || null,
  }).select('id').single();
  if (error?.code === '23505' && clientTurnId) {
    const winner = await ownedDiscoveryThread(ctx, clientTurnId);
    if (winner && savedDiscoveryReply(winner, clientTurnId, query)) return winner.id;
  }
  if (error || !data?.id) throw new Error('conversation_save_failed');
  return data.id;
}
