import { Queue, type JobsOptions } from 'bullmq';
import { config } from '../config';
import Redis from 'ioredis';

<<<<<<< HEAD
export const emailQueue = new Queue('email-queue', {
  connection: config.redis.url
    ? new Redis(config.redis.url, { maxRetriesPerRequest: null })
    : {
      host: config.redis.host,
      port: config.redis.port,
    },
=======
/**
 * Redis only carries a pointer to the database row. Postgres is the source of
 * truth for recipient, subject, body and status, so a job can never send
 * stale content and Redis memory stays small even for large campaigns.
 */
export interface EmailJobData {
  emailJobId: string;
}

export const emailQueue = new Queue<EmailJobData>(config.queueName, {
  connection: { ...config.redis },
>>>>>>> local-working-version
});

const ENQUEUE_CHUNK_SIZE = 500;

/**
 * BullMQ/ioredis wait (and reconnect) forever when Redis is down. For a
 * request/response API that means a hung request, so we put a time limit on
 * producer calls.
 */
<<<<<<< HEAD
export async function enqueueEmailJob(data: EmailJobData, scheduledAt: Date) {
  const delay = Math.max(0, scheduledAt.getTime() - Date.now());

  await emailQueue.add('send-email', data, {
    jobId: data.jobId, // Ensuring idempotency: BullMQ ignores if same jobId is already in the queue
    delay: delay,
    removeOnComplete: true,
    removeOnFail: false, // Keep failed jobs for debugging/retry
=======
export function withTimeout<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: NodeJS.Timeout;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} timed out after ${ms} ms`)), ms);
>>>>>>> local-working-version
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** Resolves if Redis answers within `ms`, otherwise rejects. */
export async function assertQueueReachable(ms = 3000): Promise<void> {
  await withTimeout(
    emailQueue.count(), // any cheap command proves Redis is reachable
    ms,
    'Redis check'
  );
}

function jobOptions(id: string, scheduledAt: Date): JobsOptions {
  return {
    // Using the DB id as the BullMQ jobId makes enqueueing idempotent:
    // adding a jobId that already exists in Redis is a no-op.
    jobId: id,
    delay: Math.max(0, scheduledAt.getTime() - Date.now()),
    attempts: config.jobAttempts,
    backoff: { type: 'exponential', delay: config.jobBackoffMs },
    removeOnComplete: true,
    // Keep failed jobs for a week for debugging, then let Redis reclaim them.
    removeOnFail: { age: 7 * 24 * 3600 },
  };
}

/** Enqueue many email jobs as delayed BullMQ jobs, in chunks, using addBulk. */
export async function enqueueEmailJobs(jobs: { id: string; scheduledAt: Date }[]): Promise<void> {
  for (let i = 0; i < jobs.length; i += ENQUEUE_CHUNK_SIZE) {
    const chunk = jobs.slice(i, i + ENQUEUE_CHUNK_SIZE);
    await emailQueue.addBulk(
      chunk.map((job) => ({
        name: 'send-email',
        data: { emailJobId: job.id },
        opts: jobOptions(job.id, job.scheduledAt),
      }))
    );
  }
}

/** Best-effort removal of queued jobs (used to roll back a failed campaign creation). */
export async function removeEmailJobs(ids: string[]): Promise<void> {
  await Promise.allSettled(ids.map((id) => emailQueue.remove(id)));
}
