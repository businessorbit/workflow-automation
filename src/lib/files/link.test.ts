import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { acceptsFile, acceptsLink, parseLink } from './link'

describe('parseLink', () => {
  it('accepts an https link and names it after its host', () => {
    const result = parseLink('  https://www.drive.google.com/file/d/abc/view  ')
    assert.deepEqual(result, {
      ok: true,
      url: 'https://www.drive.google.com/file/d/abc/view',
      name: 'drive.google.com',
    })
  })

  it('refuses script and data links', () => {
    assert.equal(parseLink('javascript:alert(1)').ok, false)
    assert.equal(parseLink('data:text/html,<p>x</p>').ok, false)
  })

  it('refuses empty and malformed input', () => {
    assert.equal(parseLink('   ').ok, false)
    assert.equal(parseLink('not a link').ok, false)
  })

  it('refuses an over-long link', () => {
    assert.equal(parseLink(`https://example.com/${'a'.repeat(2100)}`).ok, false)
  })
})

describe('what a slot accepts', () => {
  it('defaults to uploads only', () => {
    assert.equal(acceptsFile(undefined), true)
    assert.equal(acceptsLink(undefined), false)
  })

  it('handles each setting', () => {
    assert.equal(acceptsFile('link'), false)
    assert.equal(acceptsLink('link'), true)
    assert.equal(acceptsFile('either'), true)
    assert.equal(acceptsLink('either'), true)
  })
})
