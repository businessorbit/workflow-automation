import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { latestChangeRequest } from './change-request'
import type { TimelineAction } from '@/lib/types/timeline'

const T = (minute: number) => new Date(`2026-03-10T10:${String(minute).padStart(2, '0')}:00Z`)

function event(action: TimelineAction, minute: number, comment?: string, actorId = 'BO-USR-00002') {
  return { action, at: T(minute), comment, actorId } as Parameters<typeof latestChangeRequest>[0][number]
}

describe('latestChangeRequest', () => {
  it('finds the request that opened this pass of the stage', () => {
    const events = [
      event('task_assigned', 1),
      event('changes_requested', 10, 'Logo is blurry'),
      event('task_assigned', 10),
    ]
    assert.equal(latestChangeRequest(events, T(10))?.comment, 'Logo is blurry')
  })

  it('takes the latest when there have been several rounds', () => {
    const events = [
      event('changes_requested', 5, 'First round'),
      event('changes_requested', 20, 'Second round'),
    ]
    assert.equal(latestChangeRequest(events, T(20))?.comment, 'Second round')
  })

  it('ignores a request made after this pass began', () => {
    const events = [
      event('changes_requested', 5, 'Earlier'),
      event('changes_requested', 30, 'Later pass, not this one'),
    ]
    assert.equal(latestChangeRequest(events, T(10))?.comment, 'Earlier')
  })

  it('returns nothing when the work was never sent back', () => {
    assert.equal(latestChangeRequest([event('task_assigned', 1)], T(10)), undefined)
  })

  it('skips a request that carries no comment', () => {
    assert.equal(latestChangeRequest([event('changes_requested', 5)], T(10)), undefined)
  })
})
