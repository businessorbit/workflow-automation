/**
 * Why a stage came back.
 *
 * When an approver sends work back, the reason is written to the run's history
 * and nowhere the person revising would look: the revised task opened with its
 * ordinary instructions, and the explanation sat at the bottom of the activity
 * log. This finds the request that produced a pass of a stage so the task can
 * say it first.
 *
 * Pure, so it is tested without a database.
 */

import type { TimelineEvent } from '@/lib/types/timeline'

type RequestEvent = Pick<TimelineEvent, 'action' | 'comment' | 'at' | 'actorId'>

/**
 * The most recent change request made at or before `activatedAt`, which is
 * the moment this pass of the stage opened. The engine writes the request and
 * the new task in the same instant, so a later request belongs to a later pass.
 */
export function latestChangeRequest<T extends RequestEvent>(
  events: readonly T[],
  activatedAt: Date,
): (T & { comment: string }) | undefined {
  const requests = events.filter(
    (event): event is T & { comment: string } =>
      event.action === 'changes_requested' &&
      Boolean(event.comment?.trim()) &&
      event.at.getTime() <= activatedAt.getTime(),
  )
  return [...requests].sort((a, b) => a.at.getTime() - b.at.getTime()).at(-1)
}
