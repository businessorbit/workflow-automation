import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { withPrefill } from './prefill'
import type { StageDefinition } from '@/lib/types/workflow'

const stage = {
  fields: [
    {
      key: 'to',
      label: 'To',
      type: 'email',
      required: true,
      prefillFrom: { stageKey: 'request', fieldKey: 'contact' },
    },
    { key: 'note', label: 'Note', type: 'text', required: false },
  ],
} as unknown as StageDefinition

const done = (value: string, round = 1) => ({
  stageKey: 'request',
  completedAt: new Date(2026, 0, round),
  fieldValues: { contact: value },
})

describe('withPrefill', () => {
  it('fills a blank field from the earlier stage', () => {
    assert.equal(withPrefill(stage, {}, [done('a@x.test')]).to, 'a@x.test')
  })

  it('keeps what was already typed', () => {
    assert.equal(withPrefill(stage, { to: 'me@x.test' }, [done('a@x.test')]).to, 'me@x.test')
  })

  it('uses the latest finished pass', () => {
    assert.equal(withPrefill(stage, {}, [done('old@x.test', 1), done('new@x.test', 2)]).to, 'new@x.test')
  })

  it('leaves the field empty when nothing was recorded', () => {
    assert.equal(withPrefill(stage, {}, []).to, undefined)
  })

  it('does not touch fields that name no source', () => {
    assert.deepEqual(withPrefill(stage, { note: 'hi' }, []), { note: 'hi' })
  })
})
