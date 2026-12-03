/**
 * Who is listening for new notifications, inside this server instance.
 *
 * A browser holds a socket open to one instance, and a notification can be
 * written by another. This only connects the two when they are the same
 * instance, which is why the page also checks on a slow timer: a push that
 * misses is corrected within a minute, not lost. Carrying it across instances
 * means a shared store (Redis or similar) behind these same two functions.
 *
 * It says only THAT something arrived for somebody, never what. The browser
 * then asks the ordinary, signed-in endpoints, so nothing about a notification
 * ever travels over the socket.
 */

type Listener = () => void
type Registry = Map<string, Set<Listener>>

/**
 * Kept on `globalThis` under a registered symbol: in development a module can
 * be loaded twice, and two registries would mean a publish that never finds
 * the listener sitting in the other one.
 */
const REGISTRY_KEY = Symbol.for('orbit.notificationListeners')

function registry(): Registry {
  const holder = globalThis as unknown as Record<symbol, Registry | undefined>
  holder[REGISTRY_KEY] ??= new Map()
  return holder[REGISTRY_KEY]
}

/** Call `listener` whenever something arrives for `userId`. Returns how to stop. */
export function subscribeToNotifications(userId: string, listener: Listener): () => void {
  const all = registry()
  const listeners = all.get(userId) ?? new Set<Listener>()
  listeners.add(listener)
  all.set(userId, listeners)

  return () => {
    listeners.delete(listener)
    if (listeners.size === 0 && all.get(userId) === listeners) all.delete(userId)
  }
}

/** Tell everybody listening for these people that something has arrived. */
export function announceArrival(recipientIds: Iterable<string>): void {
  for (const userId of new Set(recipientIds)) {
    // A copy, because a listener may unsubscribe while it is being called.
    for (const listener of [...(registry().get(userId) ?? [])]) {
      try {
        listener()
      } catch (error) {
        // One broken connection must not stop the others hearing, and must
        // never fail the write that caused the announcement.
        console.error('A notification listener failed', error)
      }
    }
  }
}

/** How many are listening for one person, for tests and diagnostics. */
export function listenerCount(userId: string): number {
  return registry().get(userId)?.size ?? 0
}
