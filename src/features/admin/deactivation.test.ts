import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  LEAVE_WITH_THEM,
  countOpenByPerson,
  handOver,
  openAssignmentsOf,
  readHandOver,
  tasksPhrase,
} from './deactivation'

const OPEN = [
  { taskId: 't1', assignees: ['u1'] },
  { taskId: 't2', assignees: ['u1', 'u2'] },
  { taskId: 't3', assignees: ['u2'] },
]

describe('open work', () => {
  it('finds what one person holds, alone or shared', () => {
    assert.deepEqual(
      openAssignmentsOf(OPEN, 'u1').map((task) => task.taskId),
      ['t1', 't2'],
    )
    assert.deepEqual(openAssignmentsOf(OPEN, 'nobody'), [])
  })

  it('counts a shared task for each person holding it', () => {
    const counts = countOpenByPerson(OPEN)
    assert.equal(counts.get('u1'), 2)
    assert.equal(counts.get('u2'), 2)
    assert.equal(counts.get('u3'), undefined)
  })

  it('counts somebody listed twice once', () => {
    assert.equal(countOpenByPerson([{ taskId: 't', assignees: ['u1', 'u1'] }]).get('u1'), 1)
  })
})

describe('handOver', () => {
  it('puts the new person where the old one was', () => {
    assert.deepEqual(handOver(['u1'], 'u1', 'u3'), ['u3'])
  })

  it('leaves the others holding it', () => {
    assert.deepEqual(handOver(['u1', 'u2'], 'u1', 'u3'), ['u3', 'u2'])
  })

  it('does not list the new person twice if they already held it', () => {
    assert.deepEqual(handOver(['u1', 'u3'], 'u1', 'u3'), ['u3'])
  })
})

describe('readHandOver', () => {
  const active = new Set(['u2', 'u3'])
  const context = { name: 'Meera', userId: 'u1', activeIds: active }

  it('needs no choice when there is no open work', () => {
    assert.deepEqual(readHandOver('', { ...context, openCount: 0 }), { ok: true, moveTo: null })
  })

  it('asks for a choice when there is open work, and says how much', () => {
    const result = readHandOver('', { ...context, openCount: 3 })
    assert.equal(result.ok, false)
    assert.match((result as { message: string }).message, /Meera has 3 open tasks/)
  })

  it('allows leaving the work, as a deliberate choice', () => {
    assert.deepEqual(readHandOver(LEAVE_WITH_THEM, { ...context, openCount: 2 }), {
      ok: true,
      moveTo: null,
    })
  })

  it('accepts an active person to take it', () => {
    assert.deepEqual(readHandOver('u2', { ...context, openCount: 2 }), { ok: true, moveTo: 'u2' })
  })

  it('refuses the person leaving, and anybody who is not active', () => {
    assert.equal(readHandOver('u1', { ...context, openCount: 2 }).ok, false)
    assert.equal(readHandOver('u9', { ...context, openCount: 2 }).ok, false)
  })
})

describe('tasksPhrase', () => {
  it('reads in the singular for one', () => {
    assert.equal(tasksPhrase(1), '1 open task')
    assert.equal(tasksPhrase(4), '4 open tasks')
  })
})
