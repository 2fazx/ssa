import { prisma } from "../db";
import { enqueue, QUEUE_NOTIFICATIONS } from "../queue";

export interface NotificationInput {
  userId: string;
  type: string;
  title: string;
  body: string;
  href?: string | null;
}

export async function notifyUser(input: NotificationInput) {
  const row = await prisma.notification.create({
    data: {
      userId: input.userId,
      type: input.type,
      title: input.title,
      body: input.body,
      href: input.href ?? null
    }
  });
  const subscriptions = await prisma.pushSubscription.count({ where: { userId: input.userId } });
  if (subscriptions > 0) {
    await enqueue(QUEUE_NOTIFICATIONS, "push", { notificationId: row.id }).catch(() => undefined);
  }
  return row;
}

export async function notifyProfile(profileId: string, input: Omit<NotificationInput, "userId">) {
  const profile = await prisma.profile.findUnique({ where: { id: profileId }, select: { userId: true } });
  if (!profile) return null;
  return notifyUser({ ...input, userId: profile.userId });
}
