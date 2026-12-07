/**
 * Starting values for a stage's form, taken from earlier work.
 *
 * Somebody sending a proposal to the client had to retype the email address
 * that was recorded at the very first stage. A field can name where its
 * starting value comes from; what the person has already typed here always wins.
 *
 * Pure: it reads shapes only, so it is tested by calling it.
 */

import type { FieldValue } from '@/lib/types/instance'
import type { StageDefinition } from '@/lib/types/workflow'

interface FinishedWork {
  stageKey: string
  completedAt?: Date
  fieldValues: Record<string, FieldValue>
}

function isBlank(value: FieldValue | undefined): boolean {
  return value === undefined || value === null || value === ''
}

export function withPrefill(
  stage: StageDefinition,
  own: Record<string, FieldValue>,
  tasks: readonly FinishedWork[],
): Record<string, FieldValue> {
  const merged = { ...own }

  for (const field of stage.fields) {
    if (!field.prefillFrom || !isBlank(merged[field.key])) continue
    const { stageKey, fieldKey } = field.prefillFrom
    // The latest finished pass, so a revised answer is the one that carries over.
    const source = tasks
      .filter((task) => task.stageKey === stageKey && task.completedAt)
      .at(-1)
    const value = source?.fieldValues[fieldKey]
    if (!isBlank(value)) merged[field.key] = value as FieldValue
  }

  return merged
}
