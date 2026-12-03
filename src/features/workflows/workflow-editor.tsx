'use client'

/**
 * THE WORKFLOW BUILDER (spec §34, §35).
 *
 * Holds the whole template in state and posts it as one document, so a stage
 * can be renamed, reordered or rerouted without a round trip per keystroke.
 * Problems are computed with the same validator the server publishes against,
 * so what the editor shows and what publishing allows never disagree.
 */

import { ArrowDown, ArrowUp, CircleAlert, CircleCheck, Copy, Trash2 } from 'lucide-react'
import { motion } from 'motion/react'
import { DURATION, EASE } from '@/features/ui/motion'
import { IconButton, Pill, buttonClass } from '@/features/ui/primitives'
import { useActionState, useMemo, useState } from 'react'
import { TEXT_LIMITS } from '@/lib/validation/bounds'
import { describeRemoval, removeStageFrom, replaceStageIn, type StageList } from './stage-edits'
import Link from 'next/link'
import { StageForm } from './stage-form'
import { useLeaveWarning } from './use-leave-warning'
import {
  publishWorkflowAction,
  saveWorkflowAction,
  type BuilderState,
} from './actions'
import { validateTemplate } from '@/lib/workflow/template-validation'
import type { RoleId } from '@/lib/types/ids'
import type { StageDefinition } from '@/lib/types/workflow'

const IDLE: BuilderState = { ok: null }

/** Selection sentinel meaning "the last stage, whatever it turns out to be". */
const LAST = Symbol('last stage')

/** How many removals are remembered. Only the newest is ever offered at once. */
const MAX_UNDOABLE = 20

/** A removal that can be taken back: the stages before it, and the document after. */
interface Removal {
  /** In words, for the message: `the field "Deal value" from "Review"`. */
  what: string
  before: {
    stages: StageDefinition[]
    initialStageKey: string
    selectedKey: string | typeof LAST
  }
  after: string
}

export interface RoleOption {
  roleId: string
  name: string
  holders: string[]
}

export interface ProjectOption {
  projectId: string
  name: string
}

export interface DepartmentOption {
  departmentId: string
  name: string
}

/**
 * The template as the editor needs it.
 *
 * Rebuilt field by field rather than passing the stored document, so Mongo's
 * `_id` never crosses into a client component.
 */
export interface EditableTemplate {
  workflowId: string
  version: number
  name: string
  description?: string
  projectId?: string
  departmentId?: string
  stages: StageDefinition[]
  initialStageKey: string
  status: string
}

interface Props {
  template: EditableTemplate
  roles: RoleOption[]
  projects: ProjectOption[]
  departments: DepartmentOption[]
  /** Versions cannot be edited once work is pinned to them (spec §38). */
  editable: boolean
}

/** Turn a stage name into a usable machine key. */
function toKey(name: string, taken: string[]): string {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .replace(/^([0-9])/, 'stage_$1') || 'stage'

  let candidate = base
  let suffix = 2
  while (taken.includes(candidate)) {
    candidate = `${base}_${suffix}`
    suffix += 1
  }
  return candidate
}

