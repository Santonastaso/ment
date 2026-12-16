import { createClient } from 'jsr:@supabase/supabase-js@2';
import { isDeliverable, isDeliverableEmail, messageFor } from '../_shared/notification-content.mjs';

const url = Deno.env.get('SUPABASE_URL')!;
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const resendKey = Deno.env.get('RESEND_API_KEY');
const from = Deno.env.get('NOTIFICATION_FROM_EMAIL');
const appOrigin = Deno.env.get('APP_ORIGIN');
const reflectionEmailsEnabled = Deno.env.get('REFLECTION_EMAILS_ENABLED') === 'true';
const blockedDomains = (Deno.env.get('NOTIFICATION_BLOCKED_DOMAINS') || 'ment.invalid,dummy.ment.io,ment.io')
  .split(',').map(value => value.trim()).filter(Boolean);
const sb = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const sessionMessageTopics = new Set([
  'session_message_received',
  'session_message_unread_reminder_24h',
  'session_message_unread_reminder_48h',
]);

function json(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function hasServiceRole(req: Request) {
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  // This function disables gateway JWT verification so pg_cron can present its
  // Vault token. Never trust a role claim parsed from an unverified bearer.
  return Boolean(serviceKey && token && token === serviceKey);
}

// The database scheduler cannot hold a service-role JWT. It instead presents a
// high-entropy token kept in Supabase Vault; this check is executed with this
// function's own service-role client, so that token never becomes browser data.
async function hasWorkerToken(req: Request) {
  const token = req.headers.get('x-notification-worker-token');
  if (!token || token.length > 256) return false;
  const { data, error } = await sb.rpc('notification_worker_token_matches', { p_token: token });
  return !error && data === true;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  if (!hasServiceRole(req) && !(await hasWorkerToken(req))) return json({ error: 'worker_auth_required' }, 403);
  if (!resendKey) return json({ error: 'RESEND_API_KEY_not_configured' }, 503);
  if (!from || !appOrigin || !/^https:\/\/[^/]+$/i.test(appOrigin)) {
    return json({ error: 'notification_sender_not_configured' }, 503);
  }

  const { error: reminderError } = await sb.rpc('enqueue_meeting_reminders');
  if (reminderError) return json({ error: 'meeting_reminder_queue_failed' }, 500);

  // Recover jobs left mid-send if the worker was interrupted.
  await sb
    .from('notification_outbox')
    .update({ status: 'queued', claimed_at: null, next_attempt_at: new Date().toISOString() })
    .eq('status', 'sending')
    .lt('claimed_at', new Date(Date.now() - 15 * 60 * 1000).toISOString());

  const { data: rows, error } = await sb
    .from('notification_outbox')
    .select('id, user_id, topic, payload, created_at, idempotency_key, attempts')
    .eq('status', 'queued')
    .lte('next_attempt_at', new Date().toISOString())
    .order('created_at')
    .limit(50);
  if (error) {
    console.error(JSON.stringify({ event: 'notification_queue_read_failed', code: error.code || 'unknown' }));
    return json({ error: 'notification_queue_read_failed' }, 500);
  }

  let sent = 0;
  let failed = 0;
  for (const row of rows || []) {
    const { data: claim, error: claimError } = await sb
      .from('notification_outbox')
      .update({ status: 'sending', claimed_at: new Date().toISOString(), attempts: row.attempts + 1 })
      .eq('id', row.id)
      .eq('status', 'queued')
      .select('id')
      .maybeSingle();
    if (claimError) { failed++; continue; }
    if (!claim) continue;

    async function fail(reason: string, retryable = false) {
      failed++;
      const retry = retryable && row.attempts < 2;
      const delayMinutes = Math.min(60, 2 ** (row.attempts + 1));
      await sb.from('notification_outbox').update({
        status: retry ? 'queued' : 'failed', claimed_at: null,
        next_attempt_at: new Date(Date.now() + delayMinutes * 60_000).toISOString(),
        last_error: reason.slice(0, 200),
      }).eq('id', row.id).eq('status', 'sending');
    }

    const payload = row.payload && typeof row.payload === 'object' && !Array.isArray(row.payload)
      ? row.payload as Record<string, unknown> : {};
    if (row.topic === 'reflection_reminder' && !reflectionEmailsEnabled) {
      await fail('topic_disabled');
      continue;
    }
    let session = null;
    if (row.topic !== 'reflection_reminder' && row.topic !== 'group_join_request_received') {
      const sessionId = Number(payload.session_id);
      const { data, error: lookupError } = await sb.from('sessions')
        .select('mentor_id, mentee_id, status, scheduled_at, proposed_time_at, proposed_time_by, route_token').eq('id', sessionId).maybeSingle();
      if (lookupError) { await fail('lookup_failed', true); continue; }
      session = data;
    }
    let message = null;
    if (sessionMessageTopics.has(row.topic)) {
      const messageId = Number(payload.message_id);
      if (Number.isSafeInteger(messageId) && messageId > 0) {
        const { data, error: messageError } = await sb.from('session_messages')
          .select('id, session_id, sender_id, kind, created_at, unsent_at').eq('id', messageId).maybeSingle();
        if (messageError) { await fail('lookup_failed', true); continue; }
        if (data) {
          const { data: read, error: readError } = await sb.from('session_reads')
            .select('last_read_at').eq('session_id', data.session_id).eq('user_id', row.user_id).maybeSingle();
          if (readError) { await fail('lookup_failed', true); continue; }
          message = { ...data, last_read_at: read?.last_read_at || null };
        }
      }
    }
    if (row.topic === 'group_join_request_received') {
      const groupId = Number(payload.group_id);
      const requesterId = String(payload.requester_id || '');
      const { data: membership, error: membershipError } = await sb.from('group_members')
        .select('role').eq('group_id', groupId).eq('user_id', row.user_id)
        .in('role', ['owner', 'admin']).maybeSingle();
      const { data: request, error: requestError } = await sb.from('group_join_requests')
        .select('status, expires_at').eq('group_id', groupId).eq('user_id', requesterId).maybeSingle();
      if (membershipError || requestError) { await fail('lookup_failed', true); continue; }
      if (!membership || !request || request.status !== 'pending' || new Date(request.expires_at).getTime() <= Date.now()) {
        await fail('not_deliverable');
        continue;
      }
    }
    const content = messageFor(row.topic, payload, appOrigin, session?.route_token);
    if (!content || !isDeliverable({ ...row, payload }, session, Date.now(), message)) {
      await fail('not_deliverable');
      continue;
    }

    // Where the member asked to be written to, falling back to the address
    // they sign in with. The two differ whenever the login is a placeholder or
    // an address they no longer control.
    const [{ data: profile, error: profileError }, { data: authUser, error: authError }] = await Promise.all([
      sb.from('profiles').select('notification_email').eq('id', row.user_id).maybeSingle(),
      sb.auth.admin.getUserById(row.user_id),
    ]);
    if (profileError || !profile || (authError && !profile.notification_email)) {
      await fail('recipient_lookup_failed', true);
      continue;
    }
    const email = profile?.notification_email || authUser?.user?.email;
    if (!isDeliverableEmail(email, blockedDomains)) {
      await fail(email ? 'recipient_email_blocked' : 'recipient_email_missing');
      continue;
    }

    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${resendKey}`,
          'content-type': 'application/json',
          'Idempotency-Key': row.idempotency_key,
        },
        body: JSON.stringify({
          from,
          to: [email],
          subject: content!.subject,
          text: content!.text,
          html: content!.html,
        }),
      });
      if (!response.ok) {
        await fail(`resend_${response.status}`, [409, 429].includes(response.status) || response.status >= 500);
        continue;
      }
      const { error: saveError } = await sb.from('notification_outbox').update({ status: 'sent', claimed_at: null, sent_at: new Date().toISOString(), last_error: null }).eq('id', row.id).eq('status', 'sending');
      if (saveError) { failed++; continue; } // The stale-claim sweep retries with the same idempotency key.
      sent++;
    } catch {
      await fail('resend_network_error', true);
    }
  }
  return json({ sent, failed }, failed ? 502 : 200);
});
