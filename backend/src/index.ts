import express, { type NextFunction, type Request, type Response } from 'express';
import { config } from './config';
import campaignRoutes from './routes/campaign';
import emailRoutes from './routes/emails';
import { requireUser } from './middleware/auth';
import { disconnectDatabase } from './prismaClient';
import { emailQueue } from './queue/emailQueue';

const app = express();

// No CORS middleware on purpose: browsers never call this API directly. The
// Next.js server proxies to it (see frontend/src/app/api/backend). Leaving
// CORS off means other websites cannot call it from a user's browser.
app.disable('x-powered-by');
// A CSV of 10k leads is ~350 KB of JSON, well above express' 100 KB default.
app.use(express.json({ limit: '5mb' }));

app.get('/health', (_req, res) => {
  res.json({ status: 'ok' });
});

app.use('/api/campaigns', requireUser, campaignRoutes);
app.use('/api/emails', requireUser, emailRoutes);

app.use((_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// Express 5 forwards rejected async handlers here. Always answer with JSON.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((err: Error & { status?: number; type?: string }, _req: Request, res: Response, _next: NextFunction) => {
  const status = err.status && err.status >= 400 && err.status < 600 ? err.status : 500;
  if (status >= 500) console.error('Unhandled API error:', err);
  const message =
    err.type === 'entity.too.large'
      ? 'Request too large (max 5 MB)'
      : err.type === 'entity.parse.failed'
        ? 'Malformed JSON body'
        : status >= 500
          ? 'Internal server error'
          : err.message;
  res.status(status).json({ error: message });
});

// With the public development key, only accept connections from this machine.
const host = process.env.HOST || (config.usingDevApiKey ? '127.0.0.1' : '0.0.0.0');
const server = app.listen(config.port, host, () => {
  console.log(`[api] Listening on http://${host}:${config.port}`);
  if (config.usingDevApiKey) {
    console.warn('[api] INTERNAL_API_KEY not set: using the development default, bound to 127.0.0.1 only.');
  }
});

// Free hosting has no background workers, so the worker can share this process.
// Imported only when needed: loading the file opens its Redis connections.
let stopWorker: (() => Promise<void>) | undefined;
if (config.runWorkerInApi) {
  import('./queue/emailWorker')
    .then(async (worker) => {
      stopWorker = worker.stopWorker;
      await worker.startWorker();
    })
    .catch((err) => {
      console.error('[api] The worker failed to start:', err);
      process.exit(1); // let the host restart us instead of running without a worker
    });
}

// Delayed jobs live in Redis, not in this process, so restarting the API never
// loses scheduled emails. The worker re-syncs Redis with Postgres on start.

let shuttingDown = false;
async function gracefulShutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[api] ${signal} received: closing HTTP server...`);

  const forceExit = setTimeout(() => {
    console.error('[api] Could not close connections in time, forcing exit.');
    process.exit(1);
  }, 25_000);
  forceExit.unref();

  try {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    await stopWorker?.();
    await emailQueue.close();
    await disconnectDatabase();
    console.log('[api] Shutdown complete.');
    process.exit(0);
  } catch (err) {
    console.error('[api] Error during shutdown:', err);
    process.exit(1);
  }
}

process.on('SIGTERM', () => void gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => void gracefulShutdown('SIGINT'));
