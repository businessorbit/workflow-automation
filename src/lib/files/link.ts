/**
 * A pasted link standing in for an uploaded file.
 *
 * Pure, so the rules can be tested. Only http(s) is accepted: the value is
 * stored, shown as a link and redirected to, and a `javascript:` or `data:` URL
 * in any of those places is something a browser will act on.
 */

import type { FileAcceptance } from '@/lib/types/workflow'

export const MAX_LINK_LENGTH = 2048

export type LinkParse = { ok: true; url: string; name: string } | { ok: false; message: string }

export function parseLink(value: string): LinkParse {
  const text = value.trim()
  if (!text) return { ok: false, message: 'Paste a link to add.' }
  if (text.length > MAX_LINK_LENGTH) {
    return { ok: false, message: `That link is longer than ${MAX_LINK_LENGTH} characters.` }
  }

  let url: URL
  try {
    url = new URL(text)
  } catch {
    return { ok: false, message: 'That does not look like a link. Start it with https://' }
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { ok: false, message: 'Only http and https links can be added.' }
  }

  return { ok: true, url: url.toString(), name: url.hostname.replace(/^www\./, '') }
}

/** What a file slot takes. A slot that does not say takes uploads only. */
export function acceptsFile(accepts: FileAcceptance | undefined): boolean {
  return accepts !== 'link'
}

export function acceptsLink(accepts: FileAcceptance | undefined): boolean {
  return accepts === 'link' || accepts === 'either'
}
