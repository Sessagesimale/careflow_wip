import { NextRequest, NextResponse } from 'next/server';
import webpush from 'web-push';
import { listPushSubscriptions, savePushSubscription } from '@/lib/dataStore';

function configureVapidIfAvailable(): boolean {
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  const subj = process.env.VAPID_SUBJECT || 'mailto:alerts@careflow.example.com';
  if (pub && priv) {
    webpush.setVapidDetails(subj, pub, priv);
    return true;
  }
  return false;
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { endpoint, keys } = body as {
      endpoint: string;
      keys?: { p256dh: string; auth: string };
    };
    if (!endpoint || !keys?.p256dh || !keys?.auth) {
      return NextResponse.json({ error: 'Sottoscrizione push incompleta' }, { status: 400 });
    }
    await savePushSubscription({
      endpoint,
      p256dh: keys.p256dh,
      auth: keys.auth,
      userAgent: req.headers.get('user-agent') || undefined,
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Push subscribe error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PUT() {
  try {
    const hasVapid = configureVapidIfAvailable();
    const subs = await listPushSubscriptions();
    if (!hasVapid || subs.length === 0) {
      return NextResponse.json({
        ok: true,
        simulatedLocally: true,
        message: hasVapid
          ? 'Nessun dispositivo registrato per Web Push remoto; mostra notifica locale SW.'
          : 'Chiavi VAPID non configurate in .env; esegui "npm run vapid:generate" per push remoti. Notifica locale inviata.',
      });
    }

    let delivered = 0;
    for (const s of subs) {
      try {
        await webpush.sendNotification(
          {
            endpoint: s.endpoint,
            keys: { p256dh: s.p256dh, auth: s.auth },
          },
          JSON.stringify({
            title: 'CareFlow • Test Notifica iOS',
            body: 'Le notifiche Web Push native sono attive correttamente!',
            tag: 'careflow-test',
            url: '/',
          })
        );
        delivered++;
      } catch {
        // Ignore stale endpoints
      }
    }
    return NextResponse.json({ ok: true, delivered });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Push test failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
