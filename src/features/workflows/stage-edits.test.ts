import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { StageDefinition } from '@/lib/types/workflow'
import { describeRemoval, removeStageFrom, replaceStageIn } from './stage-edits'

function stage(key: string, extra: Partial<StageDefinition> = {}): StageDefinition {
  return {
    key,
    name: key.toUpperCase(),
    assignees: [],
    completionRule: 'any',
    fields: [],
    files: [],
    checklist: [],
    priority: 'medium',
    requiresApproval: false,
    nextStageKey: null,
    ...extra,
  }
}

describe('replaceStageIn', () => {
  it('swaps the stage and leaves the others', () => {
    const a = stage('a')
    const b = stage('b')
    const edited = { ...a, name: 'Renamed' }
    const result = replaceStageIn([a, b], 'a', 0, edited)
    assert.equal(result.stages[0].name, 'Renamed')
    assert.equal(result.stages[1], b)
    assert.equal(result.initialStageKey, 'a')
  })

  it('carries a renamed key through every reference to it', () => {
    const a = stage('a', { nextStageKey: 'b' })
    const b = stage('b', {
      rejectTargetStageKey: 'a',
      assignees: [{ mode: 'stage_assignee', stageKey: 'a' }],
    })
    const result = replaceStageIn([a, b], 'a', 0, { ...a, key: 'start' })
    assert.equal(result.initialStageKey, 'start')
    assert.equal(result.stages[1].rejectTargetStageKey, 'start')
    assert.deepEqual(result.stages[1].assignees, [{ mode: 'stage_assignee', stageKey: 'start' }])
  })
})

describe('removeStageFrom', () => {
  it('clears references to the stage instead of leaving them dangling', () => {
    const a = stage('a', { nextStageKey: 'b' })
    const b = stage('b', {
      rejectTargetStageKey: 'a',
      nextStageKey: null,
      assignees: [{ mode: 'stage_assignee', stageKey: 'a' }],
    })
    const result = removeStageFrom([a, b], 'a', 0)
    assert.deepEqual(result.stages.map((s) => s.key), ['b'])
    assert.equal(result.stages[0].rejectTargetStageKey, undefined)
    assert.deepEqual(result.stages[0].assignees, [])
  })

  it('hands the start to the first remaining stage when the first is removed', () => {
    const result = removeStageFrom([stage('a'), stage('b'), stage('c')], 'a', 0)
    assert.equal(result.initialStageKey, 'b')
  })

  it('keeps the start where it was when another stage goes', () => {
    const result = removeStageFrom([stage('a'), stage('b')], 'a', 1)
    assert.equal(result.initialStageKey, 'a')
  })
})

describe('describeRemoval', () => {
  const field = { key: 'deal', label: 'Deal value', type: 'number', required: false } as const
  const other = { key: 'owner', label: 'Owner', type: 'text', required: false } as const

  it('names the field that went', () => {
    const before = stage('a', { fields: [field, other] })
    const after = { ...before, fields: [other] }
    assert.equal(describeRemoval(before, after), 'the field "Deal value"')
  })

  it('names a file and a checklist item', () => {
    const file = { key: 'brief', label: 'Brief', required: true }
    const item = { key: 'c1', label: 'Check audio', required: true }
    const withFile = stage('a', { files: [file] })
    assert.equal(describeRemoval(withFile, { ...withFile, files: [] }), 'the file "Brief"')
    const withItem = stage('a', { checklist: [item] })
    assert.equal(
      describeRemoval(withItem, { ...withItem, checklist: [] }),
      'the checklist item "Check audio"',
    )
  })

  it('falls back to the key when there is no label, and to the bare noun when neither', () => {
    const noLabel = { key: 'k1', label: '', type: 'text', required: false } as const
    const before = stage('a', { fields: [noLabel] })
    assert.equal(describeRemoval(before, { ...before, fields: [] }), 'the field "k1"')

    const source = { mode: 'initiator' } as const
    const withSource = stage('a', { assignees: [source] })
    assert.equal(describeRemoval(withSource, { ...withSource, assignees: [] }), 'an assignee')
  })

  it('shortens a very long label so the message stays short', () => {
    const long = {
      key: 'k',
      label: 'The speed of white slide content must match the speed of the narration across the whole episode',
      required: true,
    }
    const before = stage('a', { checklist: [long] })
    const said = describeRemoval(before, { ...before, checklist: [] })
    assert.equal(said, 'the checklist item "The speed of white slide content must…"')
    assert.ok((said ?? '').length < 70)
  })

  it('names a condition, including when the last one clears the list', () => {
    const condition = { fieldKey: 'x', operator: 'eq', value: 'y' } as const
    const before = stage('a', { conditions: [condition] })
    assert.equal(describeRemoval(before, { ...before, conditions: undefined }), 'a condition')
  })

  it('says nothing when an edit removed nothing', () => {
    const before = stage('a', { fields: [field] })
    assert.equal(describeRemoval(before, { ...before, name: 'New name' }), null)
    assert.equal(describeRemoval(before, { ...before, fields: [field, other] }), null)
  })
})
