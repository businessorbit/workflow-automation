'use server'

/**
 * Editing the organisation itself (spec §45).
 *
 * Departments, teams, projects, roles and people were fixed at seed time,
 * which meant hiring somebody or starting a project needed a developer. These
 * are the paths that let an administrator do it.
 *
 * Deleting is allowed only when nothing points at the record, and refused
 * with a reason when something does. Every entity also has a status, and
 * setting it inactive is the way to retire something that has been used:
 * tasks and timeline events still point at it, and a delete would turn
 * that history into dangling ids.
 */

import { revalidatePath } from 'next/cache'
import { requireCapability } from '@/lib/auth/dal'
import { hashPassword } from '@/lib/auth/password'
import { passwordProblem } from '@/lib/auth/password-policy'
import { createSession } from '@/lib/auth/session'
import { clearLoginFailures } from '@/lib/db/repositories/login-failures'
import { nextId } from '@/lib/ids/generate'
import { isEntityId } from '@/lib/ids/format'
import {
  deleteDepartment,
  insertDepartment,
  listDepartments,
  updateDepartment,
} from '@/lib/db/repositories/departments'
import {
  deleteTeam,
  insertTeam,
  listTeams,
  updateTeam,
} from '@/lib/db/repositories/teams'
import {
  deleteProject,
  insertProject,
  listProjects,
  updateProject,
} from '@/lib/db/repositories/projects'
import {
  deleteRole,
  findRoleByKey,
  insertRole,
  listRoles,
  updateRole,
} from '@/lib/db/repositories/roles'
import {
  findUserByEmail,
  findUserById,
  insertUser,
  listUsers,
  deleteUser,
  removeRoleFromAllUsers,
  updateUserPassword,
  updateUserProfile,
} from '@/lib/db/repositories/users'
import { countTimelineForActor } from '@/lib/db/repositories/timeline-events'
import { listInstanceIdsAssignedTo } from '@/lib/db/repositories/tasks'
import { deleteNotificationsForUser } from '@/lib/db/repositories/notifications'
import { listAllTemplates } from '@/lib/db/repositories/workflow-templates'
import { listInstances } from '@/lib/db/repositories/workflow-instances'
import { ACCESS_LEVELS } from '@/lib/types/status'
import type { AccessLevel, EntityStatus } from '@/lib/types/status'
import type { DepartmentId, ProjectId, RoleId, TeamId, UserId } from '@/lib/types/ids'
import {
  blockedMessage,
  departmentUses,
  personBlockedMessage,
  projectUses,
  roleUses,
  teamUses,
  userUses,
} from './references'
import { isLabelColor, type LabelColor } from '@/lib/types/label'
import { optionalText, requiredText, tooLong } from '@/lib/validation/form-text'
import { dateValue, emailValue, phoneValue } from '@/lib/validation/scalars'
import { PASSWORD, TEXT_LIMITS } from '@/lib/validation/bounds'
import { editProblem, readPersonEdit, safePhotoUrl } from './validation'
import type { AdminActionState } from './actions'

const MAX_NAME = TEXT_LIMITS.name

/**
 * What every form on this page is allowed to send.
 *
 * Listed per action rather than globally so a form that does not carry a
 * field is never told anything about it, and so adding a field to a form
 * means deciding its bound in the same change.
 */
const TEXT_FIELDS = {
  name: TEXT_LIMITS.name,
  description: TEXT_LIMITS.description,
} as const

const PERSON_FIELDS = {
  ...TEXT_FIELDS,
  email: TEXT_LIMITS.email,
  phone: TEXT_LIMITS.phone,
  photoUrl: TEXT_LIMITS.url,
  password: PASSWORD.max,
} as const

function refuse(message: string): AdminActionState {
  return { ok: false, message }
}

/** A required free-text name, trimmed and bounded. */
function readName(formData: FormData, field = 'name'): string | null {
  return requiredText(formData.get(field), MAX_NAME)
}

function readOptional(formData: FormData, field: string): string | undefined {
  return optionalText(formData.get(field))
}

