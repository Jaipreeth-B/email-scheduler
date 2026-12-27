import type Redis from 'ioredis';
import { config } from '../config';

/**
 * Tracks Brevo's daily free quota in Redis so that exactly one worker sends at
 * any time:
 *
 *   quota left  -> the PRIMARY worker (cloud) sends through Brevo
 *   quota used  -> the FALLBACK worker (your PC) sends through SMTP/Ethereal
 *
 * Both workers only look at one flag, EXHAUSTED_KEY. It expires by itself,
 * which hands sending back to the primary.
 */
const EXHAUSTED_KEY = 'brevo:exhausted';
const COUNT_TTL_SECONDS = 48 * 3600;
/** After Brevo itself says "no credits", wait this long before trying it again. */
const REJECTED_RETRY_SECONDS = 3600;

// KEYS[1] = today's counter, KEYS[2] = exhausted flag
// ARGV[1] = daily limit, ARGV[2] = counter ttl (s), ARGV[3] = next midnight UTC (epoch s)
// Returns 1 if a slot was taken, 0 if none is left. Atomic, like the hourly limiter.
const TAKE_SLOT_LUA = `
if redis.call('EXISTS', KEYS[2]) == 1 then return 0 end
local limit = tonumber(ARGV[1])
local used = tonumber(redis.call('GET', KEYS[1]) or '0')
if used < limit then
  used = redis.call('INCR', KEYS[1])
  redis.call('EXPIRE', KEYS[1], tonumber(ARGV[2]))
  if used >= limit then redis.call('SET', KEYS[2], 'daily-limit', 'EXAT', tonumber(ARGV[3])) end
  return 1
end
redis.call('SET', KEYS[2], 'daily-limit', 'EXAT', tonumber(ARGV[3]))
return 0
`;

const DAY_SECONDS = 24 * 3600;

function countKey(now = new Date()): string {
  return `brevo:sent:${now.toISOString().slice(0, 10)}`; // one counter per UTC day
}

export async function isBrevoExhausted(redis: Redis): Promise<boolean> {
  return (await redis.exists(EXHAUSTED_KEY)) === 1;
}

export async function takeBrevoSlot(redis: Redis): Promise<boolean> {
  const nextMidnight = (Math.floor(Date.now() / 1000 / DAY_SECONDS) + 1) * DAY_SECONDS;
  const taken = await redis.eval(
    TAKE_SLOT_LUA,
    2,
    countKey(),
    EXHAUSTED_KEY,
    config.brevo.dailyLimit,
    COUNT_TTL_SECONDS,
    nextMidnight
  );
  return taken === 1;
}

/** Brevo refused for lack of credits, e.g. our counter was lost in a Redis restart. */
export async function markBrevoExhausted(redis: Redis): Promise<void> {
  await redis.set(EXHAUSTED_KEY, 'rejected-by-brevo', 'EX', REJECTED_RETRY_SECONDS);
}
