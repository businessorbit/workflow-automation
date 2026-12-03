'use client'

/**
 * Keeps the bell and the notifications list up to date without being asked.
 *
 * It opens a WebSocket and, whenever the server says something has arrived,
 * does what pressing Refresh does: the bell recounts, and the list reloads if
 * it is the page on screen. The socket carries no notification, only the word
 * that one came.
 *
 * Three things make it safe to rely on rather than a hope:
 *
 * - It never carries the truth. Every time it connects, it checks, so a
 *   notification that arrived while it was down is picked up. And it checks on
 *   a slow timer whatever the socket is doing, because a push can miss: the
 *   server can only tell a browser connected to the same instance that wrote
 *   it. A miss costs a minute, not a notification.
 * - It reconnects, with a backoff, because every connection ends: Vercel
 *   closes a socket when its function reaches its maximum duration.
 * - It gives up quietly where there is no live channel (`next dev`), and the
 *   timer carries on alone.
 *
 * It holds a connection only while the tab is on screen. An open socket costs
 * memory on the server for as long as it lasts, and a tab nobody is looking at
 * has no use for it; coming back to the tab reconnects and checks at once.
 */

import { useEffect, useRef } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { announceNotificationsChanged } from './events'
import { GIVE_UP_AFTER, reconnectDelay } from './reconnect'

const ENDPOINT = '/api/notifications/live'
/** How often to check regardless of the socket, while the tab is visible. */
const SAFETY_CHECK_MS = 60_000

export function LiveNotifications() {
  const router = useRouter()
  const pathname = usePathname()

  // Read from inside the long-lived socket handlers, which must not be torn
  // down and reopened every time somebody moves between pages.
  const onListPage = useRef(false)
  useEffect(() => {
    onListPage.current = pathname.startsWith('/notifications')
  }, [pathname])

  useEffect(() => {
    let socket: WebSocket | null = null
    let retry: ReturnType<typeof setTimeout> | undefined
    let failures = 0
    let everOpened = false
    let givenUp = false
    let stopped = false

    const visible = () => document.visibilityState === 'visible'

    /** What pressing Refresh does: recount the bell, reload the list if it is open. */
    const check = () => {
      announceNotificationsChanged()
      if (onListPage.current) router.refresh()
    }

    const connect = () => {
      if (stopped || givenUp || socket || !visible()) return

      const scheme = window.location.protocol === 'https:' ? 'wss' : 'ws'
      const attempt = new WebSocket(`${scheme}://${window.location.host}${ENDPOINT}`)
      socket = attempt
      let opened = false

      attempt.onopen = () => {
        opened = true
        everOpened = true
        failures = 0
      }

      attempt.onmessage = (event) => {
        // "ready" says it is connected: check for anything missed while it
        // was not. "changed" says something has arrived.
        if (event.data === 'ready' || event.data === 'changed') check()
      }

      attempt.onclose = () => {
        if (socket === attempt) socket = null
        if (stopped || !visible()) return

        failures = opened ? 1 : failures + 1
        // Never once connected, several times over: there is no live channel
        // here, so stop asking and leave the timer to do it.
        if (!everOpened && failures >= GIVE_UP_AFTER) {
          givenUp = true
          return
        }
        retry = setTimeout(connect, reconnectDelay(failures))
      }
    }

    const pause = () => {
      clearTimeout(retry)
      // Its close handler sees the tab is hidden and does not reconnect.
      socket?.close()
    }

    const onVisibilityChange = () => {
      if (visible()) {
        failures = 0
        connect()
        check()
      } else {
        pause()
      }
    }

    connect()
    const safetyCheck = setInterval(() => {
      if (visible()) check()
    }, SAFETY_CHECK_MS)
    document.addEventListener('visibilitychange', onVisibilityChange)

    return () => {
      stopped = true
      clearTimeout(retry)
      clearInterval(safetyCheck)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      socket?.close()
    }
  }, [router])

  return null
}
