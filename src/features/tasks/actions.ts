'use server'

import { revalidatePath } from 'next/cache'
import { requireCapability, requireUser } from '@/lib/auth/dal'
import { isInvolved } from '@/lib/auth/involvement'
import { tooLong } from '@/lib/validation/form-text'
import { nextId } from '@/lib/ids/generate'
import { insertComment } from '@/lib/db/repositories/comments'
import { insertFile, nextVersionForSlot } from '@/lib/db/repositories/files'
import { appendTimelineEvents } from '@/lib/db/repositories/timeline-events'
import {
  approveTask,
  attachFileToTask,
  cancelWorkflowInstance,
  completeTask,
  holdTaskFor,
  loadTaskContext,
  reassignTaskTo,
  resumeHeldTask,
  requestTaskChanges,
  saveTaskProgress,
  type OperationOutcome,
} from '@/lib/workflow/service'
import { FileRejected, storeFile } from '@/lib/files/storage'
import { acceptsFile, acceptsLink, parseLink } from '@/lib/files/link'
import {
  readAssignees,
  readFileId,
  readReason,
  readSubmission,
  TASK_TEXT_FIELDS,
  readTaskId,
} from './form-parsing'
import type { StageSubmission } from '@/lib/engine'
import { listUsers } from '@/lib/db/repositories/users'
import { isEntityId } from '@/lib/ids/format'
import type { FileId, TaskId } from '@/lib/types/ids'

export type TaskActionState = OperationOutcome | { ok: null }

function refuse(code: string, message: string): TaskActionState {
  return { ok: false, errors: [{ code, message }] }
}

function revalidateTask(taskId: TaskId) {
  revalidatePath(`/tasks/${taskId}`)
  revalidatePath('/my-work')
}

async function operate(
  formData: FormData,
  action: (taskId: TaskId, actor: Awaited<ReturnType<typeof requireUser>>['userId'], submission: StageSubmission) => Promise<OperationOutcome>,
): Promise<TaskActionState> {
  const user = await requireUser()
  const overflow = tooLong(formData, TASK_TEXT_FIELDS)
  if (overflow) return refuse('too_long', overflow)

  const taskId = readTaskId(formData)
  if (!taskId) return refuse('task_not_found', 'That task could not be identified.')

  const outcome = await action(taskId, user.userId, readSubmission(formData))
  if (outcome.ok) revalidateTask(taskId)
  return outcome
}

export async function saveProgressAction(
  _previous: TaskActionState,
  formData: FormData,
): Promise<TaskActionState> {
  return operate(formData, saveTaskProgress)
}

export async function completeStageAction(
  _previous: TaskActionState,
  formData: FormData,
): Promise<TaskActionState> {
  return operate(formData, completeTask)
}

export async function requestChangesAction(
  _previous: TaskActionState,
  formData: FormData,
): Promise<TaskActionState> {
  return operate(formData, requestTaskChanges)
}

/** Approve, and mark the file that was approved as final (spec §30). */
export async function approveAction(
  _previous: TaskActionState,
  formData: FormData,
): Promise<TaskActionState> {
  const user = await requireUser()

  // Every other action that takes free text refuses an over-long one here.
  // Approval carries a comment too, and was the one that did not.
  const overflow = tooLong(formData, TASK_TEXT_FIELDS)
  if (overflow) return refuse('too_long', overflow)

  const taskId = readTaskId(formData)
  if (!taskId) return refuse('task_not_found', 'That task could not be identified.')

  const finalFileId = readFileId(formData)

  const outcome = await approveTask(taskId, user.userId, readSubmission(formData), finalFileId)
  if (!outcome.ok) return outcome

  revalidateTask(taskId)
  return outcome
}

/**
 * Store an upload and attach it to the task (spec §12).
 *
 * The file is written first and recorded second: if the engine refuses the
 * attachment, an orphaned blob is a smaller problem than a database row
 * pointing at bytes that were never saved.
 */
