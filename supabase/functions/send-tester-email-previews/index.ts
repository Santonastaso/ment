import { corsHeaders, jsonError, jsonOk, requireUser } from '../_shared/index.ts';
import { enforceRateLimit } from '../_shared/rate-limit.ts';
import { isDeliverableEmail } from '../_shared/notification-content.mjs';
import { personaEmailPreviews, testerEmailPreviews } from '../_shared/tester-email-previews.mjs';

const personaTesterIds = new Set([
  '29ca4fa4-fa60-4693-b100-1910efd45f09',
  '04c047eb-aa6c-43f4-bc54-c18e84e2f88e',
]);
const testerIds = new Set([...personaTesterIds, '26ec7b71-b3eb-4be4-98be-eb6ff51ab9f3']);

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return jsonError('method_not_allowed', 405);
  let ctx;
  try { ctx = await requireUser(req); } catch (response) { return response as Response; }
  if (!testerIds.has(ctx.user.id)) return jsonError('tester_only', 403);

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) return jsonError('invalid_scenario', 400);
  const personaMode = ['requester', 'actor', 'deliveryId', 'scheduledAt'].some(key => Object.hasOwn(body, key));
  if (personaMode && !personaTesterIds.has(ctx.user.id)) return jsonError('tester_only', 403);
  if (personaMode && (typeof body.deliveryId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.deliveryId))) return jsonError('invalid_delivery_id', 400);
  const scenario = typeof body.scenario === 'string' ? body.scenario : '';
  const origin = Deno.env.get('APP_ORIGIN');
  const resendKey = Deno.env.get('RESEND_API_KEY');
  const from = Deno.env.get('NOTIFICATION_FROM_EMAIL');
  if (!origin || !/^https:\/\/[^/]+$/i.test(origin) || !resendKey || !from) {
    return jsonError('notification_sender_not_configured', 503);
  }
  const previews = personaMode ? personaEmailPreviews({ ...body, scenario }, origin) : testerEmailPreviews(scenario, origin);
  if (!previews) return jsonError('invalid_scenario', 400);

  const { data: profile, error: profileError } = await ctx.sb.from('profiles')
    .select('notification_email').eq('id', ctx.user.id).maybeSingle();
  if (profileError || !profile) return jsonError('profile_unavailable', 503);
  const email = profile.notification_email || ctx.user.email;
  const blockedDomains = (Deno.env.get('NOTIFICATION_BLOCKED_DOMAINS') || 'ment.invalid,dummy.ment.io,ment.io')
    .split(',').map(value => value.trim());
  if (!isDeliverableEmail(email, blockedDomains)) return jsonError('recipient_email_blocked', 400);

  try {
    if (!await enforceRateLimit(ctx.sb, 'tester-email-preview', ctx.user.id, 12, 3600)) return jsonError('rate_limited', 429);
  } catch { return jsonError('rate_limit_unavailable', 503); }

  let sent = 0;
  for (const preview of previews) {
    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { authorization: `Bearer ${resendKey}`, 'content-type': 'application/json',
          ...(personaMode ? { 'Idempotency-Key': `ment-persona/${ctx.user.id}/${body.deliveryId}/${sent}` } : {}),
        },
        body: JSON.stringify({ from, to: [email], subject: preview.subject, text: preview.text, html: preview.html }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) return jsonError(sent ? 'preview_partially_sent' : 'preview_delivery_failed', 503);
      sent++;
    } catch { return jsonError(sent ? 'preview_partially_sent' : 'preview_delivery_failed', 503); }
  }
  return jsonOk({ sent, email }, 202);
});
