/**
 * When to try the live channel again after it drops.
 *
 * Every connection ends eventually: Vercel closes a socket when its function
 * reaches its maximum duration, and a reconnect may land on a different
 * instance. Reconnecting is the client's job. The delay doubles up to a cap so
 * a struggling server is not hammered, and is spread at random so that a
 * deploy, which drops everybody at once, does not bring everybody back at once.
 */

const FIRST_DELAY_MS = 1_000
const MAX_DELAY_MS = 30_000

/** Failures in a row, before it has ever worked, after which it stops trying. */
export const GIVE_UP_AFTER = 4

/**
 * How long to wait before the Nth attempt in a row (1 is the first retry).
 * Between half and all of the doubling delay, never past the cap.
 */
export function reconnectDelay(attempt: number, random: () => number = Math.random): number {
  const doubled = FIRST_DELAY_MS * 2 ** Math.max(0, attempt - 1)
  const capped = Math.min(MAX_DELAY_MS, doubled)
  return Math.round(capped * (0.5 + random() * 0.5))
}
