import { Queue, type JobsOptions } from "bullmq";
import { redis } from "./redis";
import { fail } from "./errors";

export const QUEUE_TRANSCODE = "ssa-transcode";
export const QUEUE_INGEST = "ssa-ingest";
export const QUEUE_NOTIFICATIONS = "ssa-notifications";

const defaultJobOptions: JobsOptions = {
  attempts: 3,
  backoff: { type: "exponential", delay: 2_000 },
  removeOnComplete: 500,
  removeOnFail: 1_000
};

const queues = new Map<string, Queue>();

export function queueFor(name: string): Queue {
  let queue = queues.get(name);
  if (!queue) {
    queue = new Queue(name, { connection: redis, defaultJobOptions });
    queues.set(name, queue);
  }
  return queue;
}

export async function enqueue<T extends Record<string, unknown>>(name: string, jobName: string, data: T): Promise<string> {
  try {
    const job = await queueFor(name).add(jobName, data);
    return String(job.id);
  } catch (error) {
    throw fail.unavailable(`Job queue is unavailable: ${(error as Error).message}`, "queue_unavailable");
  }
}

export async function closeQueues(): Promise<void> {
  await Promise.all([...queues.values()].map((queue) => queue.close().catch(() => undefined)));
  queues.clear();
}
