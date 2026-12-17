import { Queue } from "bullmq";
import Redis from "ioredis";
import { env } from "./env";

export const QUEUE_TRANSCODE = "ssa-transcode";
export const QUEUE_INGEST = "ssa-ingest";
export const QUEUE_NOTIFICATIONS = "ssa-notifications";

export const connection = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });

const queues = new Map<string, Queue>();

export function queueFor(name: string): Queue {
  let queue = queues.get(name);
  if (!queue) {
    queue = new Queue(name, {
      connection,
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: "exponential", delay: 2_000 },
        removeOnComplete: 500,
        removeOnFail: 1_000
      }
    });
    queues.set(name, queue);
  }
  return queue;
}

export async function enqueue(name: string, jobName: string, data: Record<string, unknown>): Promise<string> {
  const job = await queueFor(name).add(jobName, data);
  return String(job.id);
}

export async function closeQueues(): Promise<void> {
  await Promise.all([...queues.values()].map((queue) => queue.close().catch(() => undefined)));
  queues.clear();
}
