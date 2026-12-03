'use client'

/**
 * Major Projects (spec §2, §18, §45).
 *
 * Their own component rather than the shared one, because a project carries
 * people: an owner and a team, which the project dashboard shows. Bending the
 * generic editor to hold a checkbox list would make it worse at the three
 * things it already does well.
 */

import { useActionState, useState } from 'react'
import { useKeptForm } from '@/features/ui/use-kept-form'
import { TEXT_LIMITS } from '@/lib/validation/bounds'
import { Pencil, Trash2 } from 'lucide-react'
import { ConfirmDialog } from '@/features/ui/confirm-dialog'
import {
  Button,
  IconButton,
  Pill,
  ProjectBar,
  controlClass,
  fieldClass,
} from '@/features/ui/primitives'
import { LABEL_COLORS, type LabelColor } from '@/lib/types/label'
import {
  createProjectAction,
  deleteProjectAction,
  updateProjectAction,
} from './org-actions'
import type { AdminActionState } from './actions'

const IDLE: AdminActionState = { ok: null }

export interface PersonOption {
  value: string
  label: string
}

export interface ProjectRow {
  projectId: string
  name: string
  description?: string
  status: 'active' | 'inactive'
  ownerId?: string
  memberIds: string[]
  color?: LabelColor
}

const SWATCHES: Record<LabelColor, string> = {
  slate: 'bg-label-slate',
  blue: 'bg-label-blue',
  teal: 'bg-label-teal',
  green: 'bg-label-green',
  amber: 'bg-label-amber',
  rose: 'bg-label-rose',
  purple: 'bg-label-purple',
  cyan: 'bg-label-cyan',
}

/**
 * Picking the colour.
 *
 * Radios rather than a select, so the choice is the colours themselves. Each
 * carries its name as an accessible label, because a swatch alone says
 * nothing to somebody who cannot see it.
 */
