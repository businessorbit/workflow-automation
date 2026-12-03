'use client'

/**
 * Deactivating somebody, and saying what happens to their work.
 *
 * A deactivated person cannot sign in, so open work left on them could never
 * be acted on, and nothing here used to say so. With none open this is a plain
 * confirmation. With some, it asks who takes the work over, and leaving it is
 * offered but never preselected, because it strands the work.
 */

import { useActionState, useState } from 'react'
import { ConfirmDialog } from '@/features/ui/confirm-dialog'
import { buttonClass, controlClass } from '@/features/ui/primitives'
import { deactivatePersonAction, type AdminActionState } from './actions'
import { LEAVE_WITH_THEM, tasksPhrase } from './deactivation'

const IDLE: AdminActionState = { ok: null }

export interface Candidate {
  value: string
  label: string
}

export function PersonDeactivate({
  userId,
  userName,
  openCount,
  candidates,
}: {
  userId: string
  userName: string
  /** How many open tasks they hold. */
  openCount: number
  /** Active people who could take the work. */
  candidates: Candidate[]
}) {
  const [open, setOpen] = useState(false)
  // A refusal belongs to the attempt that earned it: reopening starts clean.
  const [stale, setStale] = useState(false)

  const [state, deactivate] = useActionState(
    async (previous: AdminActionState, formData: FormData) => {
      setStale(false)
      const result = await deactivatePersonAction(previous, formData)
      if (result.ok) setOpen(false)
      return result
    },
    IDLE,
  )

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setStale(true)
          setOpen(true)
        }}
        className={buttonClass('quiet', 'sm')}
      >
        Deactivate
      </button>

      <ConfirmDialog
        open={open}
        onClose={() => setOpen(false)}
        title={`Deactivate ${userName}?`}
        confirmLabel="Deactivate"
        pendingLabel={openCount > 0 ? 'Moving their work…' : 'Deactivating…'}
        action={deactivate}
        error={state.ok === false && !stale ? state.message : undefined}
        fields={<input type="hidden" name="userId" value={userId} />}
      >
        {openCount === 0 ? (
          <>
            They will no longer be able to sign in or be given work. Their history
            stays, and you can reactivate them at any time.
          </>
        ) : (
          <div className="space-y-3">
            <p>
              {userName} has <strong>{tasksPhrase(openCount)}</strong>. Once deactivated
              they cannot act on them, so choose who takes them over. Each move is
              recorded in the task&rsquo;s history and the new person is told.
            </p>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-muted">Move their open work to</span>
              <select
                name="moveTo"
                required
                defaultValue=""
                className={`${controlClass} block w-full`}
              >
                <option value="" disabled>
                  Choose who takes it…
                </option>
                {candidates.map((candidate) => (
                  <option key={candidate.value} value={candidate.value}>
                    {candidate.label}
                  </option>
                ))}
                <option value={LEAVE_WITH_THEM}>
                  Leave it with {userName} (nobody can act on it)
                </option>
              </select>
            </label>
          </div>
        )}
      </ConfirmDialog>
    </>
  )
}
