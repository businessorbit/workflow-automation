/**
 * Deactivating somebody who still has work.
 *
 * A deactivated person cannot sign in, but nothing took their open tasks off
 * them, so the work sat assigned to somebody who could never act on it. These
 * are the rules for handing it over at the moment they are deactivated, kept
 * pure and outside the server-action module so they can be tested.
 */

/** The part of a task this needs: which one, and who holds it. */
export interface Assignment {
  taskId: string
  assignees: readonly string[]
}

/** The choice that leaves the work where it is. */
export const LEAVE_WITH_THEM = 'leave'

/** The open tasks one person holds, alone or shared. */
export function openAssignmentsOf(
  open: readonly Assignment[],
  userId: string,
): Assignment[] {
  return open.filter((task) => task.assignees.includes(userId))
}

/** How many open tasks each person holds. A shared task counts for each holder. */
export function countOpenByPerson(open: readonly Assignment[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const task of open) {
    for (const userId of new Set(task.assignees)) {
      counts.set(userId, (counts.get(userId) ?? 0) + 1)
    }
  }
  return counts
}

/**
 * Who holds a task once one person hands their part to another.
 *
 * Anybody else holding it keeps it, and the new holder is not listed twice if
 * they already held it.
 */
export function handOver(
  assignees: readonly string[],
  from: string,
  to: string,
): string[] {
  return [...new Set(assignees.map((assignee) => (assignee === from ? to : assignee)))]
}

export function tasksPhrase(count: number): string {
  return `${count} open task${count === 1 ? '' : 's'}`
}

export type HandOverChoice =
  { ok: true; moveTo: string | null } | { ok: false; message: string }

/**
 * Read what was chosen for the work somebody leaves behind.
 *
 * With none, nothing needs deciding. With some, the choice has to be made on
 * purpose: moving it to an active person, or leaving it, which is allowed but
 * never the default, because it strands the work.
 */
export function readHandOver(
  choice: string,
  context: {
    name: string
    openCount: number
    userId: string
    activeIds: ReadonlySet<string>
  },
): HandOverChoice {
  if (context.openCount === 0) return { ok: true, moveTo: null }

  const picked = choice.trim()
  if (!picked) {
    return {
      ok: false,
      message: `${context.name} has ${tasksPhrase(context.openCount)}. Choose who takes them, or choose to leave them.`,
    }
  }
  if (picked === LEAVE_WITH_THEM) return { ok: true, moveTo: null }

  if (picked === context.userId || !context.activeIds.has(picked)) {
    return { ok: false, message: 'Choose somebody who is active to take the work.' }
  }
  return { ok: true, moveTo: picked }
}
