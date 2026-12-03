/**
 * ADMIN — people, roles and the mapping between them (spec §45).
 *
 * Role assignment is the important part: it is what makes a workflow survive
 * somebody leaving, which is the promise §6 makes.
 *
 * Laid out so every row of tiles ends on one line: people and roles run the
 * full width because they are the long lists; the shorter structure lists
 * pair up and stretch to the taller of the two, so no tile leaves a gap.
 */

import { requireCapability } from '@/lib/auth/dal'
import { Section } from '@/features/management/section'
import { RoleEditor, type RoleOption } from '@/features/admin/role-editor'
import { toggleUserStatusAction } from '@/features/admin/actions'
import { OrgManager } from '@/features/admin/org-editor'
import { UserCreator } from '@/features/admin/user-creator'
import { PasswordReset } from '@/features/admin/password-reset'
import {
  PersonDeleteButton,
  PersonDeleteNotice,
  PersonDeleteScope,
} from '@/features/admin/person-delete'
import {
  PersonEditButton,
  PersonEditForm,
  PersonEditScope,
} from '@/features/admin/person-edit'
import { PersonDeactivate } from '@/features/admin/person-deactivate'
import { countOpenByPerson, tasksPhrase } from '@/features/admin/deactivation'
import { ProjectManager } from '@/features/admin/project-editor'
import {
  createDepartmentAction,
  createRoleAction,
  createTeamAction,
  deleteDepartmentAction,
  deleteRoleAction,
  deleteTeamAction,
  updateDepartmentAction,
  updateRoleAction,
  updateTeamAction,
} from '@/features/admin/org-actions'
import { humanise } from '@/features/my-work/format'
import Link from 'next/link'
import { Hint, buttonClass, rowLinkClass } from '@/features/ui/primitives'
import { listDepartments } from '@/lib/db/repositories/departments'
import { listProjects } from '@/lib/db/repositories/projects'
import { listRoles } from '@/lib/db/repositories/roles'
import { listTeams } from '@/lib/db/repositories/teams'
import { listOpenTaskAssignments } from '@/lib/db/repositories/tasks'
import { listUsers } from '@/lib/db/repositories/users'
import { listActiveTemplates } from '@/lib/db/repositories/workflow-templates'

