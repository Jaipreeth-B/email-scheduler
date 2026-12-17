import prisma from '../prismaClient';
import { emailQueue, enqueueEmailJobs } from './emailQueue';

/** A row stuck in SENDING longer than this, with no live BullMQ job, was abandoned. */
const ABANDONED_SENDING_MS = 10 * 60 * 1000;

/**
 * Make Redis agree with Postgres. Runs at worker start and every few minutes.
 *
 * 1. Every PENDING/SCHEDULED row must have a BullMQ job. That can stop being
 *    true if the API crashed between committing rows and enqueueing them, or
 *    if the Redis data was lost. The BullMQ jobId is the row id, and re-adding
 *    an existing jobId is a no-op, so this step is always safe.
 *
 * 2. A row in SENDING whose BullMQ job is gone or failed means a worker died
 *    mid-send and BullMQ gave up on the stalled job (it does that without a
 *    'failed' event). We mark it FAILED rather than re-sending, because the
 *    email may already have been delivered.
 */
export async function reconcileQueue(): Promise<{ reEnqueued: number; markedFailed: number }> {
  const BATCH = 1000;
  let cursor: string | undefined;
  let reEnqueued = 0;

  for (;;) {
    const rows = await prisma.emailJob.findMany({
      where: { status: { in: ['PENDING', 'SCHEDULED'] } },
      select: { id: true, scheduledAt: true },
      orderBy: { id: 'asc' },
      take: BATCH,
      ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
    });
    if (rows.length === 0) break;

    await enqueueEmailJobs(rows);
    reEnqueued += rows.length;
    cursor = rows[rows.length - 1].id;
    if (rows.length < BATCH) break;
  }

  const stuck = await prisma.emailJob.findMany({
    where: { status: 'SENDING', updatedAt: { lt: new Date(Date.now() - ABANDONED_SENDING_MS) } },
    select: { id: true },
    take: 500,
  });

  let markedFailed = 0;
  for (const { id } of stuck) {
    const state = await emailQueue.getJobState(id);
    if (state === 'unknown' || state === 'failed' || state === 'completed') {
      const { count } = await prisma.emailJob.updateMany({
        where: { id, status: 'SENDING' },
        data: {
          status: 'FAILED',
          failedReason: 'Worker stopped while sending; not retried to avoid a duplicate email.',
        },
      });
      markedFailed += count;
    }
  }

  return { reEnqueued, markedFailed };
}