/**
 * An id from a select, accepted only if it is one the caller may actually
 * point at. A form can submit anything; an unchecked id would let an
 * administrator attach a team to a department that does not exist.
 */
function readId<K extends 'department' | 'team' | 'user' | 'project' | 'role'>(
  formData: FormData,
  field: string,
  kind: K,
  known: Set<string>,
): string | undefined {
  const value = String(formData.get(field) ?? '').trim()
  if (!value) return undefined
  if (!isEntityId(value, kind) || !known.has(value)) return undefined
  return value
}

function readColor(formData: FormData): LabelColor | undefined {
  const value = String(formData.get('color') ?? '')
  return isLabelColor(value) ? value : undefined
}

function readStatus(formData: FormData): EntityStatus | null {
  const value = String(formData.get('status') ?? '')
  return value === 'active' || value === 'inactive' ? value : null
}

/** Only the fields a form actually carried, so a narrow form cannot blank one. */
function describedChanges(formData: FormData) {
  return formData.has('description')
    ? { description: readOptional(formData, 'description') }
    : {}
}

function refreshed() {
  revalidatePath('/admin')
  revalidatePath('/projects')
  revalidatePath('/team')
}

/* -------------------------------------------------------------------------
 * Departments
 * ---------------------------------------------------------------------- */

export async function createDepartmentAction(
  _previous: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  await requireCapability('admin.manage_users')

  const overflow = tooLong(formData, TEXT_FIELDS)
  if (overflow) return refuse(overflow)

  const name = readName(formData)
  if (!name) return refuse('A department needs a name of 80 characters or fewer.')

  const existing = await listDepartments()
  if (existing.some((department) => department.name.toLowerCase() === name.toLowerCase())) {
    return refuse(`There is already a department called ${name}.`)
  }

  const now = new Date()
  await insertDepartment({
    departmentId: await nextId('department'),
    name,
    description: readOptional(formData, 'description'),
    status: 'active',
    createdAt: now,
    updatedAt: now,
  })

  refreshed()
  return { ok: true, message: `${name} added.` }
}

export async function updateDepartmentAction(formData: FormData): Promise<AdminActionState> {
  await requireCapability('admin.manage_users')

  const problem = editProblem(formData, 'department', 'departmentId')
  if (problem) return refuse(problem)

  const departmentId = String(formData.get('departmentId'))
  const status = readStatus(formData)
  const name = readName(formData)

  await updateDepartment(departmentId as DepartmentId, {
    ...(name ? { name } : {}),
    ...(status ? { status } : {}),
    ...describedChanges(formData),
  })
  refreshed()
  return { ok: true, message: 'Department saved.' }
}

/* -------------------------------------------------------------------------
 * Teams
 * ---------------------------------------------------------------------- */

export async function createTeamAction(
  _previous: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  await requireCapability('admin.manage_users')

  const overflow = tooLong(formData, TEXT_FIELDS)
  if (overflow) return refuse(overflow)

  const name = readName(formData)
  if (!name) return refuse('A team needs a name of 80 characters or fewer.')

  const departments = new Set((await listDepartments()).map((d) => d.departmentId as string))
  const departmentId = readId(formData, 'departmentId', 'department', departments)

  const now = new Date()
  await insertTeam({
    teamId: await nextId('team'),
    name,
    departmentId: departmentId as DepartmentId | undefined,
    status: 'active',
    createdAt: now,
    updatedAt: now,
  })

  refreshed()
  return { ok: true, message: `${name} added.` }
}

export async function updateTeamAction(formData: FormData): Promise<AdminActionState> {
  await requireCapability('admin.manage_users')

  const problem = editProblem(formData, 'team', 'teamId')
  if (problem) return refuse(problem)

  const teamId = String(formData.get('teamId'))
  const status = readStatus(formData)
  const name = readName(formData)

  await updateTeam(teamId as TeamId, {
    ...(name ? { name } : {}),
    ...(status ? { status } : {}),
  })
  refreshed()
  return { ok: true, message: 'Team saved.' }
}

