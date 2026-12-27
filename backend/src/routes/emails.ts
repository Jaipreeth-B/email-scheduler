import { Router, Request, Response } from 'express';
import prisma from '../prismaClient';
import type { Prisma } from '../../generated/prisma';

const router = Router();

function limitFrom(req: Request): number {
  const n = Number(req.query.limit);
  return Number.isInteger(n) && n > 0 ? Math.min(n, 500) : 200;
}

// GET /api/emails/scheduled: not finished yet (pending, scheduled, in flight)
router.get('/scheduled', async (req: Request, res: Response) => {
  const where: Prisma.EmailJobWhereInput = {
    status: { in: ['PENDING', 'SCHEDULED', 'SENDING'] },
    campaign: { userId: req.user!.id },
  };
  const [emails, total] = await Promise.all([
    prisma.emailJob.findMany({
      where,
      include: { campaign: { select: { subject: true } } },
      orderBy: { scheduledAt: 'asc' },
      take: limitFrom(req),
    }),
    prisma.emailJob.count({ where }),
  ]);
  // The list is capped; the header tells the UI how many exist in total.
  res.setHeader('X-Total-Count', String(total));

  const now = Date.now();
  res.json(
    emails.map((job) => ({
      ...job,
      // A SCHEDULED email whose time has passed is waiting on the hourly
      // limit (or on a stopped worker), so the UI calls it "RATE LIMITED".
      displayStatus:
        job.status === 'SCHEDULED' && job.scheduledAt.getTime() < now - 5_000 ? 'RATE LIMITED' : job.status,
    }))
  );
});

// GET /api/emails/sent: finished (sent or permanently failed), newest first
router.get('/sent', async (req: Request, res: Response) => {
  const where: Prisma.EmailJobWhereInput = {
    status: { in: ['SENT', 'FAILED'] },
    campaign: { userId: req.user!.id },
  };
  const [emails, total] = await Promise.all([
    prisma.emailJob.findMany({
      where,
      include: { campaign: { select: { subject: true } } },
      // FAILED rows have no sentAt. Order by updatedAt so they sit in time
      // order with the sent ones instead of all floating to the top.
      orderBy: [{ updatedAt: 'desc' }],
      take: limitFrom(req),
    }),
    prisma.emailJob.count({ where }),
  ]);
  res.setHeader('X-Total-Count', String(total));
  res.json(emails);
});

export default router;