export default async function AdminPage() {
  const admin = await requireCapability('admin.manage_users')

  const [users, roles, departments, teams, projects, templates, openAssignments] =
    await Promise.all([
      listUsers(),
      listRoles(),
      listDepartments(),
      listTeams(),
      listProjects(),
      listActiveTemplates(),
      listOpenTaskAssignments(),
    ])

  const openCounts = countOpenByPerson(openAssignments)
  const activePeople = users.filter((user) => user.status === 'active')

  const holdersOf = (roleId: string) =>
    users.filter((user) => user.roleIds.includes(roleId as never))

  /**
   * Only active people count as cover.
   *
   * The engine resolves a role to its *active* holders, so counting a
   * deactivated account here would report a role as covered while any workflow
   * routing to it refuses to activate.
   */
  const activeHoldersOf = (roleId: string) =>
    holdersOf(roleId).filter((user) => user.status === 'active')

  return (
    <>
      <div className="mb-6">
        <h1 className="text-[1.625rem] font-bold leading-8 sm:text-[2rem] sm:leading-9 tracking-[-0.02em]">Administration</h1>
        <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-muted">
          People, workflow roles, and the organisation structure behind them.
        </p>
      </div>

      {/* An explicit one-column track below `lg`, so a wide control cannot push
          the page past a phone's edge. */}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-12">
        <Section className="lg:col-span-12" title="People" count={users.length}>
          <div className="px-5 pt-4">
            <Hint>
              Workflow roles decide what work reaches somebody. Their access level,
              shown beside their name, decides what they can see and change. The two
              are independent: an employee can hold three roles, and an administrator
              can hold none.
            </Hint>
          </div>
          <div className="mt-4 border-t border-border">
            <UserCreator
              departments={departments.map((d) => ({ value: d.departmentId, label: d.name }))}
              teams={teams.map((t) => ({ value: t.teamId, label: t.name }))}
              roles={roles.map((r) => ({ value: r.roleId, label: r.name }))}
            />
          </div>

          {/* One person to a row, in three parts: who they are, which roles they
              hold, what can be done to them. It was two people to a row, which
              left a hole whenever the count was odd and squeezed the controls
              under the name; across the full width every row is full. The columns are
              fixed shares, never sized by their content: a row with one button
              fewer (nobody deletes themselves) would otherwise be narrower and
              pull its neighbours out of line. The container, not the viewport,
              decides when it goes three-wide. */}
          <ul className="@container divide-y divide-border border-t border-border">
            {users.map((user) => {
              const roleOptions: RoleOption[] = roles.map((role) => ({
                roleId: role.roleId,
                name: role.name,
                // Active holders only. "Also held by" is read as "somebody else
                // will pick this up", and a deactivated holder will not.
                otherHolders: holdersOf(role.roleId)
                  .filter((holder) => holder.userId !== user.userId)
                  .filter((holder) => holder.status === 'active')
                  .map((holder) => holder.name),
              }))
              const openCount = openCounts.get(user.userId) ?? 0

              return (
                <li key={user.userId} className="px-5 py-4">
                  <PersonDeleteScope
                    userId={user.userId}
                    userName={user.name}
                    isSelf={user.userId === admin.userId}
                  >
                    <PersonEditScope>
                      <div className="grid items-center gap-x-8 gap-y-3 @3xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_19rem]">
                        <div className="min-w-0">
                          <p className="text-sm font-bold [overflow-wrap:anywhere]">
                            {user.name}
                            <span className="ml-2 font-mono text-xs font-normal text-subtle">
                              {user.userId}
                            </span>
                          </p>
                          <p className="mt-0.5 text-xs text-muted [overflow-wrap:anywhere]">
                            {user.email} · {humanise(user.accessLevel)}
                            {openCount > 0 ? ` · ${tasksPhrase(openCount)}` : ''}
                            {user.departmentId
                              ? ` · ${
                                  departments.find(
                                    (department) => department.departmentId === user.departmentId,
                                  )?.name ?? ''
                                }`
                              : ''}
                          </p>
                          {/* Work already stranded on somebody who cannot sign in:
                              the state this whole flow exists to prevent, and it
                              may exist from before. Said, with the way out. */}
                          {user.status === 'inactive' && openCount > 0 ? (
                            <p className="mt-1 text-xs font-medium text-status-overdue">
                              Deactivated, with {tasksPhrase(openCount)} nobody can act on.{' '}
                              <Link
                                href={`/team/${user.userId}`}
                                className="underline underline-offset-2"
                              >
                                Move it from their page
                              </Link>
                            </p>
                          ) : null}
                        </div>

                        <div className="min-w-0">
                          <RoleEditor
                            userId={user.userId}
                            userName={user.name}
                            roles={roleOptions}
                            assigned={user.roleIds}
                            active={user.status === 'active'}
                          />
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <PersonEditButton name={user.name} />
                          <PasswordReset userId={user.userId} userName={user.name} />

                          {/* Said in words, not a greyed button with a hover
                              tooltip: a phone never shows the tooltip, and an
                              administrator who removes themselves leaves nobody
                              able to undo it. */}
                          {user.userId === admin.userId ? (
                            <span className="px-2.5 text-xs text-subtle">
                              This is you, so you cannot deactivate yourself
                            </span>
                          ) : user.status === 'active' ? (
                            <PersonDeactivate
                              userId={user.userId}
                              userName={user.name}
                              openCount={openCount}
                              candidates={activePeople
                                .filter((person) => person.userId !== user.userId)
                                .map((person) => ({ value: person.userId, label: person.name }))}
                            />
                          ) : (
                            <form action={toggleUserStatusAction}>
                              <input type="hidden" name="userId" value={user.userId} />
                              <input type="hidden" name="status" value="active" />
                              <button type="submit" className={buttonClass('quiet', 'sm')}>
                                Reactivate
                              </button>
                            </form>
                          )}

                          <PersonDeleteButton />
                        </div>
                      </div>

                      <PersonEditForm
                        person={{
                          userId: user.userId,
                          name: user.name,
                          email: user.email,
                          phone: user.phone ?? '',
                          accessLevel: user.accessLevel,
                          departmentId: user.departmentId ?? '',
                          teamId: user.teamId ?? '',
                        }}
                        isSelf={user.userId === admin.userId}
                        departments={departments.map((d) => ({ value: d.departmentId, label: d.name }))}
                        teams={teams.map((t) => ({ value: t.teamId, label: t.name }))}
                      />

                      <PersonDeleteNotice />
                    </PersonEditScope>
                  </PersonDeleteScope>
                </li>
              )
            })}
          </ul>
        </Section>

        {/* Roles come straight after people: they are two halves of one
            question, who can do what, and a role nobody holds stalls work. */}
        <Section
          className="lg:col-span-12"
          title="Workflow roles"
          count={roles.length}
          description="A workflow role is a job title that workflow steps are given to, such as Content writer or COO. Whoever holds the role receives that step's work. Deleting a role takes it off the people who hold it; it is refused only while a workflow step still uses it."
        >
          <OrgManager
            label="Role"
            idField="roleId"
            entities={roles.map((role) => {
              const active = activeHoldersOf(role.roleId)
              return {
                id: role.roleId,
                name: role.name,
                detail: `${role.key} · ${active.map((user) => user.name).join(', ')}`,
                description: role.description,
                status: role.status,
                // The one thing this section exists to surface.
                alert: active.length === 0 ? 'Nobody assigned' : undefined,
              }
            })}
            createAction={createRoleAction}
            updateAction={updateRoleAction}
            deleteAction={deleteRoleAction}
            describable
            columns
            hint="A role with nobody active in it will stall any workflow routing to it."
          />
        </Section>

        {/* Structure: two short lists, side by side and the same height. */}
        <Section
          fill
          className="lg:col-span-6"
          title="Departments"
          count={departments.length}
          description="Delete is refused while anybody or any workflow still points at it. Set it inactive instead to retire it."
        >
          <OrgManager
            label="Department"
            idField="departmentId"
            entities={departments.map((department) => ({
              id: department.departmentId,
              name: department.name,
              detail: department.description,
              description: department.description,
              status: department.status,
            }))}
            createAction={createDepartmentAction}
            updateAction={updateDepartmentAction}
            deleteAction={deleteDepartmentAction}
            describable
          />
        </Section>

        <Section
          fill
          className="lg:col-span-6"
          title="Teams"
          count={teams.length}
          description="A team sits inside a department. Delete is refused while anybody still belongs to it."
        >
          <OrgManager
            label="Team"
            idField="teamId"
            entities={teams.map((team) => ({
              id: team.teamId,
              name: team.name,
              detail: team.departmentId
                ? departments.find((d) => d.departmentId === team.departmentId)?.name
                : undefined,
              status: team.status,
            }))}
            createAction={createTeamAction}
            updateAction={updateTeamAction}
            deleteAction={deleteTeamAction}
            selectField={{
              name: 'departmentId',
              label: 'Department',
              options: departments.map((d) => ({ value: d.departmentId, label: d.name })),
            }}
          />
        </Section>

        {/* What runs: the initiatives, and the processes that run inside them. */}
        <Section
          fill
          className="lg:col-span-7"
          title="Major Projects"
          count={projects.length}
          description="The initiatives workflows run inside. The owner and team show on the project dashboard."
        >
          <ProjectManager
            projects={projects.map((project) => ({
              projectId: project.projectId,
              name: project.name,
              description: project.description,
              status: project.status,
              ownerId: project.ownerId,
              memberIds: project.memberIds,
              color: project.color,
            }))}
            people={users
              .filter((person) => person.status === 'active')
              .map((person) => ({ value: person.userId, label: person.name }))}
          />
        </Section>

        <Section
          fill
          className="lg:col-span-5"
          title="Workflows"
          count={templates.length}
          description="Open one to edit it in the Workflow Builder. A published version is immutable; editing creates the next one."
        >
          <ul className="divide-y divide-border">
            {templates.map((template) => (
              <li
                key={`${template.workflowId}-${template.version}`}
                className="transition-ui relative flex items-center gap-4 px-5 py-3.5 text-sm hover:bg-surface-sunken"
              >
                <span className="min-w-0 flex-1">
                  <Link
                    href={`/workflows/${template.workflowId}/${template.version}`}
                    className={`block font-bold underline-offset-4 hover:text-accent hover:underline [overflow-wrap:anywhere] ${rowLinkClass}`}
                  >
                    {template.name}
                  </Link>
                  <span className="font-mono text-xs text-subtle">
                    {template.workflowId} · v{template.version}
                  </span>
                </span>
                <span className="shrink-0 text-xs font-medium text-muted">
                  {template.stages.length} {template.stages.length === 1 ? 'stage' : 'stages'}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      </div>
    </>
  )
}

export const dynamic = 'force-dynamic'

export const metadata = { title: 'Administration' }
