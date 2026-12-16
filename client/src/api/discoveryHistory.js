import { ApiError } from '../lib/apiError.mjs';
import { ok } from './result.js';

export async function getHistory(url, viewer, supabase) {
  if (url === '/discovery/threads/latest') {
    const { data, error } = await supabase
      .from('discovery_threads')
      .select('id,title,intent,turns,selected_person_id,session_id,archived,created_at,updated_at')
      .eq('user_id', viewer.id)
      .eq('archived', false)
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw new ApiError(error.message);
    return ok(data || null);
  }

  if (url === '/discovery/threads' || url.startsWith('/discovery/threads?')) {
    const params = new URLSearchParams(url.split('?')[1] || '');
    const limit = Math.min(30, Math.max(1, Math.floor(Number(params.get('limit')) || 10)));
    const cursor = params.get('cursor');
    let boundary = null;
    if (cursor) {
      try { boundary = JSON.parse(cursor); } catch { throw new ApiError('invalid_history_cursor', 400); }
      // Validate before interpolating the composite PostgREST filter. Keep the
      // original timestamp precision: rounding to milliseconds can skip rows.
      if (!boundary || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(boundary.created_at)
        || !Number.isFinite(Date.parse(boundary.created_at))
        || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(boundary.id)) {
        throw new ApiError('invalid_history_cursor', 400);
      }
    }
    // Creation time is immutable; reopening a search changes updated_at.
    // The ID breaks ties, so deletions and updates cannot shift later pages.
    let query = supabase.from('discovery_threads')
      .select('id,title,turns,selected_person_id,session_id,archived,created_at,updated_at')
      .eq('user_id', viewer.id)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false });
    if (boundary) query = query.or(`created_at.lt.${boundary.created_at},and(created_at.eq.${boundary.created_at},id.lt.${boundary.id})`);
    const { data, error } = await query.limit(limit + 1);
    if (error) throw new ApiError(error.message);
    const rows = (data || []).slice(0, limit);
    const last = rows.at(-1);
    return { ...ok(rows), nextCursor: data?.length > limit && last
      ? JSON.stringify({ created_at: last.created_at, id: last.id }) : null };
  }

  if (/^\/discovery\/threads\/[0-9a-f-]+$/i.test(url)) {
    const id = url.split('/')[3];
    const { data, error } = await supabase.from('discovery_threads')
      .select('id,title,intent,turns,selected_person_id,session_id,archived,created_at,updated_at')
      .eq('id', id).eq('user_id', viewer.id).single();
    if (error) throw new ApiError(error.message);
    return ok(data);
  }
  throw new ApiError('not_found', 404);
}

export async function deleteHistory(url, viewer, supabase) {
  const id = url.split('/')[3];
  const { error } = await supabase.from('discovery_threads').delete()
    .eq('id', id).eq('user_id', viewer.id);
  if (error) throw new ApiError(error.message);
  return ok({ ok: true });
}

export async function updateHistory(url, viewer, supabase, body) {
  const id = url.split('/')[3];
  const changes = {};
  if (typeof body.archived === 'boolean') changes.archived = body.archived;
  if (body.intent === 'one_off' || body.intent === 'ongoing') changes.intent = body.intent;
  if (body.selected_person_id === null || typeof body.selected_person_id === 'string') {
    changes.selected_person_id = body.selected_person_id;
  }
  changes.updated_at = new Date().toISOString();
  const { data, error } = await supabase.from('discovery_threads')
    .update(changes)
    .eq('id', id)
    .eq('user_id', viewer.id)
    .select('id,title,intent,turns,selected_person_id,session_id,archived,created_at,updated_at')
    .single();
  if (error) throw new ApiError(error.message);
  return ok(data);
}