export async function uploadFileAction(
  _previous: TaskActionState,
  formData: FormData,
): Promise<TaskActionState> {
  const user = await requireUser()
  const taskId = readTaskId(formData)
  if (!taskId) return refuse('task_not_found', 'That task could not be identified.')

  const loaded = await loadTaskContext(taskId)
  if (!loaded) return refuse('task_not_found', 'That task no longer exists.')
  if (!loaded.task.assignees.includes(user.userId)) {
    return refuse('not_assigned', 'This task is not assigned to you.')
  }

  const slotKeyRaw = String(formData.get('slotKey') ?? '')
  const stage = loaded.template.stages.find(
    (candidate) => candidate.key === loaded.task.stageKey,
  )
  const slot = stage?.files.find((candidate) => candidate.key === slotKeyRaw)
  const slotKey = slot?.key

  // A link and a file are two ways to answer the same slot. Which are allowed
  // is the template's say, decided here and not by what the form showed.
  const linkText = String(formData.get('link') ?? '').trim()
  const file = formData.get('file')
  const hasFile = file instanceof File && file.size > 0

  let record: { name: string; mimeType: string; sizeBytes: number; storageKey: string; url?: string }

  if (linkText && !hasFile) {
    if (!slot || !acceptsLink(slot.accepts)) {
      return refuse('link_not_accepted', 'This file has to be uploaded, not linked.')
    }
    const parsed = parseLink(linkText)
    if (!parsed.ok) return refuse('bad_link', parsed.message)
    record = {
      name: parsed.name,
      mimeType: 'text/uri-list',
      sizeBytes: 0,
      storageKey: '',
      url: parsed.url,
    }
  } else {
    if (!hasFile) return refuse('no_file', 'Choose a file to upload or paste a link.')
    if (slot && !acceptsFile(slot.accepts)) {
      return refuse('file_not_accepted', 'This one is added as a link, not an upload.')
    }
    let stored
    try {
      stored = await storeFile({
        instanceId: loaded.instance.instanceId,
        file,
        allowedExtensions: slot?.acceptedExtensions,
      })
    } catch (error) {
      if (error instanceof FileRejected) return refuse('file_rejected', error.message)
      throw error
    }
    record = {
      name: file.name,
      mimeType: file.type || 'application/octet-stream',
      sizeBytes: stored.sizeBytes,
      storageKey: stored.storageKey,
    }
  }

  const fileId = await nextId('file')
  const version = await nextVersionForSlot(loaded.instance.instanceId, slotKey)

  await insertFile({
    fileId,
    instanceId: loaded.instance.instanceId,
    workflowId: loaded.instance.workflowId,
    taskId,
    stageKey: loaded.task.stageKey,
    slotKey,
    ...record,
    version,
    isFinalApproved: false,
    uploadedBy: user.userId,
    uploadedAt: new Date(),
  })

  const outcome = await attachFileToTask(taskId, user.userId, {
    fileId: fileId as FileId,
    slotKey,
    version,
  })
  if (outcome.ok) revalidateTask(taskId)
  return outcome
}

/**
 * Move an open task to somebody else (spec §46).
 *
 * Reserved to people who carry the reassignment capability, and accepted only
 * for accounts that are actually active — handing work to a deactivated person
 * would strand it where nobody can act on it.
 */
export async function reassignAction(
  _previous: TaskActionState,
  formData: FormData,
): Promise<TaskActionState> {
  const actor = await requireCapability('task.reassign')

  const overflow = tooLong(formData, TASK_TEXT_FIELDS)
  if (overflow) return refuse('too_long', overflow)

  const taskId = readTaskId(formData)
  if (!taskId) return refuse('task_not_found', 'That task could not be identified.')

  const active = new Set(
    (await listUsers())
      .filter((candidate) => candidate.status === 'active')
      .map((candidate) => candidate.userId),
  )
  const assignees = readAssignees(formData).filter((userId) => active.has(userId))

  if (assignees.length === 0) {
    return refuse('no_new_assignees', 'Choose at least one active person.')
  }

  const outcome = await reassignTaskTo(
    taskId,
    actor.userId,
    assignees,
    readReason(formData),
  )
  if (outcome.ok) revalidateTask(taskId)
  return outcome
}

