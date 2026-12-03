/**
 * Changes to a workflow's list of stages, as pure functions.
 *
 * Lived inside the editor component, where nothing could be tested and the
 * builder had no way to take a removal back. Moving them here lets the editor
 * ask what an edit removed, so it can offer to undo exactly that.
 */

import type { StageDefinition } from '@/lib/types/workflow'

export interface StageList {
  stages: StageDefinition[]
  initialStageKey: string
}

/**
 * Swap one stage for an edited copy of it.
 *
 * Renaming a stage's key has to carry every reference to it with it, or
 * routing breaks: what comes next, where rejected work goes, and anybody
 * assigned by "whoever did that stage".
 */
export function replaceStageIn(
  stages: readonly StageDefinition[],
  initialStageKey: string,
  index: number,
  next: StageDefinition,
): StageList {
  const previousKey = stages[index].key
  const updated = stages.map((candidate, i) => (i === index ? next : candidate))
  const initial = initialStageKey === previousKey ? next.key : initialStageKey

  if (next.key === previousKey) return { stages: updated, initialStageKey: initial }

  return {
    initialStageKey: initial,
    stages: updated.map((candidate) => ({
      ...candidate,
      nextStageKey: candidate.nextStageKey === previousKey ? next.key : candidate.nextStageKey,
      rejectTargetStageKey:
        candidate.rejectTargetStageKey === previousKey
          ? next.key
          : candidate.rejectTargetStageKey,
      assignees: candidate.assignees.map((source) =>
        source.mode === 'stage_assignee' && source.stageKey === previousKey
          ? { ...source, stageKey: next.key }
          : source,
      ),
    })),
  }
}

/**
 * Take a stage out.
 *
 * References to it are cleared rather than left pointing at nothing, and if
 * it was where the workflow starts, the first remaining stage takes over.
 */
export function removeStageFrom(
  stages: readonly StageDefinition[],
  initialStageKey: string,
  index: number,
): StageList {
  const removed = stages[index]
  const remaining = stages.filter((_, i) => i !== index)

  return {
    initialStageKey:
      initialStageKey === removed.key ? (remaining[0]?.key ?? '') : initialStageKey,
    stages: remaining.map((candidate) => ({
      ...candidate,
      nextStageKey: candidate.nextStageKey === removed.key ? null : candidate.nextStageKey,
      rejectTargetStageKey:
        candidate.rejectTargetStageKey === removed.key
          ? undefined
          : candidate.rejectTargetStageKey,
      assignees: candidate.assignees.filter(
        (source) => !(source.mode === 'stage_assignee' && source.stageKey === removed.key),
      ),
    })),
  }
}

type Named = { label?: string; key?: string }

const PARTS: {
  read: (stage: StageDefinition) => readonly unknown[]
  noun: string
  article: string
  name: (item: unknown) => string
}[] = [
  { read: (s) => s.fields, noun: 'field', article: 'the', name: nameOf },
  { read: (s) => s.files, noun: 'file', article: 'the', name: nameOf },
  { read: (s) => s.checklist, noun: 'checklist item', article: 'the', name: nameOf },
  { read: (s) => s.assignees, noun: 'assignee', article: 'an', name: () => '' },
  { read: (s) => s.conditions ?? [], noun: 'condition', article: 'a', name: () => '' },
]

/**
 * How much of an item's name goes into the message. A label can run to 120
 * characters, and quoted whole it filled three lines beside the Save button.
 */
const MAX_NAME_IN_MESSAGE = 40

function nameOf(item: unknown): string {
  const named = item as Named
  const text = (named.label || named.key || '').trim()
  if (text.length <= MAX_NAME_IN_MESSAGE) return text

  // Cut at a word where there is one, so it does not stop mid-word.
  const cut = text.slice(0, MAX_NAME_IN_MESSAGE)
  const lastSpace = cut.lastIndexOf(' ')
  return `${(lastSpace > MAX_NAME_IN_MESSAGE / 2 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`
}

/**
 * What an edit took out of a stage, said as a phrase, or null if it removed
 * nothing: `the field "Deal value"`.
 *
 * Judged by what is no longer there, not by length alone, because the lists
 * are rebuilt with `filter` and so share their surviving items with the old
 * ones.
 */
export function describeRemoval(
  before: StageDefinition,
  after: StageDefinition,
): string | null {
  for (const part of PARTS) {
    const was = part.read(before)
    const now = part.read(after)
    if (now.length >= was.length) continue

    const gone = was.find((item) => !now.includes(item))
    const label = gone === undefined ? '' : part.name(gone)
    return label
      ? `${part.article} ${part.noun} "${label}"`
      : `${part.article} ${part.noun}`
  }
  return null
}
