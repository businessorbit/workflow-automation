/**
 * The live channel for the bell and the notifications list.
 *
 * A browser opens a WebSocket here and is told, with the single word
 * "changed", whenever something arrives for the person it belongs to. It
 * carries nothing else: the browser then asks /api/notifications/unread, or
 * reloads the list, through the ordinary signed-in routes. So no notification
 * ever travels over the socket, and a stolen socket would learn only that
 * something happened.
 *
 * This only works on Vercel's runtime, where Fluid Compute can hold a socket
 * open. Anywhere else (`next dev`) the upgrade is unavailable and this answers
 * 501, and the page falls back to checking on a timer, which it does anyway.
 *
 * Like the other API routes it authenticates for itself: the proxy does not
 * run on /api.
 */

import { upgradeWebSocket } from '@vercel/functions'
import { getCurrentUser } from '@/lib/auth/dal'
import { subscribeToNotifications } from '@/lib/live/notification-bus'

/** Keeps a quiet connection from being dropped by something between here and the browser. */
const PING_EVERY_MS = 25_000

export async function GET() {
  const user = await getCurrentUser()
  if (!user) return new Response('Not signed in', { status: 401 })

  try {
    return await upgradeWebSocket((ws) => {
      const stopListening = subscribeToNotifications(user.userId, () => {
        if (ws.readyState === ws.OPEN) ws.send('changed')
      })
      const keepAlive = setInterval(() => {
        if (ws.readyState === ws.OPEN) ws.ping()
      }, PING_EVERY_MS)

      const finish = () => {
        clearInterval(keepAlive)
        stopListening()
      }
      ws.on('close', finish)
      ws.on('error', finish)

      // Tells the browser it is connected, which it takes as a cue to check
      // for anything it missed while it was not.
      ws.send('ready')
    })
  } catch (error) {
    console.error('Live notifications could not start', error)
    return new Response('Live updates are not available here', { status: 501 })
  }
}