/* -------------------------------------------------------------------------
 * Major Projects
 * ---------------------------------------------------------------------- */

export async function createProjectAction(
  _previous: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  await requireCapability('admin.manage_users')

  const overflow = tooLong(formData, TEXT_FIELDS)
  if (overflow) return refuse(overflow)

  const name = readName(formData)
  if (!name) return refuse('A project needs a name of 80 characters or fewer.')

  const existing = await listProjects()
  if (existing.some((project) => project.name.toLowerCase() === name.toLowerCase())) {
    return refuse(`There is already a project called ${name}.`)
  }

  const people = new Set((await listUsers()).map((user) => user.userId as string))
  const now = new Date()

  await insertProject({
    projectId: await nextId('project'),
    name,
    description: readOptional(formData, 'description'),
    ownerId: readId(formData, 'ownerId', 'user', people) as UserId | undefined,
    memberIds: readMembers(formData, people),
    color: readColor(formData),
    status: 'active',
    createdAt: now,
    updatedAt: now,
  })

  refreshed()
  return { ok: true, message: `${name} added. Workflows can now be run inside it.` }
}

export async function updateProjectAction(formData: FormData): Promise<AdminActionState> {
  await requireCapability('admin.manage_users')

  const problem = editProblem(formData, 'project', 'projectId')
  if (problem) return refuse(problem)

  const projectId = String(formData.get('projectId'))

  const status = readStatus(formData)
  const name = readName(formData)

  // A status toggle submits neither, and must not be read as "clear the team".
  const changingPeople = formData.has('ownerId') || formData.has('memberIds')
  const people = changingPeople
    ? new Set((await listUsers()).map((user) => user.userId as string))
    : new Set<string>()

  await updateProject(projectId as ProjectId, {
    ...(name ? { name } : {}),
    ...(status ? { status } : {}),
    ...(formData.has('color') ? { color: readColor(formData) } : {}),
    ...describedChanges(formData),
    ...(changingPeople
      ? {
          ownerId: readId(formData, 'ownerId', 'user', people) as UserId | undefined,
          memberIds: readMembers(formData, people),
        }
      : {}),
  })
  refreshed()
  return { ok: true, message: 'Project saved.' }
}

/** Only people who exist, so a stale form cannot add a phantom member. */
function readMembers(formData: FormData, known: Set<string>): UserId[] {
  return formData
    .getAll('memberIds')
    .filter((value): value is string => typeof value === 'string')
    .filter((value) => known.has(value)) as UserId[]
}

/* -------------------------------------------------------------------------
 * Workflow roles
 * ---------------------------------------------------------------------- */

/** `Proposal Designer` becomes `proposal_designer`, which is what a template
 * stage refers to. Derived rather than typed, because a mistyped key silently
 * fails to match a stage. */
function keyFrom(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
}

export async function createRoleAction(
  _previous: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  await requireCapability('admin.manage_roles')

  const overflow = tooLong(formData, TEXT_FIELDS)
  if (overflow) return refuse(overflow)

  const name = readName(formData)
  if (!name) return refuse('A role needs a name of 80 characters or fewer.')

  const key = keyFrom(name)
  if (!key) return refuse('That name has no letters or digits to build a key from.')
  if (await findRoleByKey(key)) {
    return refuse(`There is already a role with the key ${key}.`)
  }

  const now = new Date()
  await insertRole({
    roleId: await nextId('role'),
    key,
    name,
    description: readOptional(formData, 'description'),
    status: 'active',
    createdAt: now,
    updatedAt: now,
  })

  refreshed()
  return { ok: true, message: `${name} added. Stages can now be assigned to it.` }
}

export async function updateRoleAction(formData: FormData): Promise<AdminActionState> {
  await requireCapability('admin.manage_roles')

  const problem = editProblem(formData, 'role', 'roleId')
  if (problem) return refuse(problem)

  const roleId = String(formData.get('roleId'))

  const status = readStatus(formData)
  const name = readName(formData)

  // The key is deliberately not editable: templates refer to it, and changing
  // it would quietly stop routing work that is already configured.
  await updateRole(roleId as RoleId, {
    ...(name ? { name } : {}),
    ...(status ? { status } : {}),
    ...describedChanges(formData),
  })
  refreshed()
  return { ok: true, message: 'Role saved.' }
}

