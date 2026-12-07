'use client'

/**
 * The working surface of a task: fields, checklist and the actions that move
 * the workflow on (spec §11, §13, §14).
 *
 * One form holds the stage's inputs, and each button submits it to a different
 * action, so a half-finished checklist is not lost by choosing Save rather than
 * Complete.
 */

import { buttonClass, fieldClass } from '@/features/ui/primitives'
import { useActionState, useEffect, useRef, useState, useTransition } from 'react'
import {
  approveAction,
  completeStageAction,
  requestChangesAction,
  saveProgressAction,
  type TaskActionState,
} from './actions'
import { DATE_LIMITS, NUMBER_LIMITS, TEXT_LIMITS } from '@/lib/validation/bounds'
import type { ChecklistItemState } from '@/lib/types/task'
import type {
  ChecklistItemDefinition,
  FieldDefinition,
  StageDefinition,
} from '@/lib/types/workflow'
import type { StageOutcome } from './queries'
import type { FieldValue } from '@/lib/types/instance'

const IDLE: TaskActionState = { ok: null }

interface Props {
  taskId: string
  stage: StageDefinition
  fieldValues: Record<string, FieldValue>
  checklist: ChecklistItemState[]
  /** Whether each required file slot has been satisfied. */
  missingFiles: string[]
  /** A revision needs its files again: last time's do not count towards it. */
  isRevision?: boolean
  /** Where completing this sends the work, so the button can say so. */
  outcome: StageOutcome
  sendBack?: StageOutcome
}

/** "goes to Quality Check (Ananya)", or why it cannot be said. */
function describe(outcome: StageOutcome): string {
  if (outcome.kind === 'finish') return 'finishes this workflow'
  if (outcome.people.length === 0) {
    // The engine will refuse to activate a stage nobody holds, so saying so
    // here is a warning rather than a promise.
    return `goes to ${outcome.stageName}, but nobody holds it yet`
  }
  return `goes to ${outcome.stageName} (${outcome.people.join(', ')})`
}

