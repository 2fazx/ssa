import { Worker } from "bullmq";
import { env } from "./env";
import { prisma } from "./db";
import { connection, QUEUE_INGEST, QUEUE_NOTIFICATIONS, QUEUE_TRANSCODE, closeQueues, queueFor } from "./queue";
import { processTranscode } from "./transcode";
import { processPush } from "./notifications";
import { processIngest } from "./ingest";
import { processReminders } from "./reminders";

async function main(): Promise<void> {
  const transcodeWorker = new Worker(QUEUE_TRANSCODE, (job) => processTranscode(job), {
    connection,
    concurrency: 1,
    lockDuration: 30 * 60_000
  });
  const notificationWorker = new Worker(QUEUE_NOTIFICATIONS, (job) => processPush(job), {
    connection,
    concurrency: 5
  });
  const ingestWorker = new Worker(
    QUEUE_INGEST,
    async (job) => {
      if (job.name === "reminders") return processReminders(job);
      return processIngest(job);
    },
    { connection, concurrency: 1 }
  );

  for (const worker of [transcodeWorker, notificationWorker, ingestWorker]) {
    worker.on("failed", (job, error) => {
      console.error(`[worker] ${worker.name} job ${job?.id ?? "?"} failed:`, error.message);
    });
    worker.on("completed", (job) => {
      if (env.NODE_ENV !== "production") console.log(`[worker] ${worker.name} job ${job.id} done`);
    });
  }

  // Repeatable schedules: nightly AniList schedule sync + minute reminder sweep.
  await queueFor(QUEUE_INGEST).upsertJobScheduler(
    "nightly-ingest",
    { pattern: "0 3 * * *", tz: "UTC" },
    { name: "ingest", data: {} }
  );
  await queueFor(QUEUE_INGEST).upsertJobScheduler(
    "reminder-sweep",
    { every: 60_000 },
    { name: "reminders", data: {} }
  );

  const shutdown = async (signal: string) => {
    console.log(`[worker] ${signal} received, shutting down`);
    await Promise.all([transcodeWorker.close(), notificationWorker.close(), ingestWorker.close()]).catch(() => undefined);
    await closeQueues().catch(() => undefined);
    await prisma.$disconnect().catch(() => undefined);
    await connection.quit().catch(() => undefined);
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));

  console.log("[worker] transcode, ingest, notifications online");
}

main().catch(async (error) => {
  console.error("[worker] fatal:", error);
  await prisma.$disconnect().catch(() => undefined);
  process.exit(1);
});