/* -------------------------------------------------------------------------
 * People
 * ---------------------------------------------------------------------- */

export async function createUserAction(
  _previous: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  await requireCapability('admin.manage_users')

  const overflow = tooLong(formData, PERSON_FIELDS)
  if (overflow) return refuse(overflow)

  const name = readName(formData)
  if (!name) return refuse('A person needs a name of 80 characters or fewer.')

  const address = emailValue(formData.get('email'))
  if (!address.ok) return refuse(address.message)
  const email = address.value

  if (await findUserByEmail(email)) {
    return refuse('Somebody already signs in with that address.')
  }

  const password = String(formData.get('password') ?? '')
  const weak = passwordProblem(password, { email, name })
  if (weak) return refuse(weak)

  const accessLevel = String(formData.get('accessLevel') ?? '')
  if (!ACCESS_LEVELS.includes(accessLevel as AccessLevel)) {
    return refuse('Choose an access level.')
  }

  const departments = new Set((await listDepartments()).map((d) => d.departmentId as string))
  const teams = new Set((await listTeams()).map((t) => t.teamId as string))
  const knownRoles = new Set((await listRoles()).map((role) => role.roleId as string))
  const roleIds = formData
    .getAll('roleIds')
    .filter((value): value is string => typeof value === 'string')
    .filter((value) => knownRoles.has(value)) as RoleId[]

  // Optional on purpose: somebody can be added and start receiving work
  // before anyone has chased them for a photograph. Optional means it may
  // be absent, not that anything goes when it is present.
  const phone = optionalText(formData.get('phone'))
  if (phone) {
    const checked = phoneValue(phone)
    if (!checked.ok) return refuse(checked.message)
  }

  const joining = optionalText(formData.get('joiningDate'))
  let joiningDate: Date | undefined
  if (joining) {
    const checked = dateValue(joining, 'Joining date')
    if (!checked.ok) return refuse(checked.message)
    joiningDate = checked.value
  }

  const now = new Date()
  await insertUser({
    userId: await nextId('user'),
    name,
    email,
    phone,
    photoUrl: safePhotoUrl(readOptional(formData, 'photoUrl')),
    joiningDate,
    departmentId: readId(formData, 'departmentId', 'department', departments) as
      | DepartmentId
      | undefined,
    teamId: readId(formData, 'teamId', 'team', teams) as TeamId | undefined,
    roleIds,
    accessLevel: accessLevel as AccessLevel,
    status: 'active',
    passwordHash: await hashPassword(password),
    createdAt: now,
    updatedAt: now,
  })

  refreshed()
  return {
    ok: true,
    message: `${name} added. They can sign in with ${email} and the password you set.`,
  }
}

/**
 * Change who somebody is: name, email, phone, access level, department, team.
 *
 * Roles, status and password have their own narrower paths. Until this
 * existed none of these could be changed once a person was added, and the only
 * way to fix a mistyped email on somebody who had already worked was the
 * database, because deleting them is refused.
 */
export async function updatePersonAction(
  _previous: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const admin = await requireCapability('admin.manage_users')

  const userId = String(formData.get('userId') ?? '')
  if (!isEntityId(userId, 'user')) return refuse('That person could not be identified.')

  const person = await findUserById(userId as UserId)
  if (!person) return refuse('That person no longer exists.')

  const [departments, teams] = await Promise.all([listDepartments(), listTeams()])
  const read = readPersonEdit(formData, {
    isSelf: userId === admin.userId,
    currentAccessLevel: person.accessLevel,
    departments: new Set(departments.map((d) => d.departmentId as string)),
    teams: new Set(teams.map((t) => t.teamId as string)),
  })
  if (!read.ok) return refuse(read.message)
  const edit = read.value

  // The address they sign in with has to stay theirs alone.
  if (edit.email !== person.email) {
    const taken = await findUserByEmail(edit.email)
    if (taken && taken.userId !== person.userId) {
      return refuse('Somebody already signs in with that address.')
    }
  }

  await updateUserProfile(userId as UserId, {
    name: edit.name,
    email: edit.email,
    phone: edit.phone,
    accessLevel: edit.accessLevel,
    departmentId: edit.departmentId as DepartmentId | undefined,
    teamId: edit.teamId as TeamId | undefined,
  })
  refreshed()

  return {
    ok: true,
    message:
      edit.email !== person.email
        ? `${edit.name} saved. They now sign in with ${edit.email}.`
        : `${edit.name} saved.`,
  }
}

