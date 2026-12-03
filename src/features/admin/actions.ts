'use server'

import { revalidatePath } from 'next/cache'
import { requireCapability } from '@/lib/auth/dal'
import { can } from '@/lib/auth/permissions'
import { listRoles } from '@/lib/db/repositories/roles'
import { listOpenTaskAssignments } from '@/lib/db/repositories/tasks'
import {
  findUserById,
  listUsers,
  updateUserRoles,
  updateUserStatus,
} from '@/lib/db/repositories/users'
import { isEntityId } from '@/lib/ids/format'
import { reassignTaskTo } from '@/lib/workflow/service'
import type { RoleId, TaskId, UserId } from '@/lib/types/ids'
import { handOver, openAssignmentsOf, readHandOver, tasksPhrase } from './deactivation'

export type AdminActionState = { ok: boolean; message?: string } | { ok: null }

/**
 * Remap the workflow roles a person holds (spec §6).
 *
 * This is how a departure is handled: point the role at someone else and every
 * workflow follows, with no template edited and no running work rebuilt.
 */
export async function updateRolesAction(
  _previous: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  await requireCapability('admin.manage_roles')

  const rawUserId = String(formData.get('userId') ?? '')
  if (!isEntityId(rawUserId, 'user')) {
    return { ok: false, message: 'That user could not be identified.' }
  }

  // A deactivated person receives no work whatever roles they hold — the
  // engine only resolves a role to active holders — so changing them here
  // would do nothing except suggest otherwise. Their roles are kept as they
  // were, so reactivating somebody puts them back exactly where they stood.
  const person = await findUserById(rawUserId as UserId)
  if (!person) return { ok: false, message: 'That person no longer exists.' }
  if (person.status !== 'active') {
    return {
      ok: false,
      message: `${person.name} is deactivated, so their roles cannot be changed. Reactivate them first.`,
    }
  }

  // Only accept roles that actually exist, whatever the form submitted.
  const known = new Set((await listRoles()).map((role) => role.roleId))
  const roleIds = formData
    .getAll('roleIds')
    .filter((value): value is string => typeof value === 'string')
    .filter((value): value is RoleId => known.has(value as RoleId))

  await updateUserRoles(rawUserId as UserId, roleIds)
  revalidatePath('/admin')
  revalidatePath('/my-work')

  return { ok: true, message: 'Roles updated. New work routes to this mapping.' }
}

/**
 * Let somebody sign in and receive work again.
 *
 * Reactivation only. Deactivating goes through `deactivatePersonAction`, which
 * has to settle what happens to their open work: letting this do it too would
 * leave a way round that question.
 */
export async function toggleUserStatusAction(formData: FormData): Promise<void> {
  await requireCapability('admin.manage_users')

  const rawUserId = String(formData.get('userId') ?? '')
  if (!isEntityId(rawUserId, 'user')) return
  if (String(formData.get('status') ?? '') !== 'active') return

  await updateUserStatus(rawUserId as UserId, 'active')
  revalidatePath('/admin')
}

/** Reasons for which a task cannot be moved and there is nothing to move. */
const NOTHING_TO_MOVE = new Set(['instance_not_active', 'task_already_completed'])

/**
 * Take somebody out of use, and settle the work they still hold.
 *
 * A deactivated person cannot sign in, so open work left on them can never
 * be acted on. With any open, this has to be told what to do with it: hand it
 * to an active person, or leave it on purpose. Handing over goes through the
 * ordinary reassign, so each move is recorded in the timeline and the new
 * holder is told.
 *
 * If a task cannot be moved the person is not deactivated, and the message
 * says how far it got, so nothing is half done without being said.
 */
export async function deactivatePersonAction(
  _previous: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const admin = await requireCapability('admin.manage_users')

  const userId = String(formData.get('userId') ?? '')
  if (!isEntityId(userId, 'user')) {
    return { ok: false, message: 'That person could not be identified.' }
  }
  // An administrator locking themselves out would leave nobody able to undo it.
  if (userId === admin.userId) {
    return { ok: false, message: 'You cannot deactivate your own account.' }
  }

  const [person, users, open] = await Promise.all([
    findUserById(userId as UserId),
    listUsers(),
    listOpenTaskAssignments(),
  ])
  if (!person) return { ok: false, message: 'That person no longer exists.' }
  if (person.status !== 'active') {
    return { ok: false, message: `${person.name} is already deactivated.` }
  }

  const theirs = openAssignmentsOf(open, userId)
  const choice = readHandOver(String(formData.get('moveTo') ?? ''), {
    name: person.name,
    openCount: theirs.length,
    userId,
    activeIds: new Set(
      users
        .filter((candidate) => candidate.status === 'active' && candidate.userId !== userId)
        .map((candidate) => candidate.userId as string),
    ),
  })
  if (!choice.ok) return { ok: false, message: choice.message }

  let moved = 0
  if (choice.moveTo) {
    if (!can(admin.accessLevel, 'task.reassign')) {
      return { ok: false, message: 'You are not allowed to move work between people.' }
    }

    for (const task of theirs) {
      const outcome = await reassignTaskTo(
        task.taskId as TaskId,
        admin.userId,
        handOver(task.assignees, userId, choice.moveTo) as UserId[],
        `Moved when ${person.name} was deactivated.`,
      )
      if (outcome.ok) {
        moved += 1
        continue
      }
      const refusal = outcome.errors[0]
      // A run that has finished or been called off has nothing left to hand on.
      if (refusal && NOTHING_TO_MOVE.has(refusal.code)) continue

      return {
        ok: false,
        message:
          `${person.name} was not deactivated. ${moved} of ${theirs.length} ` +
          `${theirs.length === 1 ? 'task was' : 'tasks were'} moved before one could not be: ` +
          `${refusal?.message ?? 'it was refused'} Sort that one out, then try again.`,
      }
    }
  }

  await updateUserStatus(userId as UserId, 'inactive')
  for (const path of ['/admin', '/my-work', '/board', '/team', '/projects']) {
    revalidatePath(path)
  }

  const taker = users.find((candidate) => candidate.userId === choice.moveTo)
  const detail =
    theirs.length === 0 || (taker && moved === 0)
      ? ''
      : taker
        ? ` ${tasksPhrase(moved)} moved to ${taker.name}.`
        : ` ${tasksPhrase(theirs.length)} left with them, which nobody can act on until it is moved.`
  return { ok: true, message: `${person.name} deactivated.${detail}` }
}