export function WorkflowEditor({
  template,
  roles,
  projects,
  departments,
  editable,
}: Props) {
  const [name, setName] = useState(template.name)
  const [description, setDescription] = useState(template.description ?? '')
  const [projectId, setProjectId] = useState(template.projectId ?? '')
  const [departmentId, setDepartmentId] = useState(template.departmentId ?? '')
  const [stages, setStages] = useState<StageDefinition[]>(template.stages)
  const [initialStageKey, setInitialStageKey] = useState(template.initialStageKey)

  /**
   * Which stage is open, tracked by key rather than position.
   *
   * Positions shift when stages are reordered or removed, and a click handler
   * that captured one would act on whatever moved into its place. The sentinel
   * means "whichever is last", so adding a stage selects the new one without
   * needing to know the length while the update is still in flight.
   */
  const [selectedKey, setSelectedKey] = useState<string | typeof LAST>(
    template.stages[0]?.key ?? LAST,
  )
  const selected =
    selectedKey === LAST
      ? Math.max(0, stages.length - 1)
      : Math.max(0, stages.findIndex((candidate) => candidate.key === selectedKey))
  const setSelected = (index: number) => setSelectedKey(stages[index]?.key ?? LAST)

  const problems = useMemo(
    () => validateTemplate({ name, stages, initialStageKey }),
    [name, stages, initialStageKey],
  )

  const serialise = (listed: StageDefinition[], initial: string) =>
    JSON.stringify({
      name,
      description,
      projectId,
      departmentId,
      stages: listed,
      initialStageKey: initial,
    })
  const serialised = serialise(stages, initialStageKey)

  /**
   * Removals that can be taken back, newest last.
   *
   * Each remembers the stages as they were, and the document as it stood the
   * moment after. Undo is offered only while the document still is exactly
   * that: restoring a snapshot over later edits would quietly throw them away,
   * so the moment anything else changes the offer goes, and nothing is lost
   * by pressing it.
   */
  const [removals, setRemovals] = useState<Removal[]>([])
  const lastRemoval = removals.at(-1)
  const undoable = lastRemoval && lastRemoval.after === serialised ? lastRemoval : undefined

  const rememberRemoval = (what: string, next: StageList) =>
    setRemovals((current) => [
      ...current.slice(-(MAX_UNDOABLE - 1)),
      {
        what,
        before: { stages, initialStageKey, selectedKey },
        after: serialise(next.stages, next.initialStageKey),
      },
    ])

  const undoRemoval = () => {
    if (!undoable) return
    setStages(undoable.before.stages)
    setInitialStageKey(undoable.before.initialStageKey)
    setSelectedKey(undoable.before.selectedKey)
    setRemovals((current) => current.slice(0, -1))
  }

  /**
   * The document as the server last stored it, to tell whether what is on
   * screen would be lost by leaving. It starts as the page was loaded and
   * moves only when a save — or a publish, which saves first — succeeds.
   */
  const [stored, setStored] = useState(serialised)
  const unsaved = editable && serialised !== stored
  useLeaveWarning(unsaved)

  /** The document a refusal was about, so the refusal can retire when it changes. */
  const [refusedFor, setRefusedFor] = useState<string | null>(null)

  const [saveState, save, saving] = useActionState(
    async (previous: BuilderState, formData: FormData) => {
      const result = await saveWorkflowAction(previous, formData)
      if (result.ok) setStored(String(formData.get('template')))
      setRefusedFor(result.ok ? null : String(formData.get('template')))
      return result
    },
    IDLE,
  )
  const [publishState, publish, publishing] = useActionState(
    async (previous: BuilderState, formData: FormData) => {
      const result = await publishWorkflowAction(previous, formData)
      if (result.ok) setStored(String(formData.get('template')))
      setRefusedFor(result.ok ? null : String(formData.get('template')))
      return result
    },
    IDLE,
  )

  const stage = stages[selected]
  const problemsFor = (key: string) => problems.filter((problem) => problem.stageKey === key)

  const replaceStage = (index: number, next: StageDefinition) => {
    const result = replaceStageIn(stages, initialStageKey, index, next)

    // An edit that took something out of the stage can be taken back.
    const gone = describeRemoval(stages[index], next)
    if (gone) {
      rememberRemoval(`${gone} from "${stages[index].name || stages[index].key}"`, result)
    }

    setStages(result.stages)
    setInitialStageKey(result.initialStageKey)
  }

  const addStage = () => {
    // Everything is derived inside the updater: reading `stages` here would
    // use the value from the last render, so several quick clicks would all
    // generate the same stage key.
    setStages((current) => {
      const key = toKey(`Stage ${current.length + 1}`, current.map((s) => s.key))
      const created: StageDefinition = {
        key,
        name: `Stage ${current.length + 1}`,
        instructions: '',
        // Asks who, rather than answering for them. It defaulted to whoever
        // started the workflow, so a stage nobody changed sent every step
        // to the starter while the builder called the workflow sound. An
        // unchosen role is a problem the validator names, and Publish waits.
        assignees: [{ mode: 'role', roleId: '' as RoleId }],
        completionRule: 'any',
        fields: [],
        files: [],
        checklist: [],
        priority: 'medium',
        requiresApproval: false,
        nextStageKey: null,
      }
      // Hook the previous last stage onto the new one, which is nearly always
      // what someone adding a stage at the end means.
      const previous = current.at(-1)
      const linked =
        previous && previous.nextStageKey === null
          ? current.map((candidate, i) =>
              i === current.length - 1 ? { ...candidate, nextStageKey: key } : candidate,
            )
          : current

      return [...linked, created]
    })
    setSelectedKey(LAST)
  }

  const duplicateStage = (index: number) => {
    const source = stages[index]
    // The copy keeps everything except its identity and its routing: where a
    // duplicated stage belongs in the flow is a decision, not a default.
    const key = toKey(`${source.name} copy`, stages.map((candidate) => candidate.key))
    const copy: StageDefinition = {
      ...structuredClone(source),
      key,
      name: `${source.name} copy`,
      nextStageKey: null,
    }

    setStages((current) => [
      ...current.slice(0, index + 1),
      copy,
      ...current.slice(index + 1),
    ])
    setSelectedKey(key)
  }

  const moveStage = (index: number, delta: number) => {
    const target = index + delta
    if (target < 0 || target >= stages.length) return
    setStages((current) => {
      const next = [...current]
      ;[next[index], next[target]] = [next[target], next[index]]
      return next
    })
  }

  const removeStage = (index: number) => {
    const removed = stages[index]
    const result = removeStageFrom(stages, initialStageKey, index)

    rememberRemoval(`the stage "${removed.name || removed.key}"`, result)

    setStages(result.stages)
    setInitialStageKey(result.initialStageKey)
    if (selectedKey === removed.key) setSelectedKey(LAST)
  }

  // A refusal describes the document that was sent. Once it has been edited the
  // refusal may no longer be true, and leaving it up made a fixed workflow still
  // read as broken, so it only shows while the document is unchanged.
  const status = [publishState, saveState].find(
    (candidate) => candidate.ok !== null && (candidate.ok || refusedFor === serialised),
  )

  /** Open the stage a problem is on, or the list when it belongs to none. */
  const showProblem = (stageKey: string | undefined) => {
    if (stageKey && stages.some((candidate) => candidate.key === stageKey)) {
      setSelectedKey(stageKey)
      document.getElementById('stage-editor')?.scrollIntoView({ behavior: 'smooth' })
      return
    }
    document.getElementById('workflow-problems')?.scrollIntoView({ behavior: 'smooth' })
  }

  return (
    <div className="space-y-6">
      <section className="grid gap-3 rounded-2xl border border-border bg-surface p-4 sm:grid-cols-3">
        <label className="flex flex-col gap-1 sm:col-span-1">
          <span className="text-xs font-medium text-muted">
            Workflow name
          </span>
          <input
            className="rounded-md border border-border bg-surface px-2.5 py-1.5 text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent-soft"
            value={name}
            maxLength={TEXT_LIMITS.name}
            onChange={(event) => setName(event.target.value)}
            disabled={!editable}
          />
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-muted">
            Major Project
          </span>
          <select
            className="rounded-md border border-border bg-surface px-2.5 py-1.5 text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent-soft"
            value={projectId}
            onChange={(event) => setProjectId(event.target.value)}
            disabled={!editable}
          >
            <option value="">Not tied to a project</option>
            {projects.map((project) => (
              <option key={project.projectId} value={project.projectId}>
                {project.name}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-muted">
            Department
          </span>
          <select
            className="rounded-md border border-border bg-surface px-2.5 py-1.5 text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent-soft"
            value={departmentId}
            onChange={(event) => setDepartmentId(event.target.value)}
            disabled={!editable}
          >
            <option value="">Not tied to a department</option>
            {departments.map((department) => (
              <option key={department.departmentId} value={department.departmentId}>
                {department.name}
              </option>
            ))}
          </select>
        </label>

        {/* The whole row: it was a third of the width, so a sentence of
            description cut itself off in the middle of a word. */}
        <label className="flex flex-col gap-1 sm:col-span-3">
          <span className="text-xs font-medium text-muted">
            Description
          </span>
          <input
            className="rounded-md border border-border bg-surface px-2.5 py-1.5 text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent-soft"
            value={description}
            maxLength={TEXT_LIMITS.description}
            onChange={(event) => setDescription(event.target.value)}
            disabled={!editable}
          />
        </label>
      </section>

      {problems.length > 0 ? (
        <section
          id="workflow-problems"
          className="scroll-mt-32 flex gap-3 rounded-2xl border border-status-overdue/30 bg-status-overdue-soft px-5 py-4"
        >
          <CircleAlert size={16} strokeWidth={1.75} aria-hidden className="mt-0.5 shrink-0 text-status-overdue" />
          <div className="min-w-0">
          <p className="text-sm font-medium text-status-overdue">
            {problems.length} thing{problems.length === 1 ? '' : 's'} to fix before this can be
            published
          </p>
          <ul className="mt-1 list-inside list-disc space-y-0.5 text-sm text-muted">
            {problems.slice(0, 8).map((problem, index) => (
              <li key={index}>{problem.message}</li>
            ))}
          </ul>
          </div>
        </section>
      ) : editable ? (
        // Only a draft is waiting to be published; saying a live version "can
        // be published" contradicted the page header beside it.
        <p
          role="status"
          className="flex items-center gap-3 rounded-2xl border border-status-complete/30 bg-status-complete-soft px-5 py-3 text-sm font-medium text-status-complete"
        >
          <CircleCheck size={16} strokeWidth={1.75} aria-hidden className="shrink-0" />
          This workflow is sound and can be published.
        </p>
      ) : null}

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        {/* Sticky: the editor beside it is several screens tall, and the list
            of stages is how you move between them. */}
        <section className="self-start overflow-hidden rounded-2xl border border-border bg-surface lg:sticky lg:top-4">
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <h2 className="text-sm font-semibold">
              Stages <span className="font-normal text-subtle">{stages.length}</span>
            </h2>
            {editable ? (
              <button
                type="button"
                onClick={addStage}
                className={buttonClass('secondary', 'sm')}
              >
                Add stage
              </button>
            ) : null}
          </div>

          <ol className="divide-y divide-border">
            {stages.map((candidate, index) => {
              const issues = problemsFor(candidate.key).length
              return (
                // Keyed by the stage itself, not its slot, so moving a stage
                // moves its row instead of rewriting whichever row is there;
                // that is what lets the move be seen. Stage keys are unique
                // (toKey makes them so). Position only, never scale, and no
                // animation on first paint.
                <motion.li
                  key={candidate.key}
                  layout="position"
                  initial={false}
                  transition={{ duration: DURATION.base, ease: EASE }}
                >
                  <div
                    className={`flex items-center gap-2 px-3 py-2 ${
                      index === selected ? 'bg-accent-soft' : ''
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelected(index)}
                      aria-current={index === selected ? 'true' : undefined}
                      className="min-w-0 flex-1 text-left"
                    >
                      {/* The tags wrap under the name rather than pushing the
                          row's buttons out of a narrow panel. */}
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium">
                        <span className="tabular-nums text-subtle">{index + 1}</span>
                        <span className="[overflow-wrap:anywhere]">
                          {candidate.name || candidate.key}
                        </span>
                        {candidate.key === initialStageKey ? (
                          <Pill tone="neutral">Start</Pill>
                        ) : null}
                        {candidate.requiresApproval ? (
                          <Pill tone="action">Approval</Pill>
                        ) : null}
                        {candidate.conditions && candidate.conditions.length > 0 ? (
                          <span title="Only runs when its conditions hold">
                            <Pill tone="neutral">Conditional</Pill>
                          </span>
                        ) : null}
                      </span>
                      <span className="block font-mono text-xs text-subtle">
                        {candidate.key}
                        {issues > 0 ? (
                          <span className="ml-2 text-status-overdue">
                            {issues} issue{issues === 1 ? '' : 's'}
                          </span>
                        ) : null}
                      </span>
                    </button>

                    {editable ? (
                      <span className="flex shrink-0 items-center gap-1">
                        <IconButton
                          as={ArrowUp}
                          label="Move stage up"
                          type="button"
                          onClick={() => moveStage(index, -1)}
                          disabled={index === 0}
                        />
                        <IconButton
                          as={ArrowDown}
                          label="Move stage down"
                          type="button"
                          onClick={() => moveStage(index, 1)}
                          disabled={index === stages.length - 1}
                        />
                        <IconButton
                          as={Copy}
                          label="Duplicate stage"
                          type="button"
                          onClick={() => duplicateStage(index)}
                        />
                        <IconButton
                          as={Trash2}
                          label={
                            stages.length === 1
                              ? 'A workflow needs at least one stage'
                              : 'Delete stage'
                          }
                          type="button"
                          className="hover:bg-status-overdue-soft hover:text-status-overdue"
                          onClick={() => removeStage(index)}
                          disabled={stages.length === 1}
                        />
                      </span>
                    ) : null}
                  </div>
                </motion.li>
              )
            })}
          </ol>
        </section>

        <section id="stage-editor" className="scroll-mt-32 rounded-2xl border border-border bg-surface p-4">
          {stage ? (
            editable ? (
              <StageForm
                key={selected}
                stage={stage}
                stages={stages}
                roles={roles}
                isInitial={stage.key === initialStageKey}
                onChange={(next) => replaceStage(selected, next)}
                onMakeInitial={() => setInitialStageKey(stage.key)}
              />
            ) : (
              <ReadOnlyStage stage={stage} stages={stages} />
            )
          ) : (
            <p className="text-sm text-muted">Add a stage to begin.</p>
          )}
        </section>
      </div>

      {editable ? (
        <div className="sticky bottom-0 flex flex-wrap items-center gap-3 border-t border-border bg-background py-3">
          <form action={save}>
            <input type="hidden" name="workflowId" value={template.workflowId} />
            <input type="hidden" name="version" value={template.version} />
            <input type="hidden" name="template" value={serialised} />
            <button
              type="submit"
              disabled={saving || publishing}
              className={buttonClass('secondary', 'lg')}
            >
              {saving ? 'Saving…' : 'Save draft'}
            </button>
          </form>

          <form action={publish}>
            <input type="hidden" name="workflowId" value={template.workflowId} />
            <input type="hidden" name="version" value={template.version} />
            {/* Publish saves what is on screen first, so there is never a
                gap between what was checked and what goes live. */}
            <input type="hidden" name="template" value={serialised} />
            <button
              type="submit"
              disabled={saving || publishing || problems.length > 0}
              className={buttonClass('primary', 'lg')}
            >
              {publishing ? 'Publishing…' : `Publish version ${template.version}`}
            </button>
          </form>

          {unsaved && !saving && !publishing ? (
            <span className="text-xs font-medium text-status-action">Unsaved changes</span>
          ) : null}

          {/* Right where the eye already is after pressing Remove, and gone
              the moment anything else changes, so it can never undo more
              than it says. */}
          {undoable ? (
            <span role="status" className="flex items-center gap-2 text-sm">
              <span className="text-muted">Removed {undoable.what}.</span>
              <button
                type="button"
                onClick={undoRemoval}
                className="rounded-md px-1.5 py-0.5 font-semibold text-accent underline underline-offset-2 transition-ui hover:bg-accent-soft"
              >
                Undo
              </button>
            </span>
          ) : null}

          {status && status.ok !== null ? (
            <div role="status" className="space-y-1">
              <p
                className={`text-sm ${
                  status.ok ? 'text-status-complete' : 'text-status-overdue'
                }`}
              >
                {status.message}
              </p>
              {/* The detail behind a refusal. It was always carried back and
                  never shown, so a rejected publish said only that it had
                  been rejected, and a document the server could not read
                  said nothing about which part of it. */}
              {!status.ok && status.problems && status.problems.length > 0 ? (
                <ul className="list-inside list-disc space-y-0.5 text-xs text-muted">
                  {status.problems.slice(0, 8).map((problem) => (
                    <li key={problem}>{problem}</li>
                  ))}
                  {status.problems.length > 8 ? (
                    <li>and {status.problems.length - 8} more.</li>
                  ) : null}
                </ul>
              ) : null}
            </div>
          ) : problems.length > 0 ? (
            /* The reason, at the button. Publish used to go grey with the
               explanation 1,100px up the page and only a hover tooltip here,
               which a touch screen never shows. */
            <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
              <span className="text-status-overdue">
                Not yet: {problems[0].message}
                {problems.length > 1 ? ` (and ${problems.length - 1} more)` : ''}
              </span>
              <button
                type="button"
                onClick={() => showProblem(problems[0].stageKey)}
                className="font-medium text-accent underline-offset-2 hover:underline"
              >
                {problems[0].stageKey ? 'Take me there' : 'See the list'}
              </button>
            </p>
          ) : (
            <p className="text-sm text-subtle">
              Publishing only affects work started afterwards.
            </p>
          )}
        </div>
      ) : (
        <p className="rounded-2xl border border-border bg-surface px-4 py-3 text-sm text-muted">
          This version is published, so it cannot be changed: work already running is
          following it. Use the edit button at the top of the page to make a new
          version and change that instead.{' '}
          <Link href="/workflows" className="text-accent underline-offset-4 hover:underline">
            Back to workflows
          </Link>
        </p>
      )}
    </div>
  )
}


/**
 * A stage as it reads on a published version.
 *
 * Says the same words as the editor, so a person who has seen one has seen the
 * other, and names the stages a stage points at: it used to print their
 * internal names, which is what `stage_2` is and not what anybody calls it.
 */
function ReadOnlyStage({
  stage,
  stages,
}: {
  stage: StageDefinition
  stages: StageDefinition[]
}) {
  const nameOfStage = (key: string | null | undefined) =>
    stages.find((candidate) => candidate.key === key)?.name || key || ''

  return (
    <dl className="grid gap-x-10 gap-y-5 text-sm sm:grid-cols-2">
      <Row label="Stage">{stage.name}</Row>
      <Row label="Internal name">
        <span className="font-mono text-xs">{stage.key}</span>
      </Row>
      {stage.instructions ? (
        <Row label="Instructions" wide>
          {stage.instructions}
        </Row>
      ) : null}
      <Row label="Who finishes it">
        {stage.completionRule === 'all' ? 'Everyone must finish' : 'Either one finishes it'}
      </Row>
      <Row label="Priority">
        <span className="capitalize">{stage.priority}</span>
      </Row>
      {stage.dueInHours ? <Row label="Due in">{stage.dueInHours} hours</Row> : null}
      {stage.slaHours ? (
        <Row label="Flag as stuck after">{stage.slaHours} hours</Row>
      ) : null}
      <Row label="Approval">
        {stage.requiresApproval
          ? `Yes, rejected work goes to ${nameOfStage(stage.rejectTargetStageKey)}`
          : 'No'}
      </Row>
      <Row label="Continues to">
        {stage.nextStageKey ? nameOfStage(stage.nextStageKey) : 'Finishes the workflow'}
      </Row>
      <Row label="Collects">
        {stage.fields.length} field{stage.fields.length === 1 ? '' : 's'},{' '}
        {stage.files.length} file{stage.files.length === 1 ? '' : 's'},{' '}
        {stage.checklist.length} checklist item{stage.checklist.length === 1 ? '' : 's'}
      </Row>
    </dl>
  )
}

function Row({
  label,
  children,
  wide = false,
}: {
  label: string
  children: React.ReactNode
  /** Takes the whole row, for text that reads as a sentence. */
  wide?: boolean
}) {
  return (
    <div className={wide ? 'sm:col-span-2' : ''}>
      <dt className="text-xs font-medium text-muted">{label}</dt>
      <dd className="mt-1 leading-relaxed">{children}</dd>
    </div>
  )
}
