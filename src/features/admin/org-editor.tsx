'use client'

/**
 * Managing one kind of organisational entity (spec §45).
 *
 * Departments, teams, projects and roles differ only in their label and what
 * they can be attached to, so they share a component rather than four
 * near-identical ones.
 *
 * Each row offers Edit and Delete. Deleting is a real delete, refused by the
 * server when something still points at the record — users carry a department
 * and a team, workflows name roles and projects — because removing one out
 * from under them would leave ids resolving to nothing. Retiring something
 * that is in use is the active/inactive control inside Edit.
 */

import { useActionState, useState } from 'react'
import { useKeptForm } from '@/features/ui/use-kept-form'
import { TEXT_LIMITS } from '@/lib/validation/bounds'
import { Pencil, Trash2, TriangleAlert } from 'lucide-react'
import { ConfirmDialog } from '@/features/ui/confirm-dialog'
import {
  Button,
  IconButton,
  Pill,
  controlClass,
  fieldClass,
} from '@/features/ui/primitives'
import type { AdminActionState } from './actions'

const IDLE: AdminActionState = { ok: null }

export interface OrgEntity {
  id: string
  name: string
  /** A second line, such as which department a team sits in. */
  detail?: string
  description?: string
  status: 'active' | 'inactive'
  /** Something is wrong with this record and should be seen, not read for. */
  alert?: string
}

export interface SelectField {
  name: string
  label: string
  options: { value: string; label: string }[]
}

function Answer({ state }: { state: AdminActionState }) {
  if (state.ok === null) return null
  return (
    <p
      role="status"
      className={`text-xs ${state.ok ? 'text-status-complete' : 'text-status-overdue'}`}
    >
      {state.message}
    </p>
  )
}

/**
 * What deleting each kind of record does and what stops it, in that kind's own
 * terms. One shared sentence could not be right for all of them: a role lets go
 * of the people who hold it, where a department refuses while anybody is in it.
 * Keyed by the label the list is given.
 */
const DELETE_NOTES: Record<string, string> = {
  Department:
    'This removes it for good. It is refused while any person, team or workflow still belongs to it. Set it inactive instead to retire it.',
  Team: 'This removes it for good. It is refused while anybody is still in it. Set it inactive instead to retire it.',
  Role: 'This removes the role for good and takes it off the people who hold it. It is refused while a workflow step still sends work to it. Set it inactive instead to keep it without offering it.',
}

const DELETE_NOTE_FALLBACK =
  'This removes it for good. If something still depends on it you will be told what, and nothing is deleted.'

export type UpdateAction =(formData: FormData) => Promise<AdminActionState>

/**
 * The edit form for one record.
 *
 * Its own component so that each time it opens it starts with no message: a
 * refusal from last time must not greet somebody who has just reopened it. It
 * says "Saving…" while the save runs, stays open and says why when the save is
 * refused, and closes only once the record has actually been stored.
 */
function EditForm({
  entity,
  label,
  idField,
  updateAction,
  describable,
  onDone,
}: {
  entity: OrgEntity
  label: string
  idField: string
  updateAction: UpdateAction
  describable: boolean
  onDone: () => void
}) {
  const {
    state,
    pending: saving,
    formProps,
  } = useKeptForm((_previous: AdminActionState, formData: FormData) => updateAction(formData), IDLE, {
    onSuccess: onDone,
  })

  return (
    <form {...formProps} className="space-y-3">
      <input type="hidden" name={idField} value={entity.id} />

      <label className="block space-y-1">
        <span className="text-xs font-medium text-muted">Name</span>
        <input
          name="name"
          defaultValue={entity.name}
          required
          maxLength={TEXT_LIMITS.name}
          className={fieldClass}
        />
      </label>

      {describable ? (
        <label className="block space-y-1">
          <span className="text-xs font-medium text-muted">What it is for</span>
          <input
            name="description"
            defaultValue={entity.description ?? ''}
            maxLength={TEXT_LIMITS.description}
            className={fieldClass}
          />
        </label>
      ) : null}

      <label className="block space-y-1">
        <span className="text-xs font-medium text-muted">Status</span>
        <select
          name="status"
          defaultValue={entity.status}
          className={`${controlClass} block w-full max-w-xs`}
        >
          <option value="active">Active</option>
          <option value="inactive">Inactive: kept, but not offered</option>
        </select>
      </label>

      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" tone="primary" size="sm" disabled={saving}>
          {saving ? 'Saving…' : `Save ${label.toLowerCase()}`}
        </Button>
        <Button type="button" tone="quiet" size="sm" disabled={saving} onClick={onDone}>
          Cancel
        </Button>
        {state.ok === false ? <Answer state={state} /> : null}
      </div>
    </form>
  )
}

