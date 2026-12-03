/**
 * Storing notifications, and telling anybody who is watching.
 *
 * Every place that creates notifications goes through this, so that writing one
 * and announcing it cannot drift apart: the database stays the record, and the
 * announcement only nudges a browser to go and look.
 */

import { insertNotifications } from '@/lib/db/repositories/notifications'
import { announceArrival } from '@/lib/live/notification-bus'
import type { Notification } from '@/lib/types/notification'

export async function storeNotifications(notifications: Notification[]): Promise<void> {
  await insertNotifications(notifications)
  announceArrival(notifications.map((notification) => notification.recipientId))
}
