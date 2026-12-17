import type { Job } from "bullmq";
import webpush from "web-push";
import { env } from "./env";
import { prisma } from "./db";

export interface PushJobData {
  notificationId: string;
}

let configured = false;

function configure(): boolean {
  if (configured) return true;
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return false;
  webpush.setVapidDetails(env.VAPID_SUBJECT, env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY);
  configured = true;
  return true;
}

export async function processPush(job: Job<PushJobData>): Promise<{ sent: number; removed: number }> {
  const notification = await prisma.notification.findUnique({
    where: { id: job.data.notificationId },
    include: { user: { include: { pushSubs: true } } }
  });
  if (!notification) return { sent: 0, removed: 0 };
  const subscriptions = notification.user.pushSubs;
  if (subscriptions.length === 0) return { sent: 0, removed: 0 };
  if (!configure()) {
    // Push is optional; in-app notifications still land.
    return { sent: 0, removed: 0 };
  }

  const payload = JSON.stringify({
    title: notification.title,
    body: notification.body,
    href: notification.href ?? "/",
    tag: notification.id
  });

  let sent = 0;
  let removed = 0;
  for (const subscription of subscriptions) {
    try {
      await webpush.sendNotification(
        {
          endpoint: subscription.endpoint,
          keys: { p256dh: subscription.p256dh, auth: subscription.auth }
        },
        payload,
        { TTL: 60 * 60 * 12, urgency: "normal" }
      );
      sent += 1;
    } catch (error) {
      const status = (error as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) {
        await prisma.pushSubscription.delete({ where: { id: subscription.id } }).catch(() => undefined);
        removed += 1;
      } else {
        console.warn("[push] send failed:", (error as Error).message);
      }
    }
  }
  return { sent, removed };
}
