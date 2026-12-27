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

function oneOf<T extends string>(name: string, allowed: readonly T[], fallback: T): T {
  const raw = process.env[name]?.trim() || fallback;
  if (!allowed.includes(raw as T)) {
    throw new Error(`Environment variable ${name} must be one of: ${allowed.join(', ')} (got "${raw}")`);
  }
  return raw as T;
}

/**
 * Hosted Redis gives you one URL (REDIS_URL); local Docker uses REDIS_HOST/PORT.
 * `rediss://` (two s) means TLS, with the server's certificate verified.
 */
function redisFromEnv() {
  const raw = process.env.REDIS_URL?.trim();
  if (!raw) {
    return {
      host: process.env.REDIS_HOST || 'localhost',
      port: intFromEnv('REDIS_PORT', 6379, 1),
      password: process.env.REDIS_PASSWORD || undefined,
    };
  }
  if (!/^rediss?:\/\//.test(raw) || !URL.canParse(raw)) {
    throw new Error('REDIS_URL must look like redis://host:6379 or rediss://user:password@host:6379');
  }
  const url = new URL(raw);
  return {
    host: url.hostname,
    port: Number(url.port) || 6379,
    username: decodeURIComponent(url.username) || undefined,
    password: decodeURIComponent(url.password) || undefined,
    ...(url.protocol === 'rediss:' ? { tls: {} } : {}),
  };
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

// "smtp": SMTP_* settings, or a throw-away Ethereal inbox if they are empty.
// "brevo": Brevo's HTTP API, which delivers to real inboxes.
const emailProvider = oneOf('EMAIL_PROVIDER', ['smtp', 'brevo'], 'smtp');
// "primary": the normal worker. "fallback": only sends while Brevo's daily quota is used up.
const workerRole = oneOf('WORKER_ROLE', ['primary', 'fallback'], 'primary');

if (emailProvider === 'brevo' && !(process.env.BREVO_API_KEY && process.env.BREVO_SENDER_EMAIL)) {
  throw new Error('EMAIL_PROVIDER=brevo needs BREVO_API_KEY and BREVO_SENDER_EMAIL');
}
if (workerRole === 'fallback' && emailProvider === 'brevo') {
  throw new Error('WORKER_ROLE=fallback takes over when Brevo runs out, so it must use EMAIL_PROVIDER=smtp');
}

export const config = {
<<<<<<< HEAD
  port: process.env.PORT || 3001,
  redis: {
    url: process.env.REDIS_URL,
    host: process.env.REDIS_HOST || 'localhost',
    port: parseInt(process.env.REDIS_PORT || '6379'),
=======
  isProduction,
  port: intFromEnv('PORT', 3001, 1),
  databaseUrl: process.env.DATABASE_URL ?? '',
  /** Connections per process. Hosted Postgres plans allow only a few in total. */
  databasePoolMax: intFromEnv('DATABASE_POOL_MAX', 5, 1),
  redis: redisFromEnv(),
  emailProvider,
  workerRole,
  /** Run the worker inside the API process (for hosts without free background workers). */
  runWorkerInApi: process.env.RUN_WORKER_IN_API === 'true',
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
  brevo: {
    apiUrl: process.env.BREVO_API_URL || 'https://api.brevo.com/v3/smtp/email',
    apiKey: process.env.BREVO_API_KEY || '',
    senderEmail: process.env.BREVO_SENDER_EMAIL || '',
    senderName: process.env.BREVO_SENDER_NAME || 'Email Scheduler : Demo',
    /** Emails per UTC day through Brevo before the fallback worker takes over. */
    dailyLimit: intFromEnv('BREVO_DAILY_LIMIT', 300, 1),
  },
  smtp: {
    host: process.env.SMTP_HOST || '',
    port: intFromEnv('SMTP_PORT', 587, 1),
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
>>>>>>> local-working-version
  },
};

export type RedisConnectionOptions = typeof config.redis;
