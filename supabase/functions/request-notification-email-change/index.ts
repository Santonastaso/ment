import { corsHeaders, jsonError, jsonOk, requireUser } from '../_shared/index.ts';
import { enforceRateLimit } from '../_shared/rate-limit.ts';
import { notificationEmail } from '../_shared/notification-content.mjs';

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const hex = (bytes: Uint8Array) => [...bytes].map(value => value.toString(16).padStart(2, '0')).join('');

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return jsonError('method_not_allowed', 405);
  let ctx;
  try { ctx = await requireUser(req); } catch (response) { return response as Response; }
  const body = await req.json().catch(() => ({}));
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (email.length > 254 || !EMAIL_RE.test(email)) return jsonError('invalid_email');
  const blocked = (Deno.env.get('NOTIFICATION_BLOCKED_DOMAINS') || 'ment.invalid,dummy.ment.io,ment.io')
    .split(',').map(value => value.trim().toLowerCase());
  const domain = email.slice(email.lastIndexOf('@') + 1);
  if (blocked.includes(domain) || /\.(invalid|test|example)$/.test(domain)) return jsonError('invalid_email');

  try {
    if (!await enforceRateLimit(ctx.sb, 'notification-email-change', ctx.user.id, 5, 3600)) {
      return jsonError('rate_limited', 429);
    }
  } catch { return jsonError('rate_limit_unavailable', 503); }

  const resendKey = Deno.env.get('RESEND_API_KEY');
  const from = Deno.env.get('NOTIFICATION_FROM_EMAIL');
  const origin = Deno.env.get('APP_ORIGIN');
  if (!resendKey || !from || !origin || !/^https:\/\/[^/]+$/i.test(origin)) {
    return jsonError('notification_sender_not_configured', 503);
  }

  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  const tokenHash = hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))));
  const { error: saveError } = await ctx.sb.from('notification_email_verifications').upsert({
    user_id: ctx.user.id, email, token_hash: tokenHash,
    expires_at: new Date(Date.now() + 30 * 60_000).toISOString(),
    created_at: new Date().toISOString(),
  });
  if (saveError) return jsonError('verification_save_failed', 500);

  try {
    const content = notificationEmail(
      'Confirm your MENT notification address',
      ['Confirm this address while signed in to MENT.', 'The link expires in 30 minutes. If you did not request this, you can ignore this email.'],
      'Confirm email address',
      `${origin}/profile?tab=availability#verify-notification-email=${token}`,
      origin,
    );
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${resendKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        from, to: [email], ...content,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error('delivery_failed');
  } catch {
    await ctx.sb.from('notification_email_verifications').delete()
      .eq('user_id', ctx.user.id).eq('token_hash', tokenHash);
    return jsonError('verification_delivery_failed', 503);
  }
  return jsonOk({ verification_sent: true }, 202);
});