/**
 * Set somebody else's password (spec §45).
 *
 * There is no email channel, so there is no reset link: a forgotten password
 * is recovered by an administrator setting a new one and passing it on out of
 * band. Without this, a forgotten password means editing the database.
 *
 * Deliberately does not ask for the person's current password — nobody has
 * it, which is the situation this exists for — so it is gated on the
 * administrator capability and on nothing else.
 */
export async function resetUserPasswordAction(
  _previous: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const admin = await requireCapability('admin.manage_users')

  const overflow = tooLong(formData, PERSON_FIELDS)
  if (overflow) return refuse(overflow)

  const userId = String(formData.get('userId') ?? '')
  if (!isEntityId(userId, 'user')) {
    return refuse('That person could not be identified.')
  }

  const password = String(formData.get('password') ?? '')

  const target = await findUserById(userId as UserId)
  if (!target) return refuse('That person could not be found.')

  // Checked against the person it is for, not the administrator setting
  // it: `harnoor123` handed to Harnoor is the case worth catching.
  const weak = passwordProblem(password, { email: target.email, name: target.name })
  if (weak) return refuse(weak)

  await updateUserPassword(userId as UserId, await hashPassword(password))
  // The wait their own wrong guesses built up belongs to the password that
  // was just replaced. Only an administrator can trigger this, so it is no
  // help to somebody guessing. Keyed the way sign-in records it.
  await clearLoginFailures(target.email.trim().toLowerCase(), 'account')

  // Resetting your own password here would retire the session you are using,
  // so re-issue it rather than signing yourself out mid-action.
  if (userId === admin.userId) await createSession(admin.userId)

  refreshed()
  return {
    ok: true,
    message: `${target.name} can now sign in with the password you set. Anywhere they were signed in has been signed out.`,
  }
}

/* -------------------------------------------------------------------------
 * Deleting
 *
 * A real delete, not a hidden deactivation — but only when nothing still
 * points at the record. Users carry a department and a team, templates name
 * roles and projects, instances belong to a project: removing one of those
 * out from under them would turn recorded history into ids that resolve to
 * nothing. So each of these counts the references first and refuses with the
 * count, which is a more useful answer than a silent failure.
 *
 * To retire something that is in use, set it inactive from its edit panel.
 * ---------------------------------------------------------------------- */

function blocked(what: string, uses: string[]): AdminActionState {
  return refuse(blockedMessage(what, uses))
}

export async function deleteDepartmentAction(
  _previous: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  await requireCapability('admin.manage_users')

  const departmentId = String(formData.get('departmentId') ?? '')
  if (!isEntityId(departmentId, 'department')) {
    return refuse('That department could not be identified.')
  }

  const [users, teams, templates, departments] = await Promise.all([
    listUsers(), listTeams(), listAllTemplates(), listDepartments(),
  ])
  const name = departments.find((d) => d.departmentId === departmentId)?.name ?? 'It'

  const uses = departmentUses(departmentId, { users, teams, templates })

  if (uses.length > 0) return blocked(name, uses)

  await deleteDepartment(departmentId as DepartmentId)
  refreshed()
  return { ok: true, message: `${name} deleted.` }
}

