import { createClient } from 'npm:@supabase/supabase-js@2';
import webPush from 'npm:web-push@3.6.7';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
};

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);

  const authorization = request.headers.get('Authorization');
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const publicKey = Deno.env.get('VAPID_PUBLIC_KEY');
  const privateKey = Deno.env.get('VAPID_PRIVATE_KEY');
  const subject = Deno.env.get('VAPID_SUBJECT');

  if (!authorization?.startsWith('Bearer ') || !supabaseUrl || !anonKey || !serviceRoleKey) {
    return json({ error: 'Authentication required.' }, 401);
  }
  if (!publicKey || !privateKey || !subject) {
    return json({ error: 'Push notifications are not configured.' }, 500);
  }

  const authClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: { user }, error: userError } = await authClient.auth.getUser(
    authorization.slice(7),
  );
  if (userError || !user) return json({ error: 'Authentication required.' }, 401);

  let body: {
    action?: unknown;
    leaves?: unknown;
  };
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid request.' }, 400);
  }
  if (
    (body.action !== 'added' && body.action !== 'removed') ||
    !Array.isArray(body.leaves) ||
    body.leaves.length === 0
  ) {
    return json({ error: 'Invalid notification.' }, 400);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: relationship, error: relationshipError } = await admin
    .from('user_relationships')
    .select('owner_id,partner_id')
    .eq('status', 'accepted')
    .or(`owner_id.eq.${user.id},partner_id.eq.${user.id}`)
    .limit(1)
    .maybeSingle();
  if (relationshipError || !relationship) return json({ error: 'No linked Duo.' }, 404);

  const partnerId = relationship.owner_id === user.id
    ? relationship.partner_id
    : relationship.owner_id;
  if (!partnerId) return json({ error: 'No linked Duo.' }, 404);

  const { data: subscriptions, error: subscriptionsError } = await admin
    .from('push_subscriptions')
    .select('endpoint,keys')
    .eq('user_id', partnerId);
  if (subscriptionsError) return json({ error: 'Could not load push subscriptions.' }, 500);

  const leaves = body.leaves.filter((leave): leave is {
    date: string;
    type: 'CP' | 'RTT';
    days: number;
  } => {
    if (typeof leave !== 'object' || leave === null) return false;
    const candidate = leave as Record<string, unknown>;
    return typeof candidate.date === 'string'
      && /^\d{4}-\d{2}-\d{2}$/.test(candidate.date)
      && (candidate.type === 'CP' || candidate.type === 'RTT')
      && typeof candidate.days === 'number';
  });
  if (leaves.length === 0) return json({ error: 'Invalid notification.' }, 400);

  const senderName = user.user_metadata?.display_name
    || user.user_metadata?.full_name
    || user.email
    || 'Votre duo';
  const first = leaves[0];
  const dates = leaves.map((leave) => leave.date).sort();
  const sameDate = dates.length === 1 || dates.every((date) => date === dates[0]);
  const dateLabel = sameDate
    ? `le ${dates[0].split('-').reverse().join('/')}`
    : `du ${dates[0].split('-').reverse().join('/')} au ${dates[dates.length - 1].split('-').reverse().join('/')}`;
  const types = [...new Set(leaves.map((leave) => leave.type))].join(' / ');
  const verb = body.action === 'added' ? 'a posé' : 'a retiré';
  const title = `${senderName} ${verb} ${types}`;
  const payload = {
    title,
    body: `${senderName} ${verb} ${types} ${dateLabel}.`,
    tag: `duo-leave-${body.action}-${dates[0]}`,
    url: '/',
  };

  webPush.setVapidDetails(subject, publicKey, privateKey);
  await Promise.allSettled((subscriptions ?? []).map(async (subscription) => {
    try {
      await webPush.sendNotification(
        {
          endpoint: subscription.endpoint,
          keys: subscription.keys,
        },
        JSON.stringify(payload),
      );
    } catch (error) {
      console.error('Push notification failed:', error);
    }
  }));

  return json({ sent: true });
});
