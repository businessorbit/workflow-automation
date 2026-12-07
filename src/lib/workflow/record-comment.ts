/**
 * Write a comment on a run, and the timeline line that goes with it.
 *
 * Every state change appends a timeline event, and a comment is one. It is
 * written in one place so posting a comment on a task and leaving a note when
 * somebody starts a run cannot drift apart: both produce the same two records.
 *
 * Who may comment is the caller's decision. This only records.
 */

import { nextId } from '@/lib/ids/generate'
import { insertComment } from '@/lib/db/repositories/comments'
import { appendTimelineEvents } from '@/lib/db/repositories/timeline-events'
import type { TaskId, UserId, WorkflowInstanceId } from '@/lib/types/ids'

export async function recordComment(params: {
  instanceId: WorkflowInstanceId
  taskId: TaskId
  stageKey: string
  authorId: UserId
  body: string
  at?: Date
}): Promise<void> {
  const at = params.at ?? new Date()

  await insertComment({
    commentId: await nextId('comment'),
    instanceId: params.instanceId,
    taskId: params.taskId,
    stageKey: params.stageKey,
    authorId: params.authorId,
    body: params.body,
    createdAt: at,
    updatedAt: at,
  })

  await appendTimelineEvents([
    {
      eventId: await nextId('timelineEvent'),
      instanceId: params.instanceId,
      taskId: params.taskId,
      stageKey: params.stageKey,
      actorId: params.authorId,
      action: 'comment_added',
      comment: params.body,
      at,
    },
  ])
}