/** Add a comment to the workflow, and record it in the timeline (spec §40). */
export async function addCommentAction(
  _previous: TaskActionState,
  formData: FormData,
): Promise<TaskActionState> {
  const user = await requireUser()

  const overflow = tooLong(formData, TASK_TEXT_FIELDS)
  if (overflow) return refuse('too_long', overflow)
  const taskId = readTaskId(formData)
  if (!taskId) return refuse('task_not_found', 'That task could not be identified.')

  const body = String(formData.get('body') ?? '').trim()
  if (!body) return refuse('empty_comment', 'Write something before posting.')

  const loaded = await loadTaskContext(taskId)
  if (!loaded) return refuse('task_not_found', 'That task no longer exists.')

  if (!isInvolved(user.userId, loaded.instance, loaded.tasks)) {
    return refuse('not_assigned', 'You are not part of this workflow.')
  }

  const now = new Date()
  await insertComment({
    commentId: await nextId('comment'),
    instanceId: loaded.instance.instanceId,
    taskId,
    stageKey: loaded.task.stageKey,
    authorId: user.userId,
    body,
    createdAt: now,
    updatedAt: now,
  })

  await appendTimelineEvents([
    {
      eventId: await nextId('timelineEvent'),
      instanceId: loaded.instance.instanceId,
      taskId,
      stageKey: loaded.task.stageKey,
      actorId: user.userId,
      action: 'comment_added',
      comment: body,
      at: now,
    },
  ])

  revalidateTask(taskId)
  return { ok: true }
}

/**
 * Park a task, saying what it is waiting on (spec §42).
 *
 * Only the people holding it: parking somebody else's work without being able
 * to act on it would hide a delay rather than explain it.
 */
export async function holdTaskAction(
  _previous: TaskActionState,
  formData: FormData,
): Promise<TaskActionState> {
  const user = await requireUser()

  const overflow = tooLong(formData, TASK_TEXT_FIELDS)
  if (overflow) return refuse('too_long', overflow)
  const taskId = readTaskId(formData)
  if (!taskId) return refuse('task_not_found', 'That task could not be identified.')

  const hold = String(formData.get('hold') ?? '')
  if (hold !== 'waiting' && hold !== 'blocked') {
    return refuse('invalid_hold', 'Choose whether this is waiting or blocked.')
  }

  const outcome = await holdTaskFor(
    taskId,
    user.userId,
    hold,
    readReason(formData) ?? '',
  )
  if (outcome.ok) revalidateTask(taskId)
  return outcome
}

export async function resumeTaskAction(
  _previous: TaskActionState,
  formData: FormData,
): Promise<TaskActionState> {
  const user = await requireUser()

  const overflow = tooLong(formData, TASK_TEXT_FIELDS)
  if (overflow) return refuse('too_long', overflow)
  const taskId = readTaskId(formData)
  if (!taskId) return refuse('task_not_found', 'That task could not be identified.')

  const outcome = await resumeHeldTask(taskId, user.userId)
  if (outcome.ok) revalidateTask(taskId)
  return outcome
}

/**
 * Call off a whole run (spec §42).
 *
 * Gated on `instance.cancel` rather than on holding a task: stopping a piece
 * of work for everybody is a management decision, not the current assignee's.
 */
export async function cancelInstanceAction(
  _previous: TaskActionState,
  formData: FormData,
): Promise<TaskActionState> {
  const user = await requireCapability('instance.cancel')

  const overflow = tooLong(formData, TASK_TEXT_FIELDS)
  if (overflow) return refuse('too_long', overflow)

  const instanceId = String(formData.get('instanceId') ?? '')
  if (!isEntityId(instanceId, 'workflowInstance')) {
    return refuse('instance_not_found', 'That workflow could not be identified.')
  }

  const outcome = await cancelWorkflowInstance(
    instanceId,
    user.userId,
    readReason(formData) ?? '',
  )
  if (outcome.ok) {
    // Cancelling is instance-wide, and the page it was done from is a task
    // page, so refresh that too rather than leaving a stale view behind.
    const taskId = readTaskId(formData)
    if (taskId) revalidateTask(taskId)
    revalidatePath('/dashboard')
    revalidatePath('/projects')
  }
  return outcome
}