export function TaskForm({
  taskId,
  stage,
  fieldValues,
  checklist,
  missingFiles,
  isRevision = false,
  outcome,
  sendBack,
}: Props) {
  /**
   * When Save progress last worked. It used to give no sign at all, so the
   * one button that is always safe to press looked as though it did
   * nothing, and people pressed Complete to be sure their work was kept.
   */
  const [savedAt, setSavedAt] = useState<Date | null>(null)
  const [saveState, save, saving] = useActionState(
    async (previous: TaskActionState, formData: FormData) => {
      const result = await saveProgressAction(previous, formData)
      if (result.ok) setSavedAt(new Date())
      return result
    },
    IDLE,
  )
  const [completeState, complete, completing] = useActionState(completeStageAction, IDLE)
  const [approveState, approveNow, approving] = useActionState(approveAction, IDLE)
  const [rejectState, reject, rejecting] = useActionState(requestChangesAction, IDLE)

  const busy = saving || completing || approving || rejecting

  /**
   * Submitting without letting React reset the form.
   *
   * React resets a form after any function action runs — it requests the
   * reset before calling the action, whatever the action returns, so a
   * refusal is reset exactly like a success. Every answer typed into this
   * form was being thrown away the moment the server said one field was
   * missing: a whole draft gone because the headline was blank, with
   * nothing saved and no way back.
   *
   * Preventing the browser's submit and dispatching here takes that path
   * away. React sees the event was handled and that a transition started,
   * and does not reset. The buttons keep their formAction, so the form
   * still works before the page has finished loading its scripts; once it
   * has, this takes over.
   */
  const [, startSubmit] = useTransition()
  const dispatchers = {
    save,
    complete,
    approve: approveNow,
    reject,
  } as const
  type Intent = keyof typeof dispatchers

  /**
   * Which button was pressed last, so its answer is the one shown.
   *
   * Each button keeps its own result, and the screen used to show whichever
   * came first in a fixed list. Press Request changes without a note, then
   * Approve with a checklist item unticked, and the page went on saying a
   * note was needed — the send-back's old refusal, not Approve's real one.
   */
  const [lastIntent, setLastIntent] = useState<Intent | null>(null)

  /**
   * What a refusal is headed, named for what was refused. Every refusal
   * said "This step cannot be completed yet", including a send-back — the
   * wrong verb, and "step" where the rest of the product says "stage".
   */
  const REFUSED: Record<Intent, string> = {
    save: 'This could not be saved',
    complete: 'This stage cannot be completed yet',
    approve: 'This cannot be approved yet',
    reject: 'This cannot be sent back yet',
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLElement | null
    const intent = submitter?.dataset.intent as Intent | undefined
    // Enter in a text field submits through the first button, which is Save
    // progress. Falling back to it is the safe choice: it never hands work on.
    const chosen: Intent = intent && intent in dispatchers ? intent : 'save'
    setLastIntent(chosen)
    const formData = new FormData(event.currentTarget)
    startSubmit(() => dispatchers[chosen](formData))
  }
  const states: Record<Intent, typeof saveState> = {
    save: saveState,
    complete: completeState,
    approve: approveState,
    reject: rejectState,
  }
  // Before scripts load, buttons submit through formAction and nothing is
  // recorded here; only one of them can have answered by then. Whichever it
  // was decides both the errors and their heading, so the two always match.
  const shownIntent: Intent | undefined =
    lastIntent ??
    (['reject', 'approve', 'complete', 'save'] as const).find(
      (intent) => states[intent].ok !== null,
    )
  const state = shownIntent ? states[shownIntent] : undefined

  // A refusal that names a field is shown on that field. The summary above
  // the buttons still lists everything, because a problem scrolled out of
  // view is a form that looks as though it did nothing.
  const problems = new Map<string, string>()
  if (state && state.ok === false) {
    for (const error of state.errors) {
      if (error.key && !problems.has(error.key)) problems.set(error.key, error.message)
    }
  }

  // Held in component state so a refused completion keeps what the user
  // ticked: losing seventeen checks to one missing file would be punishing.
  const [checked, setChecked] = useState(
    () => new Set(checklist.filter((item) => item.checked).map((item) => item.key)),
  )
  const doneCount = checked.size

  /**
   * Keeps the boxes on screen equal to the ticks in state.
   *
   * Written when React's form reset emptied the boxes while the count stayed
   * right. The submit handler above no longer lets that reset happen, so
   * this is now a guard rather than the fix: anything else that touches the
   * DOM checkboxes is put back to what will actually be submitted.
   */
  const checklistRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const inputs = checklistRef.current?.querySelectorAll<HTMLInputElement>(
      'input[type="checkbox"][name^="check:"]',
    )
    inputs?.forEach((input) => {
      const key = input.name.slice('check:'.length)
      input.checked = checked.has(key)
    })
  })

  const toggle = (key: string, isChecked: boolean) =>
    setChecked((previous) => {
      const next = new Set(previous)
      if (isChecked) next.add(key)
      else next.delete(key)
      return next
    })

  return (
    <form className="space-y-6" onSubmit={submit}>
      <input type="hidden" name="taskId" value={taskId} />

      {stage.fields.length > 0 ? (
        <section className="space-y-4">
          <h2 className="text-sm font-semibold">What you need to record</h2>
          {stage.fields.map((field) => (
            <Field
              key={field.key}
              field={field}
              value={fieldValues[field.key]}
              problem={problems.get(field.key)}
            />
          ))}
        </section>
      ) : null}

      {stage.checklist.length > 0 ? (
        <section>
          <div className="mb-2 flex items-baseline justify-between">
            <h2 className="text-sm font-semibold">Checklist</h2>
            <span
              className={`text-xs ${
                doneCount === stage.checklist.length
                  ? 'text-status-complete'
                  : 'text-muted'
              }`}
            >
              {doneCount} / {stage.checklist.length} completed
            </span>
          </div>
          <ChecklistGroups
            ref={checklistRef}
            items={stage.checklist}
            checked={checked}
            onToggle={toggle}
          />
        </section>
      ) : null}

      {stage.requiresApproval ? (
        <section>
          <label className="flex flex-col gap-2">
            <span className="text-sm font-semibold">Comment</span>
            <span className="text-xs text-muted">
              Required when requesting changes, so the person revising knows what
              to fix.
            </span>
            <textarea
              name="comment"
              rows={3}
              maxLength={TEXT_LIMITS.comment}
              className={fieldClass}
            />
          </label>
        </section>
      ) : null}

      {state && state.ok === false ? (
        <div
          role="alert"
          className="rounded-md border border-border bg-accent-soft px-3 py-2 text-sm"
        >
          <p className="font-medium text-status-overdue">
            {REFUSED[shownIntent ?? 'save']}
          </p>
          <ul className="mt-1 list-inside list-disc space-y-0.5 text-muted">
            {state.errors.map((error) => (
              <li key={`${error.code}-${error.key ?? ''}`}>{error.message}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {missingFiles.length > 0 ? (
        <p className="text-xs text-muted">
          {isRevision
            ? `Still needed: ${missingFiles.join(', ')}. Upload the revised version using the files panel; the earlier one does not count for this pass.`
            : `Still needed: ${missingFiles.join(', ')}. Add using the files panel.`}
        </p>
      ) : null}

      {/* What the button will cause, beside the button. The hand-off is the
          product's whole promise and it used to happen silently. */}
      <div className="flex flex-col gap-3 border-t border-border pt-4">
        <p className="text-xs text-muted">
          {stage.requiresApproval ? (
            <>
              Approving {describe(outcome)}.
              {sendBack ? <> Sending it back {describe(sendBack)}.</> : null}
            </>
          ) : (
            <>Completing this {describe(outcome)}.</>
          )}
        </p>

        <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          formAction={save}
          data-intent="save"
          disabled={busy}
          className={buttonClass('secondary', 'lg')}
        >
          {saving ? 'Saving…' : 'Save progress'}
        </button>

        {stage.requiresApproval ? (
          <>
            <button
              type="submit"
              formAction={approveNow}
          data-intent="approve"
              disabled={busy}
              className={buttonClass('primary', 'lg')}
            >
              {/* Not "Approve final": most approvals are not the last stage,
                  and the line above already says where approving sends it. */}
              {approving ? 'Approving…' : 'Approve'}
            </button>
            <button
              type="submit"
              formAction={reject}
          data-intent="reject"
              disabled={busy}
              className={buttonClass('danger', 'lg')}
            >
              {rejecting ? 'Sending back…' : 'Request changes'}
            </button>
          </>
        ) : (
          <button
            type="submit"
            formAction={complete}
          data-intent="complete"
            disabled={busy}
            className={buttonClass('primary', 'lg')}
          >
            {completing ? 'Completing…' : `Complete ${stage.name}`}
          </button>
        )}
        </div>

        {savedAt && lastIntent === 'save' && saveState.ok && !busy ? (
          <p role="status" className="text-xs text-status-complete">
            Saved at{' '}
            {savedAt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}. It
            stays with you until you {stage.requiresApproval ? 'decide' : 'complete it'}.
          </p>
        ) : null}
      </div>
    </form>
  )
}

/**
 * What the browser should enforce, taken from the same table the server uses.
 *
 * Not a second opinion: if the two disagree, a form either rejects work the
 * server would have taken or takes work the server will refuse after
 * somebody has typed it. These are the same constants coerceFieldValue
 * checks against.
 */
function constraintsFor(field: FieldDefinition): Record<string, string | number> {
  switch (field.type) {
    case 'text':
      return { maxLength: TEXT_LIMITS.shortText }
    case 'email':
      return { maxLength: TEXT_LIMITS.email }
    case 'phone':
      // No pattern: numbers arrive from several countries with every
      // convention, and a strict one rejects real numbers.
      return { maxLength: TEXT_LIMITS.phone }
    case 'number':
      return { min: NUMBER_LIMITS.min, max: NUMBER_LIMITS.max, step: 'any' }
    case 'currency':
      // Two decimal places, matching the server, so the browser's own
      // stepper cannot produce an amount the server will refuse.
      return { min: NUMBER_LIMITS.min, max: NUMBER_LIMITS.max, step: '0.01' }
    case 'date':
      return {
        min: DATE_LIMITS.min.toISOString().slice(0, 10),
        max: DATE_LIMITS.max.toISOString().slice(0, 10),
      }
    default:
      return {}
  }
}

function Field({
  field,
  value,
  problem,
}: {
  field: FieldDefinition
  value: FieldValue
  problem?: string
}) {
  const name = `field:${field.key}`
  const describedBy = problem ? `${field.key}-problem` : undefined
  const defaultValue =
    value === null || value === undefined
      ? ''
      : value instanceof Date
        ? value.toISOString().slice(0, 10)
        : String(value)

  const shared = `rounded-md border bg-surface px-3 py-2 text-sm outline-none transition focus:ring-2 ${
    problem
      ? 'border-status-overdue focus:border-status-overdue focus:ring-status-overdue-soft'
      : 'border-border focus:border-accent focus:ring-accent-soft'
  }`

  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-sm font-medium">
        {field.label}
        {field.required ? <span className="ml-1 text-status-overdue">*</span> : null}
      </span>
      {field.helpText ? (
        <span className="text-xs text-muted">{field.helpText}</span>
      ) : null}

      {field.type === 'textarea' ? (
        <textarea
          name={name}
          rows={5}
          maxLength={TEXT_LIMITS.longText}
          defaultValue={defaultValue}
          aria-invalid={problem ? true : undefined}
          aria-describedby={describedBy}
          className={shared}
        />
      ) : field.type === 'select' ? (
        <select
          name={name}
          defaultValue={defaultValue}
          aria-invalid={problem ? true : undefined}
          aria-describedby={describedBy}
          className={shared}
        >
          <option value="">Select…</option>
          {(field.options ?? []).map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      ) : field.type === 'checkbox' ? (
        /* A tick, as a tick. This rendered as a free-text box, which asked
           somebody to type a boolean and then refused most of what they
           could type. The hidden field carries the unticked answer: an
           unticked box sends nothing at all, which would read as "not
           answered" rather than "no". */
        <span className="flex items-center gap-2">
          <input type="hidden" name={name} value="false" />
          <input
            type="checkbox"
            name={name}
            value="true"
            defaultChecked={defaultValue === 'true'}
            aria-invalid={problem ? true : undefined}
            aria-describedby={describedBy}
            className="size-4 accent-[var(--accent)]"
          />
          <span className="text-sm text-muted">Yes</span>
        </span>
      ) : (
        <input
          name={name}
          type={inputType(field.type)}
          defaultValue={defaultValue}
          aria-invalid={problem ? true : undefined}
          aria-describedby={describedBy}
          className={shared}
          {...constraintsFor(field)}
        />
      )}

      {problem ? (
        <span id={describedBy} className="text-xs font-medium text-status-overdue">
          {problem}
        </span>
      ) : null}
    </label>
  )
}

function inputType(type: FieldDefinition['type']): string {
  if (type === 'date') return 'date'
  if (type === 'email') return 'email'
  if (type === 'phone') return 'tel'
  if (type === 'number' || type === 'currency') return 'number'
  return 'text'
}

/** Checklist items rendered under their template groups (spec §27). */
function ChecklistGroups({
  ref,
  items,
  checked,
  onToggle,
}: {
  ref: React.Ref<HTMLDivElement>
  items: ChecklistItemDefinition[]
  checked: Set<string>
  onToggle: (key: string, isChecked: boolean) => void
}) {
  const groups = new Map<string, ChecklistItemDefinition[]>()
  for (const item of items) {
    const group = item.group ?? 'Checks'
    groups.set(group, [...(groups.get(group) ?? []), item])
  }

  return (
    <div ref={ref} className="grid gap-4 sm:grid-cols-2">
      {[...groups.entries()].map(([group, groupItems]) => (
        <div key={group} className="rounded-lg border border-border p-3">
          <p className="mb-2 text-xs font-semibold text-muted">
            {group}
          </p>
          <ul className="space-y-1.5">
            {groupItems.map((item) => (
              <li key={item.key}>
                <label className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    name={`check:${item.key}`}
                    checked={checked.has(item.key)}
                    onChange={(event) => onToggle(item.key, event.target.checked)}
                    className="mt-0.5 size-3.5 accent-[var(--accent)]"
                  />
                  <span>{item.label}</span>
                </label>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  )
}
