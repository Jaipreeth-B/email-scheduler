import { randomUUID } from 'node:crypto';
import { Router, Request, Response } from 'express';
import { z } from 'zod';
import prisma from '../prismaClient';
import { config } from '../config';
import { assertQueueReachable, enqueueEmailJobs, removeEmailJobs, withTimeout } from '../queue/emailQueue';
import type { AuthUser } from '../middleware/auth';

const router = Router();

const createCampaignSchema = z.object({
  subject: z.string().trim().min(1, 'Subject is required').max(998),
  body: z.string().trim().min(1, 'Body is required').max(100_000),
  leads: z
    .array(z.string().trim().toLowerCase().pipe(z.email('Invalid email address')))
    .min(1, 'Add at least one lead')
    .max(config.maxLeadsPerCampaign, `At most ${config.maxLeadsPerCampaign} leads per campaign`),
  scheduledAt: z.coerce.date({ error: 'must be a valid date/time (ISO 8601)' }),
  delayMinutes: z.coerce.number().min(0).max(24 * 60).default(0),
  hourlyLimit: z.coerce.number().int().min(1).max(100_000).default(100),
});

/** Create the user row on first use, keeping name/email in sync with the Google profile. */
async function ensureUser(user: AuthUser) {
  try {
    return await prisma.user.upsert({
      where: { id: user.id },
      create: { id: user.id, email: user.email, name: user.name },
      update: { name: user.name ?? undefined },
    });
  } catch (err) {
    // Unique email collision with another user row: keep going without the email.
    if ((err as { code?: string }).code === 'P2002') {
      return prisma.user.upsert({
        where: { id: user.id },
        create: { id: user.id, name: user.name },
        update: {},
      });
    }
    throw err;
  }
}

// POST /api/campaigns: create a campaign and schedule one email per lead.
router.post('/', async (req: Request, res: Response): Promise<void> => {
  const parsed = createCampaignSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
    });
    return;
  }

  const { subject, body, scheduledAt, delayMinutes, hourlyLimit } = parsed.data;
  const leads = [...new Set(parsed.data.leads)]; // de-duplicate recipients
  // Check Redis BEFORE writing anything, so "Redis is down" is a fast, clean 503.
  try {
    await assertQueueReachable();
  } catch {
    res.status(503).json({ error: 'Queue is unavailable (is Redis running?). Nothing was scheduled.' });
    return;
  }

  const authUser = req.user!;
  const user = await ensureUser(authUser);

  // The rate limit is per sender. The sender is the signed-in user's address.
  // The SMTP transport (Ethereal by default) relays it.
  const senderEmail = user.email ?? `${user.id}@users.email-scheduler.local`;
  const delaySeconds = Math.round(delayMinutes * 60);
  const startMs = scheduledAt.getTime();

  const jobs = leads.map((recipient, i) => ({
    id: randomUUID(),
    recipient,
    scheduledAt: new Date(startMs + i * delaySeconds * 1000),
  }));

  // 1) Write the campaign and all of its rows in ONE transaction: either all exist or none do.
  const campaign = await prisma.$transaction(async (tx) => {
    const created = await tx.campaign.create({
      data: { userId: user.id, subject, body, startTime: scheduledAt, delaySeconds, hourlyLimit, senderEmail },
    });
    await tx.emailJob.createMany({
      data: jobs.map((j) => ({ ...j, campaignId: created.id, status: 'PENDING' as const })),
    });
    return created;
  });

  // 2) Push them to Redis.
  try {
    await withTimeout(enqueueEmailJobs(jobs), 15_000, 'Enqueue');
  } catch (err) {
    // Redis failed part-way. Earlier chunks may already be queued, and emails
    // due "now" may already be sending. Cancel every row that has not started
    // (the worker skips FAILED rows), keep the rest, and report honestly.
    console.error('Enqueue failed for campaign', campaign.id, err);
    const { count: cancelled } = await prisma.emailJob.updateMany({
      where: { campaignId: campaign.id, status: 'PENDING' },
      data: { status: 'FAILED', failedReason: 'Not scheduled: the queue (Redis) was unavailable.' },
    });
    await removeEmailJobs(jobs.map((j) => j.id));
    const started = jobs.length - cancelled;
    res.status(503).json({
      error:
        `Queue became unavailable while scheduling. ${cancelled} email(s) were cancelled` +
        (started > 0 ? `; ${started} had already started sending.` : '.'),
    });
    return;
  }

  // 3) PENDING -> SCHEDULED. The status guard means we never overwrite a row
  //    the worker has already picked up (SENDING/SENT).
  await prisma.emailJob.updateMany({
    where: { campaignId: campaign.id, status: 'PENDING' },
    data: { status: 'SCHEDULED' },
  });

  res.status(201).json({
    message: 'Campaign created and emails scheduled',
    campaignId: campaign.id,
    totalScheduled: jobs.length,
    duplicatesRemoved: parsed.data.leads.length - leads.length,
    senderEmail,
  });
});

// GET /api/campaigns: the current user's campaigns with per-status counts.
router.get('/', async (req: Request, res: Response) => {
  const campaigns = await prisma.campaign.findMany({
    where: { userId: req.user!.id },
    include: { _count: { select: { emailJobs: true } } },
    orderBy: { createdAt: 'desc' },
    take: 100,
  });

  const counts = await prisma.emailJob.groupBy({
    by: ['campaignId', 'status'],
    where: { campaignId: { in: campaigns.map((c) => c.id) } },
    _count: { _all: true },
  });

  res.json(
    campaigns.map((c) => ({
      ...c,
      statusCounts: Object.fromEntries(
        counts.filter((x) => x.campaignId === c.id).map((x) => [x.status, x._count._all])
      ),
    }))
  );
});

export default router;
