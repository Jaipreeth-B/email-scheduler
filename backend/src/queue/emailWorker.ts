import { Worker, Job, DelayedError } from 'bullmq';
import Redis from 'ioredis';
import { config } from '../config';
import prisma, { disconnectDatabase } from '../prismaClient';
import { BrevoQuotaError, sendEmail, type SendResult } from '../mailer';
import { emailQueue, type EmailJobData } from './emailQueue';
import { isBrevoExhausted, markBrevoExhausted, takeBrevoSlot } from './brevoQuota';
import { nextAttemptAt, releaseSendSlot, tryAcquireSendSlot } from './rateLimiter';
import { reconcileQueue } from './reconcile';

// Separate Redis connection for the rate limiter. BullMQ manages its own.
const redis = new Redis({ ...config.redis, maxRetriesPerRequest: null });

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Read the row id from a job. Returns null for malformed data, e.g. jobs left
 * in Redis by an older version of this app ({ jobId, recipient, ... }).
 * NEVER pass an undefined id to Prisma: `where: { id: undefined }` means
 * "no filter" and would match every row.
 */
function rowIdOf(job: Job<EmailJobData> | undefined): string | null {
  const data = job?.data as Partial<EmailJobData> & { jobId?: unknown } | undefined;
  const id = data?.emailJobId ?? data?.jobId;
  return typeof id === 'string' && id.length > 0 ? id : null;
}

/** How soon a job we cannot send right now becomes available to the other worker. */
const HANDOVER_DELAY_MS = 3_000;

/**
 * Stop taking jobs and put this one back on the queue, for the worker whose
 * turn it is. Like the hourly limit, this does not count as a failed attempt.
 */
async function handOver(job: Job<EmailJobData>): Promise<never> {
  await emailWorker.pause(true); // true = don't wait for active jobs; we ARE one
  await job.moveToDelayed(Date.now() + HANDOVER_DELAY_MS, job.token);
  throw new DelayedError();
}

