import type Redis from 'ioredis';

/**
 * Fixed-window, per-sender hourly rate limiter backed by Redis.
 *
 * The check-and-increment runs as one Lua script, so Redis executes it
 * atomically. N concurrent workers (or N worker processes) can never push a
 * sender past its limit.
 */

const WINDOW_MS = 60 * 60 * 1000;
// Keep the counter a little longer than the window so a slow clock never
// resets it early.
const KEY_TTL_SECONDS = 3600 + 60;

// KEYS[1] = counter key, ARGV[1] = limit, ARGV[2] = ttl seconds
// Returns 1 if the send is allowed (and counted), 0 if the limit is reached.
const RATE_LIMIT_LUA = `
local current = tonumber(redis.call('GET', KEYS[1]) or '0')
if current < tonumber(ARGV[1]) then
  local n = redis.call('INCR', KEYS[1])
  if n == 1 then
    redis.call('EXPIRE', KEYS[1], tonumber(ARGV[2]))
  end
  return 1
end
return 0
`;

/** Start of the current UTC hour, in epoch ms. */
function windowStart(now: Date): number {
  return Math.floor(now.getTime() / WINDOW_MS) * WINDOW_MS;
}

export function rateLimitKey(senderEmail: string, now = new Date()): string {
  return `rate_limit:${senderEmail.toLowerCase()}:${windowStart(now)}`;
}

/** Atomically try to take one send slot for `senderEmail` in the current hour. */
export async function tryAcquireSendSlot(
  redis: Redis,
  senderEmail: string,
  hourlyLimit: number
): Promise<boolean> {
  const allowed = await redis.eval(
    RATE_LIMIT_LUA,
    1,
    rateLimitKey(senderEmail),
    hourlyLimit,
    KEY_TTL_SECONDS
  );
  return allowed === 1;
}

/** Give back a slot that was taken but not used. */
export async function releaseSendSlot(redis: Redis, senderEmail: string): Promise<void> {
  // Only if the counter still exists: at the turn of the hour, DECR would create
  // a new key at -1 that never expires.
  await redis.eval(
    "if redis.call('EXISTS', KEYS[1]) == 1 then redis.call('DECR', KEYS[1]) end return 0",
    1,
    rateLimitKey(senderEmail)
  );
}

/**
 * When a sender has used up its hourly limit, decide WHEN (epoch ms) a
 * throttled email should be tried again.
 *
 * @param now            current time
 * @param originalDueAt  when this email was originally scheduled for
 * @param delaySeconds   the campaign's configured gap between emails
 */
export function nextAttemptAt(now: Date, originalDueAt: Date, delaySeconds: number): number {
  const nextWindow = windowStart(now) + WINDOW_MS;

  // TODO(human): choose how throttled emails are spread across the next window.
  // Right now every throttled email wakes up at exactly HH:00:00, so a large
  // backlog hits SMTP as a burst (up to WORKER_CONCURRENCY at a time).
  void originalDueAt;
  void delaySeconds;
  return nextWindow;
}
