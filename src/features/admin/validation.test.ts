import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { formatId } from '@/lib/ids/format'
import { editProblem, readPersonEdit, safePhotoUrl } from './validation'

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

describe('readPersonEdit', () => {
  const DEPARTMENT = formatId('department', 3)
  const TEAM = formatId('team', 2)
  const others = {
    isSelf: false,
    currentAccessLevel: 'employee' as const,
    departments: new Set([DEPARTMENT]),
    teams: new Set([TEAM]),
  }

  function form(fields: Record<string, string>): FormData {
    const data = new FormData()
    for (const [name, value] of Object.entries(fields)) data.set(name, value)
    return data
  }

  const valid = {
    name: 'Tanu',
    email: 'Tanu@BusinessOrbit.in',
    phone: '+91 98765 43210',
    accessLevel: 'manager',
    departmentId: DEPARTMENT,
    teamId: TEAM,
  }

  it('reads an ordinary edit, with the email in lower case', () => {
    const result = readPersonEdit(form(valid), others)
    assert.ok(result.ok)
    assert.equal(result.value.email, 'tanu@businessorbit.in')
    assert.equal(result.value.accessLevel, 'manager')
    assert.equal(result.value.departmentId, DEPARTMENT)
  })

  it('clears the phone and the placement when they are left empty', () => {
    const result = readPersonEdit(form({ ...valid, phone: '', departmentId: '', teamId: '' }), others)
    assert.ok(result.ok)
    assert.equal(result.value.phone, undefined)
    assert.equal(result.value.departmentId, undefined)
    assert.equal(result.value.teamId, undefined)
  })

  it('says so for a blank name, a bad email and a bad phone', () => {
    assert.match(
      (readPersonEdit(form({ ...valid, name: '  ' }), others) as { message: string }).message,
      /needs a name/,
    )
    assert.match(
      (readPersonEdit(form({ ...valid, email: 'nope' }), others) as { message: string }).message,
      /email address/i,
    )
    assert.match(
      (readPersonEdit(form({ ...valid, phone: 'call me' }), others) as { message: string }).message,
      /phone/i,
    )
  })

  it('refuses an access level that does not exist', () => {
    const result = readPersonEdit(form({ ...valid, accessLevel: 'owner' }), others)
    assert.equal(result.ok, false)
  })

  it('stops somebody changing their own access level, but lets them save the rest', () => {
    const self = { ...others, isSelf: true, currentAccessLevel: 'admin' as const }
    const refused = readPersonEdit(form({ ...valid, accessLevel: 'employee' }), self)
    assert.match((refused as { message: string }).message, /your own access level/)

    const kept = readPersonEdit(form({ ...valid, accessLevel: 'admin' }), self)
    assert.ok(kept.ok)
  })

  it('says so when the department or team no longer exists', () => {
    const gone = formatId('department', 99)
    assert.match(
      (readPersonEdit(form({ ...valid, departmentId: gone }), others) as { message: string }).message,
      /department no longer exists/,
    )
    const goneTeam = formatId('team', 99)
    assert.match(
      (readPersonEdit(form({ ...valid, teamId: goneTeam }), others) as { message: string }).message,
      /team no longer exists/,
    )
  })
})