async function processEmail(job: Job<EmailJobData>): Promise<void> {
  const emailJobId = rowIdOf(job);
  if (!emailJobId) {
    console.warn(`[worker] Job ${job.id} has no email row id in its data. Skipping.`);
    return;
  }

  // Postgres is the source of truth. Load the row and its campaign.
  const row = await prisma.emailJob.findUnique({
    where: { id: emailJobId },
    include: {
      campaign: {
        select: { subject: true, body: true, senderEmail: true, hourlyLimit: true, delaySeconds: true },
      },
    },
  });

  if (!row) {
    console.warn(`[worker] EmailJob ${emailJobId} no longer exists (campaign deleted?). Skipping.`);
    return;
  }

  // IDEMPOTENCY: never re-send something already finished.
  if (row.status === 'SENT' || row.status === 'FAILED') {
    console.log(`[worker] EmailJob ${emailJobId} is already ${row.status}. Skipping.`);
    return;
  }

  const { campaign } = row;

  // The fallback only sends while Brevo's quota is used up (see brevoQuota.ts).
  if (config.workerRole === 'fallback' && !(await isBrevoExhausted(redis))) return handOver(job);

  // RATE LIMIT: atomic per-sender hourly counter in Redis.
  const allowed = await tryAcquireSendSlot(redis, campaign.senderEmail, campaign.hourlyLimit);
  if (!allowed) {
    const retryAt = nextAttemptAt(new Date(), row.scheduledAt, campaign.delaySeconds);
    console.log(
      `[worker] Sender ${campaign.senderEmail} hit ${campaign.hourlyLimit}/h. ` +
        `Re-delaying ${emailJobId} until ${new Date(retryAt).toISOString()}.`
    );
    // Move the job back to the delayed set instead of failing it. Throwing
    // DelayedError tells BullMQ we moved it ourselves, so it must not
    // complete/fail the job (and it does not count as a failed attempt).
    await job.moveToDelayed(retryAt, job.token);
    throw new DelayedError();
  }

  // DAILY QUOTA: Brevo's free plan has a daily limit. When it is used up, leave
  // the job for the fallback worker, or for tomorrow if that one isn't running.
  if (config.emailProvider === 'brevo' && !(await takeBrevoSlot(redis))) {
    await releaseSendSlot(redis, campaign.senderEmail);
    return handOver(job);
  }

  // Mark as SENDING before the SMTP call. If we crash after SMTP accepts the
  // message but before we write SENT, BullMQ's stalled-job recovery will run
  // the job again, so delivery is "at least once", never "lost".
  await prisma.emailJob.update({
    where: { id: emailJobId },
    data: { status: 'SENDING' },
  });

  let result: SendResult;
  try {
    result = await sendEmail({
      senderEmail: campaign.senderEmail,
      to: row.recipient,
      subject: campaign.subject,
      text: campaign.body,
    });
  } catch (err) {
    if (err instanceof BrevoQuotaError) {
      console.warn(`[worker] ${err.message}. Leaving ${emailJobId} for the fallback worker.`);
      await markBrevoExhausted(redis);
      await releaseSendSlot(redis, campaign.senderEmail);
      await prisma.emailJob.update({ where: { id: emailJobId }, data: { status: 'SCHEDULED' } });
      return handOver(job);
    }
    const isFinalAttempt = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
    console.error(
      `[worker] Send to ${row.recipient} failed (attempt ${job.attemptsMade + 1}/${job.opts.attempts ?? 1}): ${errorMessage(err)}`
    );
    // Final attempt -> FAILED. Otherwise go back to SCHEDULED; BullMQ retries with back-off.
    await prisma.emailJob.update({
      where: { id: emailJobId },
      data: { status: isFinalAttempt ? 'FAILED' : 'SCHEDULED', failedReason: errorMessage(err) },
    });
    throw err;
  }

  // The email is out. Do NOT rethrow from here on, or BullMQ would retry and
  // send it twice.
  try {
    await prisma.emailJob.update({
      where: { id: emailJobId },
      data: { status: 'SENT', sentAt: new Date(), failedReason: null },
    });
  } catch (err) {
    console.error(`[worker] Email ${emailJobId} was sent but marking it SENT failed: ${errorMessage(err)}`);
  }

  const { messageId, previewUrl } = result;
  console.log(
    `[worker] Sent ${emailJobId} to ${row.recipient} (${messageId})${previewUrl ? ` preview: ${previewUrl}` : ''}`
  );
}

export const emailWorker = new Worker<EmailJobData>(config.queueName, processEmail, {
  connection: { ...config.redis },
  concurrency: config.workerConcurrency,
  autorun: false,
});

emailWorker.on('failed', async (job, err) => {
  const emailJobId = rowIdOf(job);
  if (!job || !emailJobId) return;
  const attempts = job.opts.attempts ?? 1;
  if (job.attemptsMade < attempts) return; // will be retried
  console.error(`[worker] Job ${job.id} permanently failed: ${err.message}`);
  // Covers failures that never reached our catch block (e.g. a DB error).
  // Never overwrite a row that was actually sent.
  try {
    await prisma.emailJob.updateMany({
      where: { id: emailJobId, status: { notIn: ['SENT', 'FAILED'] } },
      data: { status: 'FAILED', failedReason: err.message },
    });
  } catch (dbErr) {
    console.error(`[worker] Could not mark ${job.id} FAILED: ${errorMessage(dbErr)}`);
  }
});

// A job "stalls" when the worker holding it died (crash, kill, tsx restart).
// BullMQ re-runs it; after too many stalls it fails the job WITHOUT a
// 'failed' event. The periodic reconcile below cleans up those rows.
emailWorker.on('stalled', (jobId) => {
  console.warn(`[worker] Job ${jobId} stalled (a worker died mid-job); BullMQ will recover it.`);
});

emailWorker.on('error', (err) => {
  console.error('[worker] Worker error:', errorMessage(err));
});