function Row({
  entity,
  label,
  idField,
  updateAction,
  deleteAction,
  describable,
}: {
  entity: OrgEntity
  label: string
  idField: string
  updateAction: UpdateAction
  deleteAction: (
    previous: AdminActionState,
    formData: FormData,
  ) => Promise<AdminActionState>
  describable: boolean
}) {
  const [editing, setEditing] = useState(false)
  const [confirming, setConfirming] = useState(false)
  // A refusal closes the question and is shown on the row, where it stays.
  const [removeState, remove] = useActionState(
    async (previous: AdminActionState, formData: FormData) => {
      const result = await deleteAction(previous, formData)
      if (result.ok === false) setConfirming(false)
      return result
    },
    IDLE,
  )

  if (editing) {
    return (
      <li className="bg-surface-sunken px-5 py-4">
        <EditForm
          entity={entity}
          label={label}
          idField={idField}
          updateAction={updateAction}
          describable={describable}
          onDone={() => setEditing(false)}
        />
      </li>
    )
  }

  return (
    <li
      className={`flex flex-wrap items-center gap-3 bg-surface px-5 py-3 ${
        entity.alert ? 'bg-status-overdue-soft/40' : ''
      }`}
    >
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          {entity.alert ? (
            <TriangleAlert
              size={14}
              strokeWidth={1.75}
              aria-hidden
              className="shrink-0 text-status-overdue"
            />
          ) : null}
          <span className="truncate text-sm font-medium">{entity.name}</span>
        </span>
        <span className="font-mono text-xs text-subtle">{entity.id}</span>
        {entity.alert ? (
          <span className="mt-0.5 block text-xs font-medium text-status-overdue">
            {entity.alert}
          </span>
        ) : entity.detail ? (
          <span className="mt-0.5 block text-xs text-muted">{entity.detail}</span>
        ) : null}
        {removeState.ok === false ? (
          <span className="mt-1 block">
            <Answer state={removeState} />
          </span>
        ) : null}
      </span>

      {entity.status === 'inactive' ? <Pill tone="neutral">Inactive</Pill> : null}

      <span className="flex shrink-0 items-center gap-1">
        <IconButton
          as={Pencil}
          label={`Edit ${entity.name}`}
          onClick={() => setEditing(true)}
        />
        <IconButton
          as={Trash2}
          label={`Delete ${entity.name}`}
          onClick={() => setConfirming(true)}
        />
      </span>

      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        title={`Delete ${entity.name}?`}
        confirmLabel={`Delete ${label.toLowerCase()}`}
        pendingLabel="Deleting…"
        action={remove}
        fields={<input type="hidden" name={idField} value={entity.id} />}
      >
        {DELETE_NOTES[label] ?? DELETE_NOTE_FALLBACK}
      </ConfirmDialog>
    </li>
  )
}

export function OrgManager({
  label,
  idField,
  entities,
  createAction,
  updateAction,
  deleteAction,
  selectField,
  describable = false,
  columns = false,
  hint,
}: {
  /** Singular, as it appears in the form: "Department". */
  label: string
  /** The form field the update and delete actions read the id from. */
  idField: string
  entities: OrgEntity[]
  createAction: (
    previous: AdminActionState,
    formData: FormData,
  ) => Promise<AdminActionState>
  updateAction: UpdateAction
  deleteAction: (
    previous: AdminActionState,
    formData: FormData,
  ) => Promise<AdminActionState>
  selectField?: SelectField
  describable?: boolean
  /** Lay the records out as cards. Worth it past about eight of them. */
  columns?: boolean
  hint?: string
}) {
  const {
    state,
    pending: creating,
    formProps: createFormProps,
  } = useKeptForm(createAction, IDLE, { resetOnSuccess: true })

  return (
    <div className="flex min-h-full flex-1 flex-col divide-y divide-border">
      {/* Cards that wrap grow to fill their row, so a short last row has no
          empty cell. The negative margins hide the outer borders but overflow
          the panel by a pixel, and the panel scrolls what overflows, so the
          wrapper clips it. */}
      <div className={columns ? 'overflow-hidden' : 'flex flex-1 flex-col'}>
        <ul
          className={
            columns
              ? '-mb-px -mr-px flex flex-wrap [&>li]:min-w-64 [&>li]:flex-1 [&>li]:basis-72 [&>li]:border-b [&>li]:border-r [&>li]:border-border'
              : 'flex flex-1 flex-col divide-y divide-border'
          }
        >
          {entities.length === 0 ? (
            <li className="my-auto px-5 py-6 text-center text-sm text-muted">
              No {label.toLowerCase()} yet.
            </li>
          ) : null}

          {entities.map((entity) => (
            <Row
              key={entity.id}
              entity={entity}
              label={label}
              idField={idField}
              updateAction={updateAction}
              deleteAction={deleteAction}
              describable={describable}
            />
          ))}
        </ul>
      </div>

      <form {...createFormProps} className="space-y-3 bg-surface-sunken px-5 py-4">
        <div className="flex flex-wrap items-end gap-3">
          <label className="min-w-48 flex-1 space-y-1">
            <span className="text-xs font-medium text-muted">New {label.toLowerCase()}</span>
            <input
              name="name"
              required
              maxLength={TEXT_LIMITS.name}
              placeholder={`${label} name`}
              className={fieldClass}
            />
          </label>

          {selectField ? (
            <label className="space-y-1">
              <span className="text-xs font-medium text-muted">{selectField.label}</span>
              <select name={selectField.name} className={`${controlClass} block`} defaultValue="">
                <option value="">Not set</option>
                {selectField.options.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          <Button type="submit" tone="secondary" disabled={creating}>
            {creating ? 'Adding…' : `Add ${label.toLowerCase()}`}
          </Button>
        </div>

        {describable ? (
          <input
            name="description"
            maxLength={TEXT_LIMITS.description}
            placeholder="What it is for (optional)"
            className={fieldClass}
          />
        ) : null}

        <Answer state={state} />

        {hint ? <p className="text-xs text-subtle">{hint}</p> : null}
      </form>
    </div>
  )
}
