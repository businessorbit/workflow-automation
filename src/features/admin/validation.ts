/**
 * Checks the admin forms need, kept out of the server-action module so they
 * can be called from a test. A `'use server'` file may only export async
 * functions, which is not a reason to leave validation unproven.
 */

import { isEntityId } from '@/lib/ids/format'
import { TEXT_LIMITS } from '@/lib/validation/bounds'
import { requiredText, tooLong } from '@/lib/validation/form-text'

type EditableKind = 'department' | 'team' | 'project' | 'role'

/**
 * Why an edit cannot be stored, or null when it can.
 *
 * An edit used to decline silently, so a blank name or an over-long
 * description looked exactly like a save that worked. Each reason is now
 * said, and the form stays open on it.
 */
export function editProblem(
  formData: Pick<FormData, 'get' | 'has'>,
  kind: EditableKind,
  idField: string,
): string | null {
  const overflow = tooLong(formData, {
    name: TEXT_LIMITS.name,
    description: TEXT_LIMITS.description,
  })
  if (overflow) return overflow

  if (!isEntityId(String(formData.get(idField) ?? ''), kind)) {
    return `That ${kind} could not be identified. Reload the page and try again.`
  }

  // Only when the form carried a name: a status-only form does not.
  if (formData.has('name') && !requiredText(formData.get('name'), TEXT_LIMITS.name)) {
    return `A ${kind} needs a name of ${TEXT_LIMITS.name} characters or fewer.`
  }
  return null
}

/**
 * A link to a photograph, not an upload.
 *
 * Restricted to http(s): the value ends up in an image `src`, and a
 * `javascript:` or `data:` URL there is something the browser will act on.
 * Anything else is dropped rather than refused — a bad avatar link should not
 * stop somebody being added.
 */
export function safePhotoUrl(value: string | undefined): string | undefined {
  if (!value) return undefined
  try {
    const url = new URL(value.trim())
    return url.protocol === 'http:' || url.protocol === 'https:'
      ? url.toString()
      : undefined
  } catch {
    return undefined
  }
}