const RECONCILE_EVERY_MS = 5 * 60 * 1000;

async function runReconcile() {
  const { reEnqueued, markedFailed } = await reconcileQueue();
  if (reEnqueued > 0) console.log(`[worker] Reconcile: re-enqueued ${reEnqueued} pending/scheduled email(s).`);
  if (markedFailed > 0) console.log(`[worker] Reconcile: marked ${markedFailed} abandoned SENDING email(s) FAILED.`);
}

const ROLE_CHECK_EVERY_MS = 5_000;

/** Pause or resume this worker depending on whose turn it is to send. */
async function applyRole(): Promise<void> {
  if (config.workerRole === 'primary' && config.emailProvider !== 'brevo') return; // always on
  const exhausted = await isBrevoExhausted(redis);
  const shouldSend = config.workerRole === 'fallback' ? exhausted : !exhausted;
  if (shouldSend && emailWorker.isPaused()) {
    console.log(
      config.workerRole === 'fallback'
        ? '[worker] Brevo quota is used up: fallback is now sending.'
        : '[worker] Brevo quota is available: sending.'
    );
    await emailWorker.resume();
  } else if (!shouldSend && !emailWorker.isPaused()) {
    console.log(
      config.workerRole === 'fallback'
        ? '[worker] Brevo quota is available: fallback is on standby.'
        : '[worker] Brevo quota is used up: waiting for the fallback worker or the daily reset.'
    );
    await emailWorker.pause(true);
  }
}

let reconcileTimer: NodeJS.Timeout | undefined;
let roleTimer: NodeJS.Timeout | undefined;

/** Start sending. Call once per process. */
export async function startWorker(): Promise<void> {
  await runReconcile();
  reconcileTimer = setInterval(() => {
    runReconcile().catch((err) => console.error('[worker] Reconcile failed:', errorMessage(err)));
  }, RECONCILE_EVERY_MS);
  reconcileTimer.unref();

  // Decide whose turn it is BEFORE taking the first job. resume() starts a
  // paused worker; if it is not our turn, it just stays paused.
  await applyRole();
  roleTimer = setInterval(() => {
    applyRole().catch((err) => console.error('[worker] Quota check failed:', errorMessage(err)));
  }, ROLE_CHECK_EVERY_MS);
  roleTimer.unref();

  if (!emailWorker.isPaused()) {
    emailWorker.run().catch((err) => {
      console.error('[worker] Worker stopped unexpectedly:', err);
      process.exit(1);
    });
  }
  console.log(
    `[worker] Listening on "${config.queueName}" as ${config.workerRole}, sending with ` +
      `${config.emailProvider}, concurrency ${config.workerConcurrency}.`
  );
}

/** Finish in-flight jobs, then close the worker's Redis connections. */
export async function stopWorker(): Promise<void> {
  clearInterval(reconcileTimer);
  clearInterval(roleTimer);
  await emailWorker.close(); // waits for active jobs to finish
  redis.disconnect();
}

let shuttingDown = false;
async function gracefulShutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[worker] ${signal} received: finishing in-flight jobs...`);

  const forceExit = setTimeout(() => {
    console.error('[worker] Shutdown timed out, forcing exit.');
    process.exit(1);
  }, 30_000);
  forceExit.unref();

  try {
    await stopWorker();
    await emailQueue.close();
    await disconnectDatabase();
    console.log('[worker] Shutdown complete.');
    process.exit(0);
  } catch (err) {
    console.error('[worker] Error during shutdown:', err);
    process.exit(1);
  }
}

// Only when run directly (`npm run worker`). With RUN_WORKER_IN_API=true the API
// imports this file and handles start-up and shutdown itself.
if (require.main === module) {
  process.on('SIGTERM', () => void gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => void gracefulShutdown('SIGINT'));

  startWorker().catch((err) => {
    console.error('[worker] Failed to start:', err);
    process.exit(1);
  });
}
