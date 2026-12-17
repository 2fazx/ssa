import type { Job } from "bullmq";
import { prisma } from "./db";
import { enqueue, QUEUE_NOTIFICATIONS } from "./queue";

/**
 * Finds reminders whose episode airs within the next ten minutes, writes an
 * in-app notification per reminder, and queues a push for it.
 */
export async function processReminders(_job: Job): Promise<{ sent: number }> {
  const now = new Date();
  const horizon = new Date(now.getTime() + 10 * 60_000);
  const due = await prisma.reminder.findMany({
    where: {
      sentAt: null,
      scheduleEntry: { airAt: { gte: now, lte: horizon } }
    },
    include: {
      scheduleEntry: { include: { anime: { select: { title: true, slug: true } } } },
      profile: { select: { name: true, userId: true } }
    },
    take: 200
  });

  let sent = 0;
  for (const reminder of due) {
    const notification = await prisma.notification.create({
      data: {
        userId: reminder.profile.userId,
        type: "reminder",
        title: `${reminder.scheduleEntry.anime.title} is about to air`,
        body: `Episode ${reminder.scheduleEntry.episodeNumber} airs soon. Tap to watch.`,
        href: `/watch/${reminder.scheduleEntry.anime.slug}`
      }
    });
    await prisma.reminder.update({ where: { id: reminder.id }, data: { sentAt: new Date() } });
    const subscriptions = await prisma.pushSubscription.count({ where: { userId: reminder.profile.userId } });
    if (subscriptions > 0) {
      await enqueue(QUEUE_NOTIFICATIONS, "push", { notificationId: notification.id }).catch(() => undefined);
    }
    sent += 1;
  }
  return { sent };
}
