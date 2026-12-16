import { NextRequest, NextResponse } from 'next/server';
import webpush from 'web-push';
import { listPushSubscriptions, processCronNotificationTick } from '@/lib/dataStore';

export async function GET(req: NextRequest) {
  try {
    const cronSecret = process.env.CRON_SECRET;
    if (cronSecret && process.env.NODE_ENV === 'production') {
      const authHeader = req.headers.get('authorization');
      if (authHeader !== `Bearer ${cronSecret}`) {
        return NextResponse.json({ error: 'Unauthorized cron request' }, { status: 401 });
      }
    }

    const alerts = await processCronNotificationTick(new Date());
    const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    const priv = process.env.VAPID_PRIVATE_KEY;
    const subj = process.env.VAPID_SUBJECT || 'mailto:alerts@careflow.example.com';

    let pushSentCount = 0;
    if (pub && priv && alerts.length > 0) {
      webpush.setVapidDetails(subj, pub, priv);
      const subs = await listPushSubscriptions();
      for (const alert of alerts) {
        for (const sub of subs) {
          try {
            await webpush.sendNotification(
              {
                endpoint: sub.endpoint,
                keys: { p256dh: sub.p256dh, auth: sub.auth },
              },
              JSON.stringify({
                ...alert,
                actions: [
                  { action: 'CONFIRM', title: '✅ Presa ora' },
                  { action: 'SNOOZE_30', title: '⏰ +30 minuti' },
                  { action: 'PICK_TIME', title: '🕒 Scegli orario' },
                ],
              })
            );
            pushSentCount++;
          } catch {
            // Ignore expired endpoint
          }
        }
      }
    }

    return NextResponse.json({
      ok: true,
      evaluatedAt: new Date().toISOString(),
      alertsTriggered: alerts.length,
      pushSentCount,
      alerts,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Cron worker error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export const POST = GET;