function ColorPicker({ value }: { value?: LabelColor }) {
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-xs font-medium text-muted">
        Colour: how this project is told apart on shared screens
      </legend>
      <div className="flex flex-wrap gap-1.5">
        {LABEL_COLORS.map((color) => (
          <label key={color} className="cursor-pointer">
            <input
              type="radio"
              name="color"
              value={color}
              defaultChecked={value === color}
              className="peer sr-only"
            />
            <span
              title={color}
              className={`block size-7 rounded-md ring-offset-2 transition-ui peer-checked:ring-2 peer-checked:ring-foreground peer-focus-visible:ring-2 peer-focus-visible:ring-accent ${SWATCHES[color]}`}
            >
              <span className="sr-only">{color}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

function PeoplePicker({
  people,
  owner,
  members,
}: {
  people: PersonOption[]
  owner?: string
  members: string[]
}) {
  const chosen = new Set(members)

  return (
    <>
      <label className="block space-y-1">
        <span className="text-xs font-medium text-muted">Owner</span>
        <select
          name="ownerId"
          defaultValue={owner ?? ''}
          className={`${controlClass} block w-full`}
        >
          <option value="">Not set</option>
          {people.map((person) => (
            <option key={person.value} value={person.value}>
              {person.label}
            </option>
          ))}
        </select>
      </label>

      <fieldset className="space-y-1.5">
        <legend className="text-xs font-medium text-muted">Team members</legend>
        <div className="grid gap-x-6 gap-y-1.5 sm:grid-cols-3">
          {people.map((person) => (
            <label key={person.value} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                name="memberIds"
                value={person.value}
                defaultChecked={chosen.has(person.value)}
                className="size-3.5 accent-[var(--accent)]"
              />
              <span>{person.label}</span>
            </label>
          ))}
        </div>
      </fieldset>
    </>
  )
}

/**
 * The edit form for one project, its own component so each opening starts with
 * no message. It says "Saving…" while the save runs, stays open and says why
 * when the save is refused, and closes only once the project has been stored.
 */
function ProjectEditForm({
  project,
  people,
  onDone,
}: {
  project: ProjectRow
  people: PersonOption[]
  onDone: () => void
}) {
  const {
    state,
    pending: saving,
    formProps,
  } = useKeptForm((_previous: AdminActionState, formData: FormData) => updateProjectAction(formData), IDLE, {
    onSuccess: onDone,
  })

  return (
    <form {...formProps} className="space-y-3">
      <input type="hidden" name="projectId" value={project.projectId} />

      <label className="block space-y-1">
        <span className="text-xs font-medium text-muted">Name</span>
        <input
          name="name"
          defaultValue={project.name}
          required
          maxLength={TEXT_LIMITS.name}
          className={fieldClass}
        />
      </label>

      <label className="block space-y-1">
        <span className="text-xs font-medium text-muted">What it is for</span>
        <input
          name="description"
          defaultValue={project.description ?? ''}
          maxLength={TEXT_LIMITS.description}
          className={fieldClass}
        />
      </label>

      <label className="block space-y-1">
        <span className="text-xs font-medium text-muted">Status</span>
        <select
          name="status"
          defaultValue={project.status}
          className={`${controlClass} block w-full max-w-xs`}
        >
          <option value="active">Active</option>
          <option value="inactive">Inactive: kept, but not offered</option>
        </select>
      </label>

      <ColorPicker value={project.color} />

      <PeoplePicker people={people} owner={project.ownerId} members={project.memberIds} />

      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" tone="primary" size="sm" disabled={saving}>
          {saving ? 'Saving…' : 'Save project'}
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
    </form>
  )
}

function ProjectRowItem({
  project,
  people,
}: {
  project: ProjectRow
  people: PersonOption[]
}) {
  const [editing, setEditing] = useState(false)
  const [confirming, setConfirming] = useState(false)
  // A refusal closes the question and is shown on the row, where it stays.
  const [removeState, remove] = useActionState(
    async (previous: typeof IDLE, formData: FormData) => {
      const result = await deleteProjectAction(previous, formData)
      if (result.ok === false) setConfirming(false)
      return result
    },
    IDLE,
  )
  const ownerName = people.find((person) => person.value === project.ownerId)?.label

  if (editing) {
    return (
      <li className="bg-surface-sunken px-5 py-4">
        <ProjectEditForm project={project} people={people} onDone={() => setEditing(false)} />
      </li>
    )
  }

  return (
    <li className="flex flex-wrap items-center gap-3 px-5 py-3">
      <ProjectBar
        color={project.color}
        seed={project.projectId}
        className="h-8 w-1 shrink-0 rounded-full"
      />

      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">{project.name}</span>
        <span className="font-mono text-xs text-subtle">{project.projectId}</span>
        <span className="mt-0.5 block text-xs text-muted">
          {ownerName ? `Owner: ${ownerName}` : 'No owner'}
          {` · ${project.memberIds.length} member${project.memberIds.length === 1 ? '' : 's'}`}
          {project.description ? ` · ${project.description}` : ''}
        </span>
        {removeState.ok === false ? (
          <span role="status" className="mt-1 block text-xs text-status-overdue">
            {removeState.message}
          </span>
        ) : null}
      </span>

      {project.status === 'inactive' ? <Pill tone="neutral">Inactive</Pill> : null}

      <IconButton
        as={Pencil}
        label={`Edit ${project.name}`}
        onClick={() => setEditing(true)}
      />

      <IconButton
        as={Trash2}
        label={`Delete ${project.name}`}
        onClick={() => setConfirming(true)}
      />

      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        title={`Delete ${project.name}?`}
        confirmLabel="Delete project"
        pendingLabel="Deleting…"
        action={remove}
        fields={<input type="hidden" name="projectId" value={project.projectId} />}
      >
        This removes the project for good. If a workflow or run still belongs to it,
        you will be told, and nothing is deleted.
      </ConfirmDialog>
    </li>
  )
}

export function ProjectManager({
  projects,
  people,
}: {
  projects: ProjectRow[]
  people: PersonOption[]
}) {
  const {
    state,
    pending: creating,
    formProps: createFormProps,
  } = useKeptForm(createProjectAction, IDLE, { resetOnSuccess: true })
  const [adding, setAdding] = useState(false)

  return (
    <div className="divide-y divide-border">
      <ul className="divide-y divide-border">
        {projects.length === 0 ? (
          <li className="px-5 py-6 text-center text-sm text-muted">No projects yet.</li>
        ) : null}
        {projects.map((project) => (
          <ProjectRowItem key={project.projectId} project={project} people={people} />
        ))}
      </ul>

      <div className="bg-surface-sunken px-5 py-4">
        {adding ? (
          <form {...createFormProps} className="space-y-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-muted">New project</span>
              <input
                name="name"
                required
                maxLength={TEXT_LIMITS.name}
                placeholder="Project name"
                className={fieldClass}
              />
            </label>

            <input
              name="description"
              maxLength={TEXT_LIMITS.description}
              placeholder="What it is for (optional)"
              className={fieldClass}
            />

            <ColorPicker />

            <PeoplePicker people={people} members={[]} />

            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" tone="secondary" size="sm" disabled={creating}>
                {creating ? 'Adding…' : 'Add project'}
              </Button>
              <Button type="button" tone="quiet" size="sm" onClick={() => setAdding(false)}>
                Cancel
              </Button>

              {state.ok !== null ? (
                <p
                  role="status"
                  className={`text-xs ${
                    state.ok ? 'text-status-complete' : 'text-status-overdue'
                  }`}
                >
                  {state.message}
                </p>
              ) : null}
            </div>
          </form>
        ) : (
          <Button type="button" tone="secondary" size="sm" onClick={() => setAdding(true)}>
            Add a project
          </Button>
        )}
      </div>
    </div>
  )
}
