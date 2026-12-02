'use client'

/**
 * Changing who somebody is after they have been added.
 *
 * Name, email, phone, access level, department and team. Roles, status and
 * password already have their own controls, so they are not repeated here.
 *
 * Split in three for the same reason as person-delete: the button belongs with
 * the other account controls, but the form needs the full width of the card,
 * so the two share state through a scope wrapped round the row.
 */

import { createContext, useActionState, useContext, useState } from 'react'
import { Pencil } from 'lucide-react'
import { TEXT_LIMITS } from '@/lib/validation/bounds'
import { Button, IconButton, controlClass, fieldClass } from '@/features/ui/primitives'
import { updatePersonAction } from './org-actions'
import type { AdminActionState } from './actions'

const IDLE: AdminActionState = { ok: null }

export interface PersonValues {
  userId: string
  name: string
  email: string
  phone: string
  accessLevel: string
  departmentId: string
  teamId: string
}

export interface PlacementOption {
  value: string
  label: string
}

interface Scope {
  editing: boolean
  setEditing: (value: boolean) => void
}

const PersonEditContext = createContext<Scope | null>(null)

function useScope(): Scope {
  const scope = useContext(PersonEditContext)
  if (!scope) throw new Error('PersonEdit parts must sit inside PersonEditScope.')
  return scope
}

export function PersonEditScope({ children }: { children: React.ReactNode }) {
  const [editing, setEditing] = useState(false)
  return (
    <PersonEditContext.Provider value={{ editing, setEditing }}>
      {children}
    </PersonEditContext.Provider>
  )
}

/** The pencil, beside the other account controls. */
export function PersonEditButton({ name }: { name: string }) {
  const { editing, setEditing } = useScope()
  return (
    <IconButton
      as={Pencil}
      label={`Edit ${name}`}
      type="button"
      aria-expanded={editing}
      onClick={() => setEditing(!editing)}
    />
  )
}

/** The form, across the width of the card. Nothing while it is closed. */
export function PersonEditForm({
  person,
  isSelf,
  departments,
  teams,
}: {
  person: PersonValues
  isSelf: boolean
  departments: PlacementOption[]
  teams: PlacementOption[]
}) {
  const { editing, setEditing } = useScope()
  if (!editing) return null

  return (
    <EditForm
      person={person}
      isSelf={isSelf}
      departments={departments}
      teams={teams}
      onDone={() => setEditing(false)}
    />
  )
}

const LEVEL_LABELS: Record<string, string> = {
  employee: 'Employee: their own work',
  manager: 'Manager: the team’s work too',
  admin: 'Administrator: everything',
}

/**
 * Its own component so each opening starts with no message and the fields
 * start from the stored values. It says "Saving…" while the save runs, stays
 * open and says why when it is refused, and closes only once it is stored.
 */
function EditForm({
  person,
  isSelf,
  departments,
  teams,
  onDone,
}: {
  person: PersonValues
  isSelf: boolean
  departments: PlacementOption[]
  teams: PlacementOption[]
  onDone: () => void
}) {
  const [state, save, saving] = useActionState(
    async (previous: AdminActionState, formData: FormData) => {
      const result = await updatePersonAction(previous, formData)
      if (result.ok) onDone()
      return result
    },
    IDLE,
  )

  return (
    <form
      action={save}
      className="mt-3 space-y-3 rounded-lg border border-border bg-surface-sunken px-4 py-4"
    >
      <input type="hidden" name="userId" value={person.userId} />

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1">
          <span className="text-xs font-medium text-muted">Name</span>
          <input
            name="name"
            defaultValue={person.name}
            required
            maxLength={TEXT_LIMITS.name}
            className={fieldClass}
          />
        </label>

        <label className="space-y-1">
          <span className="text-xs font-medium text-muted">Email they sign in with</span>
          <input
            name="email"
            type="email"
            defaultValue={person.email}
            required
            maxLength={TEXT_LIMITS.email}
            className={fieldClass}
          />
        </label>

        <label className="space-y-1">
          <span className="text-xs font-medium text-muted">Phone (optional)</span>
          <input
            name="phone"
            type="tel"
            defaultValue={person.phone}
            maxLength={TEXT_LIMITS.phone}
            className={fieldClass}
          />
        </label>

        {/* Said in words, as with Deactivate: nobody should be left wondering
            why a control is missing. The value still goes with the form. */}
        {isSelf ? (
          <div className="space-y-1">
            <input type="hidden" name="accessLevel" value={person.accessLevel} />
            <span className="text-xs font-medium text-muted">Access level</span>
            <p className="text-sm">
              {LEVEL_LABELS[person.accessLevel] ?? person.accessLevel}
            </p>
            <p className="text-xs text-subtle">
              This is you, so you cannot change your own access level. Ask another
              administrator.
            </p>
          </div>
        ) : (
          <label className="space-y-1">
            <span className="text-xs font-medium text-muted">Access level</span>
            <select
              name="accessLevel"
              defaultValue={person.accessLevel}
              className={`${controlClass} block w-full`}
            >
              <option value="employee">Employee: their own work</option>
              <option value="manager">Manager: the team&rsquo;s work too</option>
              <option value="admin">Administrator: everything</option>
            </select>
          </label>
        )}

        <label className="space-y-1">
          <span className="text-xs font-medium text-muted">Department</span>
          <select
            name="departmentId"
            defaultValue={person.departmentId}
            className={`${controlClass} block w-full`}
          >
            <option value="">Not set</option>
            {departments.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>

        <label className="space-y-1">
          <span className="text-xs font-medium text-muted">Team</span>
          <select
            name="teamId"
            defaultValue={person.teamId}
            className={`${controlClass} block w-full`}
          >
            <option value="">Not set</option>
            {teams.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" tone="primary" size="sm" disabled={saving}>
          {saving ? 'Saving…' : 'Save person'}
        </Button>
        <Button type="button" tone="quiet" size="sm" disabled={saving} onClick={onDone}>
          Cancel
        </Button>
        {state.ok === false ? (
          <p role="status" className="text-xs text-status-overdue">
            {state.message}
          </p>
        ) : null}
      </div>

      <p className="text-xs text-subtle">
        Changing the email changes what they sign in with, so tell them. Their
        password, roles and work stay as they are.
      </p>
    </form>
  )
}
