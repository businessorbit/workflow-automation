/**
 * Checks the admin forms need, kept out of the server-action module so they
 * can be called from a test. A `'use server'` file may only export async
 * functions, which is not a reason to leave validation unproven.
 */

import { isEntityId } from '@/lib/ids/format'
import { TEXT_LIMITS } from '@/lib/validation/bounds'
import { optionalText, requiredText, tooLong } from '@/lib/validation/form-text'
import { emailValue, phoneValue } from '@/lib/validation/scalars'
import { ACCESS_LEVELS } from '@/lib/types/status'
import type { AccessLevel } from '@/lib/types/status'

type EditableKind = 'department' | 'team' | 'project' | 'role'

/** What an administrator may change about somebody who already exists. */
export interface PersonEdit {
  name: string
  email: string
  /** Undefined clears it. */
  phone: string | undefined
  accessLevel: AccessLevel
  /** Undefined means none: the person is not placed in one. */
  departmentId: string | undefined
  teamId: string | undefined
}

export type PersonEditResult =
  { ok: true; value: PersonEdit } | { ok: false; message: string }

/**
 * Read an edit to a person, saying what is wrong with it.
 *
 * Everything that can be decided from the form and from who is asking is
 * decided here, so it can be tested. Whether the email is already taken needs
 * the database and stays with the caller.
 */
export function readPersonEdit(
  formData: Pick<FormData, 'get' | 'has'>,
  context: {
    isSelf: boolean
    currentAccessLevel: AccessLevel
    departments: ReadonlySet<string>
    teams: ReadonlySet<string>
  },
): PersonEditResult {
  const refuse = (message: string): PersonEditResult => ({ ok: false, message })

  const overflow = tooLong(formData, {
    name: TEXT_LIMITS.name,
    email: TEXT_LIMITS.email,
    phone: TEXT_LIMITS.phone,
  })
  if (overflow) return refuse(overflow)

  const name = requiredText(formData.get('name'), TEXT_LIMITS.name)
  if (!name) return refuse(`A person needs a name of ${TEXT_LIMITS.name} characters or fewer.`)

  const address = emailValue(formData.get('email'))
  if (!address.ok) return refuse(address.message)

  const phoneText = optionalText(formData.get('phone'))
  let phone: string | undefined
  if (phoneText) {
    const checked = phoneValue(phoneText)
    if (!checked.ok) return refuse(checked.message)
    phone = checked.value
  }

  const level = String(formData.get('accessLevel') ?? '')
  if (!ACCESS_LEVELS.includes(level as AccessLevel)) return refuse('Choose an access level.')
  // An administrator demoting themselves would leave nobody able to undo it.
  if (context.isSelf && level !== context.currentAccessLevel) {
    return refuse('You cannot change your own access level. Ask another administrator.')
  }

  const placement = (field: string, known: ReadonlySet<string>, noun: string) => {
    const value = String(formData.get(field) ?? '').trim()
    if (!value) return { ok: true as const, value: undefined }
    // An id that is not on the list is a form from before the thing was
    // deleted. Saying so beats quietly placing them nowhere.
    return known.has(value)
      ? { ok: true as const, value }
      : { ok: false as const, message: `That ${noun} no longer exists. Reload the page and try again.` }
  }
  const department = placement('departmentId', context.departments, 'department')
  if (!department.ok) return refuse(department.message)
  const team = placement('teamId', context.teams, 'team')
  if (!team.ok) return refuse(team.message)

  return {
    ok: true,
    value: {
      name,
      email: address.value,
      phone,
      accessLevel: level as AccessLevel,
      departmentId: department.value,
      teamId: team.value,
    },
  }
}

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
