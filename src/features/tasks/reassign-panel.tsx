'use client'

/**
 * Moving an open task to somebody else (spec §46).
 *
 * Shown only to people who may reassign. The role that fed the stage is named
 * alongside, because reassigning is an override of it rather than a change to
 * it — if the same swap is needed every time, the role mapping is the fix.
 */

import { buttonClass, fieldClass } from '@/features/ui/primitives'
import { TEXT_LIMITS } from '@/lib/validation/bounds'
import { useActionState, useState } from 'react'
import { reassignAction, type TaskActionState } from './actions'

const IDLE: TaskActionState = { ok: null }

export interface AssignablePerson {
  userId: string
  name: string
  /** Workflow roles they hold, to make a sensible choice possible. */
  roles: string[]
  openTasks: number
}

export function ReassignPanel({
  taskId,
  people,
  currentAssignees,
  stageSource,
}: {
  taskId: string
  people: AssignablePerson[]
  currentAssignees: string[]
  stageSource?: string
}) {
  const [state, reassign, working] = useActionState(reassignAction, IDLE)
  const [open, setOpen] = useState(false)
  const [selected, setSelected] = useState<string[]>(currentAssignees)

  const toggle = (userId: string) =>
    setSelected((current) =>
      current.includes(userId)
        ? current.filter((candidate) => candidate !== userId)
        : [...current, userId],
    )

  return (
    <section className="panel rounded-2xl border border-border bg-surface">
      <div className="flex items-center justify-between border-b border-border px-5 py-4">
        <div>
          <h2 className="text-[0.9375rem] font-bold tracking-[-0.01em]">Assignment</h2>
          {stageSource ? (
            <p className="text-xs text-subtle">Normally goes to {stageSource}</p>
          ) : null}
        </div>
        <button
          type="button"
          onClick={() => setOpen((current) => !current)}
          className={buttonClass('secondary', 'sm')}
        >
          {open ? 'Cancel' : 'Reassign'}
        </button>
      </div>

      {!open ? (
        <p className="px-5 py-3 text-sm text-muted">
          {people
            .filter((person) => currentAssignees.includes(person.userId))
            .map((person) => person.name)
            .join(', ') || 'Nobody'}
        </p>
      ) : (
        <form action={reassign} className="space-y-3 px-5 py-4">
          <input type="hidden" name="taskId" value={taskId} />
          {selected.map((userId) => (
            <input key={userId} type="hidden" name="assignees" value={userId} />
          ))}

          <ul className="space-y-1.5">
            {people.map((person) => (
              <li key={person.userId}>
                <label className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={selected.includes(person.userId)}
                    onChange={() => toggle(person.userId)}
                    className="mt-0.5 size-3.5 accent-[var(--accent)]"
                  />
                  <span className="min-w-0">
                    <span className="block">
                      {person.name}
                      <span className="ml-2 text-xs text-subtle">
                        {person.openTasks} open
                      </span>
                    </span>
                    {person.roles.length > 0 ? (
                      <span className="block truncate text-xs text-subtle">
                        {person.roles.join(', ')}
                      </span>
                    ) : null}
                  </span>
                </label>
              </li>
            ))}
          </ul>

          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-muted">
              Why
            </span>
            <input
              name="reason"
              maxLength={TEXT_LIMITS.reason}
              placeholder="On leave, workload, handover…"
              className={fieldClass}
            />
          </label>

          {state.ok === false ? (
            <p role="alert" className="text-sm text-status-overdue">
              {state.errors[0]?.message}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={working || selected.length === 0}
              className={buttonClass('primary', 'md')}
            >
              {working ? 'Reassigning…' : 'Reassign task'}
            </button>

            {/* The reason the button is grey, where it is seen on any screen. */}
            {selected.length === 0 ? (
              <span className="text-xs text-muted">Tick who should take this over.</span>
            ) : null}
          </div>

          <p className="text-xs text-subtle">
            This affects only this one task. The stage keeps the role it is
            configured with.
          </p>
        </form>
      )}
    </section>
  )
}