export async function deleteTeamAction(
  _previous: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  await requireCapability('admin.manage_users')

  const teamId = String(formData.get('teamId') ?? '')
  if (!isEntityId(teamId, 'team')) return refuse('That team could not be identified.')

  const [users, teams] = await Promise.all([listUsers(), listTeams()])
  const name = teams.find((t) => t.teamId === teamId)?.name ?? 'It'

  const uses = teamUses(teamId, { users })

  if (uses.length > 0) return blocked(name, uses)

  await deleteTeam(teamId as TeamId)
  refreshed()
  return { ok: true, message: `${name} deleted.` }
}

export async function deleteProjectAction(
  _previous: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  await requireCapability('admin.manage_users')

  const projectId = String(formData.get('projectId') ?? '')
  if (!isEntityId(projectId, 'project')) {
    return refuse('That project could not be identified.')
  }

  const [instances, templates, projects] = await Promise.all([
    listInstances(), listAllTemplates(), listProjects(),
  ])
  const name = projects.find((p) => p.projectId === projectId)?.name ?? 'It'

  const uses = projectUses(projectId, { instances, templates })

  if (uses.length > 0) return blocked(name, uses)

  await deleteProject(projectId as ProjectId)
  refreshed()
  return { ok: true, message: `${name} deleted.` }
}

export async function deleteRoleAction(
  _previous: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  await requireCapability('admin.manage_roles')

  const roleId = String(formData.get('roleId') ?? '')
  if (!isEntityId(roleId, 'role')) return refuse('That role could not be identified.')

  const [users, templates, roles] = await Promise.all([
    listUsers(), listAllTemplates(), listRoles(),
  ])
  const name = roles.find((r) => r.roleId === roleId)?.name ?? 'It'

  // Who holds a role is an assignment the admin can change, not history, so
  // holders do not block deletion: they are released below. Only a workflow
  // that routes to the role blocks it, since that would stop routing.
  const uses = roleUses(roleId, { users: [], templates })

  if (uses.length > 0) return blocked(name, uses)

  const holders = users.filter((user) => user.roleIds.includes(roleId as RoleId)).length
  await removeRoleFromAllUsers(roleId as RoleId)
  await deleteRole(roleId as RoleId)
  refreshed()
  return {
    ok: true,
    message:
      holders > 0
        ? `${name} deleted and removed from ${holders} ${holders === 1 ? 'person' : 'people'}.`
        : `${name} deleted.`,
  }
}

/**
 * Remove somebody who should never have been added.
 *
 * Only for a person with no footprint: added with the wrong address, or
 * created and never used. Anybody who has done anything, or been given
 * anything to do, is named on history that may not be rewritten — they
 * are deactivated, not deleted, and the refusal says so.
 */
export async function deleteUserAction(
  _previous: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const admin = await requireCapability('admin.manage_users')

  const userId = String(formData.get('userId') ?? '')
  if (!isEntityId(userId, 'user')) return refuse('That person could not be identified.')

  // The same rule as deactivating: an administrator who removes themselves
  // leaves nobody able to undo it.
  if (userId === admin.userId) return refuse('You cannot delete your own account.')

  const person = await findUserById(userId as UserId)
  if (!person) return refuse('That person no longer exists.')

  const [actions, assignedRuns, templates, projects, departments, teams] = await Promise.all([
    countTimelineForActor(userId as UserId),
    listInstanceIdsAssignedTo(userId as UserId),
    listAllTemplates(),
    listProjects(),
    listDepartments(),
    listTeams(),
  ])

  const uses = userUses({
    actions,
    assignedRuns: assignedRuns.length,
    workflowsAuthored: templates.filter((t) => t.createdBy === userId).length,
    projectsOwned: projects.filter((p) => p.ownerId === userId).length,
    projectMemberships: projects.filter((p) => p.memberIds.includes(userId as UserId)).length,
    departmentsHeaded: departments.filter((d) => d.headUserId === userId).length,
    teamsLed: teams.filter((t) => t.leadUserId === userId).length,
  })

  const blockedBy = personBlockedMessage(person.name, uses)
  if (blockedBy) return refuse(blockedBy)

  await deleteNotificationsForUser(userId as UserId)
  await deleteUser(userId as UserId)
  refreshed()
  return { ok: true, message: `${person.name} deleted.` }
}

