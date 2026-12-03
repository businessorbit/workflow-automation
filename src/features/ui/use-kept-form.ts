'use client'

/**
 * A form that keeps what was typed when it is refused.
 *
 * React clears an uncontrolled form after its action finishes, whatever the
 * action answered. So a refusal ("Somebody already signs in with that
 * address") also emptied every field, and the person had to type it all again
 * to fix one. This submits the form itself, so nothing is cleared unless the
 * save worked and the form asked for it.
 *
 * The answer is dropped as soon as the person changes anything, because it
 * described what they sent and no longer describes what is on screen. That
 * also retires a "saved" note instead of leaving it up for ever.
 */

import { useState, useTransition, type FormEvent } from 'react'

type Outcome = { ok: boolean | null }

export function useKeptForm<State extends Outcome>(
  action: (previous: State, formData: FormData) => Promise<State>,
  initial: State,
  options: {
    /** Empty the fields after a save that worked, for a form that stays open. */
    resetOnSuccess?: boolean
    /** Called after a save that worked, such as closing the form. */
    onSuccess?: (state: State) => void
  } = {},
) {
  const [state, setState] = useState<State>(initial)
  const [pending, startTransition] = useTransition()

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)

    startTransition(async () => {
      const next = await action(state, data)
      setState(next)
      if (next.ok === true) {
        if (options.resetOnSuccess) form.reset()
        options.onSuccess?.(next)
      }
    })
  }

  const onChange = () => {
    if (state.ok !== null) setState(initial)
  }

  return { state, pending, formProps: { onSubmit, onChange } }
}
