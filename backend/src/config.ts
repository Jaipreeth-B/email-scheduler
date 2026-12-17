import 'dotenv/config';

function intFromEnv(name: string, fallback: number, min = 0): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < min) {
    throw new Error(`Environment variable ${name} must be an integer >= ${min} (got "${raw}")`);
  }
  return parsed;
}

const isProduction = process.env.NODE_ENV === 'production';

// Shared secret between the Next.js server (BFF proxy) and this API.
// In development a well-known default keeps "clone and run" working; in
// production it is mandatory.
const DEV_INTERNAL_API_KEY = 'dev-internal-api-key-change-me';
const internalApiKey = process.env.INTERNAL_API_KEY || (isProduction ? '' : DEV_INTERNAL_API_KEY);
if (!internalApiKey) {
  throw new Error('INTERNAL_API_KEY must be set when NODE_ENV=production');
}

export const config = {
  isProduction,
  port: intFromEnv('PORT', 3001, 1),
  databaseUrl: process.env.DATABASE_URL ?? '',
  redis: {
    host: process.env.REDIS_HOST || 'localhost',
    port: intFromEnv('REDIS_PORT', 6379, 1),
    password: process.env.REDIS_PASSWORD || undefined,
  },
  queueName: 'email-queue',
  workerConcurrency: intFromEnv('WORKER_CONCURRENCY', 5, 1),
  /** How many times BullMQ tries to send one email before marking it FAILED. */
  jobAttempts: intFromEnv('JOB_ATTEMPTS', 3, 1),
  /** Base delay for exponential retry back-off (ms). */
  jobBackoffMs: intFromEnv('JOB_BACKOFF_MS', 30_000, 0),
  /** Upper bound on leads accepted in one campaign request. */
  maxLeadsPerCampaign: intFromEnv('MAX_LEADS_PER_CAMPAIGN', 10_000, 1),
  internalApiKey,
  usingDevApiKey: internalApiKey === DEV_INTERNAL_API_KEY,
  smtp: {
    host: process.env.SMTP_HOST || '',
    port: intFromEnv('SMTP_PORT', 587, 1),
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
  },
};

export type RedisConnectionOptions = typeof config.redis;
