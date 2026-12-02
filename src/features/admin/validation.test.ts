import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { formatId } from '@/lib/ids/format'
import { editProblem, safePhotoUrl } from './validation'

describe('safePhotoUrl', () => {
  it('keeps an ordinary web address', () => {
    assert.equal(
      safePhotoUrl('https://example.com/riya.jpg'),
      'https://example.com/riya.jpg',
    )
    assert.equal(safePhotoUrl('  http://example.com/a.png  '), 'http://example.com/a.png')
  })

  it('drops a scheme the browser would execute', () => {
    // These reach an <img src>, where the browser acts on the scheme.
    assert.equal(safePhotoUrl('javascript:alert(1)'), undefined)
    assert.equal(safePhotoUrl('data:text/html;base64,PHNjcmlwdD4='), undefined)
    assert.equal(safePhotoUrl('vbscript:msgbox'), undefined)
    assert.equal(safePhotoUrl('file:///etc/passwd'), undefined)
  })

  it('drops something that is not a URL at all', () => {
    assert.equal(safePhotoUrl('not a url'), undefined)
    assert.equal(safePhotoUrl(''), undefined)
    assert.equal(safePhotoUrl(undefined), undefined)
  })
})

describe('editProblem', () => {
  const ROLE = formatId('role', 12)

  function form(fields: Record<string, string>): FormData {
    const data = new FormData()
    for (const [name, value] of Object.entries(fields)) data.set(name, value)
    return data
  }

  it('accepts an ordinary edit', () => {
    assert.equal(editProblem(form({ roleId: ROLE, name: 'COO', status: 'active' }), 'role', 'roleId'), null)
  })

  it('accepts a status-only form, which carries no name', () => {
    assert.equal(editProblem(form({ roleId: ROLE, status: 'inactive' }), 'role', 'roleId'), null)
  })

  it('says so when the name is blank', () => {
    const problem = editProblem(form({ roleId: ROLE, name: '   ' }), 'role', 'roleId')
    assert.match(problem ?? '', /needs a name/)
  })

  it('says so when the name is too long', () => {
    const problem = editProblem(form({ roleId: ROLE, name: 'x'.repeat(200) }), 'role', 'roleId')
    assert.match(problem ?? '', /80 characters or fewer/)
  })

  it('says so when the description is too long', () => {
    const problem = editProblem(
      form({ roleId: ROLE, name: 'COO', description: 'x'.repeat(600) }),
      'role',
      'roleId',
    )
    assert.match(problem ?? '', /500 characters or fewer/)
  })

  it('says so when the record cannot be identified', () => {
    assert.match(
      editProblem(form({ roleId: 'nonsense', name: 'COO' }), 'role', 'roleId') ?? '',
      /could not be identified/,
    )
    assert.match(
      editProblem(form({ roleId: ROLE, name: 'COO' }), 'team', 'roleId') ?? '',
      /could not be identified/,
    )
  })
})
