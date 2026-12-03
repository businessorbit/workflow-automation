'use client'

/**
 * Files for this workflow (spec §12, §39).
 *
 * Upload happens from inside the task, and every earlier version stays
 * visible - a revision never replaces what it supersedes.
 */

import { buttonClass, controlClass } from '@/features/ui/primitives'
import { useState } from 'react'
import { useKeptForm } from '@/features/ui/use-kept-form'
import { MAX_LINK_LENGTH, acceptsFile, acceptsLink } from '@/lib/files/link'
import { uploadFileAction, type TaskActionState } from './actions'
import type { TaskFileRow } from './queries'
import type { RequiredFileDefinition } from '@/lib/types/workflow'

const IDLE: TaskActionState = { ok: null }

export function FilePanel({
  taskId,
  slots,
  files,
  canUpload,
}: {
  taskId: string
  slots: RequiredFileDefinition[]
  files: TaskFileRow[]
  canUpload: boolean
}) {
  const {
    state,
    pending: uploading,
    formProps,
  } = useKeptForm(uploadFileAction, IDLE, { resetOnSuccess: true })
  const [slotKey, setSlotKey] = useState(slots[0]?.key ?? '')
  const chosen = slots.find((slot) => slot.key === slotKey) ?? slots[0]
  // With no slots defined the form is a plain upload, as it always was.
  const takesFile = chosen ? acceptsFile(chosen.accepts) : true
  const takesLink = chosen ? acceptsLink(chosen.accepts) : false

  return (
    <section className="panel rounded-2xl border border-border bg-surface">
      <h2 className="border-b border-border px-5 py-4 text-[0.9375rem] font-bold tracking-[-0.01em]">Files</h2>

      {files.length === 0 ? (
        <p className="px-5 py-6 text-sm text-muted">
          Nothing has been uploaded to this workflow yet.
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {files.map((file) => (
            <li key={file.fileId} className="flex items-center gap-3 px-5 py-3">
              <span className="min-w-0 flex-1">
                <a
                  href={file.url ?? `/api/files/${file.fileId}`}
                  {...(file.url ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                  className="block truncate text-sm text-accent underline-offset-4 hover:underline"
                >
                  {file.name}
                </a>
                <span className="text-xs text-subtle">
                  v{file.version} · {file.uploadedByName} ·{' '}
                  {file.uploadedAt.toLocaleDateString('en-GB', {
                    day: 'numeric',
                    month: 'short',
                  })}
                  {' · '}
                  {file.url ? 'Link' : `${Math.max(1, Math.round(file.sizeBytes / 1024))} KB`}
                </span>
              </span>
              {file.isFinalApproved ? (
                <span className="shrink-0 rounded border border-border px-1.5 py-0.5 text-xs font-medium text-status-complete">
                  Final approved
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {canUpload ? (
        <form {...formProps} className="space-y-3 border-t border-border px-5 py-4">
          <input type="hidden" name="taskId" value={taskId} />

          {slots.length > 0 ? (
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium uppercase tracking-wide text-subtle">
                What is this file
              </span>
              <select
                name="slotKey"
                value={slotKey}
                onChange={(event) => setSlotKey(event.target.value)}
                className={controlClass}
              >
                {slots.map((slot) => (
                  <option key={slot.key} value={slot.key}>
                    {slot.label}
                    {slot.required ? ' (required)' : ''}
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          {takesFile ? (
            <input
              type="file"
              name="file"
              required={!takesLink}
              className="block w-full text-sm text-muted file:mr-3 file:rounded-lg file:border file:border-border-strong file:bg-surface file:px-3 file:py-1.5 file:text-sm file:font-medium"
            />
          ) : null}

          {takesFile && takesLink ? (
            <p className="text-xs text-subtle">or paste a link instead</p>
          ) : null}

          {takesLink ? (
            <input
              type="url"
              name="link"
              required={!takesFile}
              placeholder="https://"
              maxLength={MAX_LINK_LENGTH}
              aria-label="Link"
              className={`${controlClass} w-full`}
            />
          ) : null}

          {state.ok === false ? (
            <p role="alert" className="text-sm text-status-overdue">
              {state.errors[0]?.message}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={uploading}
            className={buttonClass('secondary', 'md')}
          >
            {uploading
              ? 'Saving…'
              : takesFile && takesLink
                ? 'Add'
                : takesFile
                  ? 'Upload file'
                  : 'Add link'}
          </button>
        </form>
      ) : null}
    </section>
  )
}
